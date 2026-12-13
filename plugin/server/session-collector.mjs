import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { callLanguageServer } from './ls-client.mjs';
import { readConversationDbMetaSafe, loadConversationSummariesSafe } from './proto-reader.mjs';
import {
  calculateCallCost,
  extractThinkingEffort,
  getModelDisplayLabel,
  getModelDisplayLabelWithEffort,
  normalizeModelKey
} from './pricing.mjs';
import { fetchQuotaSnapshot } from './quota-collector.mjs';
import { buildContextComposition } from './context-composition.mjs';
import { analyzeSessionUsage } from './session-diagnostics.mjs';
import { computeDecodeSpeed } from './metrics-utils.mjs';

const TRANSCRIPT_CACHE_MAX = 12;
const transcriptEventsCache = new Map();
const LS_SUMMARIES_TTL_MS = 3000;
let lsSummariesCache = { fetchedAtMs: 0, summaries: null };

export function clearSessionCaches() {
  transcriptEventsCache.clear();
  lsSummariesCache = { fetchedAtMs: 0, summaries: null };
}

async function getLsTrajectorySummaries(lsOptions = {}) {
  const now = Date.now();
  if (lsSummariesCache.summaries && now - lsSummariesCache.fetchedAtMs < LS_SUMMARIES_TTL_MS) {
    return lsSummariesCache.summaries;
  }
  try {
    const all = await callLanguageServer('GetAllCascadeTrajectories', {}, lsOptions);
    const summaries = all?.trajectorySummaries || null;
    if (summaries) {
      lsSummariesCache = { fetchedAtMs: now, summaries };
    }
    return summaries;
  } catch {
    return null;
  }
}

function findLocalConversationFiles(conversationId, options = {}) {
  const home = options.homeDir || os.homedir();
  const roots = [
    options.desktopRoot || path.join(home, '.gemini', 'antigravity'),
    options.cliRoot || path.join(home, '.gemini', 'antigravity-cli')
  ];
  for (const root of roots) {
    const stdTranscript = path.join(root, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl');
    const directTranscript = path.join(root, 'brain', conversationId, 'transcript.jsonl');
    const dbPath = path.join(root, 'conversations', `${conversationId}.db`);
    const transcriptPath = fs.existsSync(stdTranscript)
      ? stdTranscript
      : (fs.existsSync(directTranscript) ? directTranscript : null);
    if (transcriptPath || fs.existsSync(dbPath)) {
      return { root, transcriptPath, dbPath: fs.existsSync(dbPath) ? dbPath : null };
    }
  }
  return null;
}

function findLatestLocalSessionId(options = {}) {
  const home = options.homeDir || os.homedir();
  const roots = [
    options.desktopRoot || path.join(home, '.gemini', 'antigravity'),
    options.cliRoot || path.join(home, '.gemini', 'antigravity-cli')
  ];
  let best = null;
  for (const root of roots) {
    const brainDir = path.join(root, 'brain');
    if (!fs.existsSync(brainDir)) continue;
    let entries = [];
    try { entries = fs.readdirSync(brainDir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      if (!/^[0-9a-f-]{8,}$/i.test(entry.name)) continue;
      const p1 = path.join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
      const p2 = path.join(brainDir, entry.name, 'transcript.jsonl');
      const target = fs.existsSync(p1) ? p1 : (fs.existsSync(p2) ? p2 : null);
      if (!target) continue;
      try {
        const st = fs.statSync(target);
        if (!best || st.mtimeMs > best.mtimeMs) {
          best = { id: entry.name, mtimeMs: st.mtimeMs };
        }
      } catch { /* ignore */ }
    }
  }
  return best?.id || null;
}

export async function listRecentSessions(options = {}) {
  const home = options.homeDir || os.homedir();
  const desktopRoot = options.desktopRoot || path.join(home, '.gemini', 'antigravity');
  const cliRoot = options.cliRoot || path.join(home, '.gemini', 'antigravity-cli');
  const summaries = loadConversationSummariesSafe([desktopRoot, cliRoot]);
  const map = new Map();

  const lsTraj = await getLsTrajectorySummaries(options);
  if (lsTraj) {
    const entries = Object.entries(lsTraj);
    for (const [cid, info] of entries) {
      const mtimeMs = Date.parse(info?.lastModifiedTime || '') || 0;
      const sum = summaries.get(cid.toLowerCase());
      map.set(cid, {
        conversationId: cid,
        title: sum?.title || info?.summary || sum?.preview || cid.slice(0, 8),
        status: String(info?.status || sum?.status || ''),
        stepCount: Number(info?.stepCount ?? sum?.stepCount ?? 0),
        updatedAtMs: mtimeMs,
        source: 'desktop'
      });
    }
  }

  for (const [root, srcName] of [[desktopRoot, 'desktop'], [cliRoot, 'cli']]) {
    const brainDir = path.join(root, 'brain');
    if (!fs.existsSync(brainDir)) continue;
    let entries = [];
    try { entries = fs.readdirSync(brainDir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      if (!/^[0-9a-f-]{8,}$/i.test(entry.name)) continue;
      const p1 = path.join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
      const p2 = path.join(brainDir, entry.name, 'transcript.jsonl');
      const target = fs.existsSync(p1) ? p1 : (fs.existsSync(p2) ? p2 : null);
      if (!target) continue;
      try {
        const st = fs.statSync(target);
        if (!map.has(entry.name)) {
          const sum = summaries.get(entry.name.toLowerCase());
          map.set(entry.name, {
            conversationId: entry.name,
            title: sum?.title || sum?.preview || entry.name.slice(0, 8),
            status: sum?.status || '',
            stepCount: sum?.stepCount || 0,
            updatedAtMs: st.mtimeMs,
            source: srcName
          });
        }
      } catch { /* ignore */ }
    }
  }

  return Array.from(map.values())
    .sort((a, b) => {
      const aRun = /RUNNING/i.test(a.status) ? 1 : 0;
      const bRun = /RUNNING/i.test(b.status) ? 1 : 0;
      if (aRun !== bRun) return bRun - aRun;
      return b.updatedAtMs - a.updatedAtMs;
    })
    .slice(0, 40);
}

function parseDurationSec(val) {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  if (typeof val === 'string') {
    const m = val.trim().match(/^([\d.]+)\s*s?$/i);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 0) return n;
    }
  }
  return null;
}

function tokenCount(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function extractCleanUserPreview(rawContent, maxLen = 180) {
  let text = String(rawContent || '');
  const reqMatch = text.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  if (reqMatch) {
    text = reqMatch[1];
  } else {
    text = text
      .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
      .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '');
  }
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  return normalized.length > maxLen ? `${normalized.slice(0, maxLen - 1)}…` : normalized;
}

function readTranscriptEvents(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return [];
  let sig = '';
  try {
    const st = fs.statSync(transcriptPath);
    sig = `${st.size}:${st.mtimeMs}`;
    const cached = transcriptEventsCache.get(transcriptPath);
    if (cached && cached.sig === sig) {
      transcriptEventsCache.delete(transcriptPath);
      transcriptEventsCache.set(transcriptPath, cached);
      return cached.events;
    }
  } catch {
    return [];
  }

  const events = [];
  const raw = fs.readFileSync(transcriptPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s[0] !== '{') continue;
    try {
      events.push(JSON.parse(s));
    } catch { /* ignore */ }
  }

  if (sig) {
    if (transcriptEventsCache.has(transcriptPath)) {
      transcriptEventsCache.delete(transcriptPath);
    } else if (transcriptEventsCache.size >= TRANSCRIPT_CACHE_MAX) {
      const oldest = transcriptEventsCache.keys().next().value;
      if (oldest) transcriptEventsCache.delete(oldest);
    }
    transcriptEventsCache.set(transcriptPath, { sig, events });
  }
  return events;
}

function resolveActiveConversationId({ store, lsSummaries, fsOptions = {} }) {
  const activeHook = store ? store.getActiveSession() : null;
  const hookCid = typeof activeHook?.conversationId === 'string' && activeHook.conversationId.trim()
    ? activeHook.conversationId.trim()
    : null;
  const hookMtime = Number(activeHook?.updatedAtMs || 0);

  let runningCand = null;
  let latestCand = null;
  if (lsSummaries && typeof lsSummaries === 'object') {
    for (const [cid, info] of Object.entries(lsSummaries)) {
      const mtime = Date.parse(info?.lastModifiedTime || '') || 0;
      if (/RUNNING/i.test(String(info?.status || ''))) {
        if (!runningCand || mtime > runningCand.mtime) runningCand = { cid, mtime };
      }
      if (!latestCand || mtime > latestCand.mtime) latestCand = { cid, mtime };
    }
  }

  // Hook 每次 PreInvocation / Stop 都会写入用户正在交互的会话，是最可靠的「当前会话」信号；
  // 后台子代理会话同样处于 RUNNING，不能让它们抢占。仅当 Hook 明显过时
  // （其他会话在 Hook 之后又活跃超过 60 秒，且 Hook 会话本身不在运行）时才回退到 LS 判定。
  const STALE_MS = 60_000;
  let resolved = null;
  if (hookCid) {
    const hookInfo = lsSummaries?.[hookCid] || lsSummaries?.[hookCid.toLowerCase()] || null;
    const hookRunning = /RUNNING/i.test(String(hookInfo?.status || ''));
    const other = runningCand && runningCand.cid !== hookCid ? runningCand : latestCand;
    const hookStale = !hookRunning && other && other.cid !== hookCid && other.mtime - hookMtime > STALE_MS;
    resolved = hookStale ? other.cid : hookCid;
  } else {
    resolved = runningCand?.cid || latestCand?.cid || findLatestLocalSessionId(fsOptions);
  }
  return { activeConversationId: resolved, activeHook };
}

export async function getActiveSessionHint({ store, lsOptions = {}, fsOptions = {} } = {}) {
  const lsSummaries = await getLsTrajectorySummaries(lsOptions);
  const { activeConversationId, activeHook } = resolveActiveConversationId({ store, lsSummaries, fsOptions });
  return {
    activeConversationId: activeConversationId || null,
    updatedAtMs: Number(activeHook?.updatedAtMs || 0)
  };
}

export async function getSessionSnapshot({ conversationId = null, includeQuota = false, store, settings = {}, lsOptions = {}, fsOptions = {} } = {}) {
  const requestedId = typeof conversationId === 'string' && conversationId.trim() ? conversationId.trim() : null;
  let lsSummaries = await getLsTrajectorySummaries(lsOptions);
  const { activeConversationId, activeHook } = resolveActiveConversationId({ store, lsSummaries, fsOptions });
  const targetId = requestedId || activeConversationId;
  let lsGenMeta = [];

  if (targetId) {
    try {
      const gmRes = await callLanguageServer(
        'GetCascadeTrajectoryGeneratorMetadata',
        { cascadeId: targetId, generatorMetadataOffset: 0, includeMessages: false },
        lsOptions
      );
      if (Array.isArray(gmRes?.generatorMetadata)) {
        lsGenMeta = gmRes.generatorMetadata;
      }
    } catch {
      lsGenMeta = [];
    }
  }

  if (!targetId) {
    const quotaSnap = includeQuota ? await fetchQuotaSnapshot({ settings, ...lsOptions }).catch(() => null) : null;
    return {
      ok: false,
      empty: true,
      message: '暂未发现本机会话记录',
      quota: quotaSnap
    };
  }

  const localFiles = findLocalConversationFiles(targetId, fsOptions);
  const dbMeta = localFiles?.dbPath ? readConversationDbMetaSafe(localFiles.dbPath) : { stepMetaMap: new Map(), latestContext: null };
  const events = localFiles?.transcriptPath ? readTranscriptEvents(localFiles.transcriptPath) : [];

  const home = fsOptions.homeDir || os.homedir();
  const summaries = loadConversationSummariesSafe([
    fsOptions.desktopRoot || path.join(home, '.gemini', 'antigravity'),
    fsOptions.cliRoot || path.join(home, '.gemini', 'antigravity-cli')
  ]);
  const summaryMeta = summaries.get(targetId.toLowerCase()) || null;
  const lsSummary = lsSummaries?.[targetId] || lsSummaries?.[targetId.toLowerCase()] || null;

  let inputTokens = 0;
  let cacheReadTokens = 0;
  let outputTokens = 0;
  let thinkingTokens = 0;
  let sessionCostUSD = 0;
  let savedByCacheUSD = 0;
  let turnCount = 0;
  let maxStepIndex = 0;
  let compactionCount = 0;
  let latestModelRaw = (targetId === activeHook?.conversationId ? activeHook?.modelName : '') || '';
  let latestDate = '';
  let latestCtxUsed = dbMeta.latestContext?.usedTokens ?? null;
  let latestCtxMax = dbMeta.latestContext?.maxTokens ?? null;
  let latestBreakdown = dbMeta.latestContext?.groups ?? null;
  const tpsList = [];
  const turnRecords = [];
  let currentTurn = null;
  const seenEventIds = new Set();
  const seenUsageSteps = new Map();
  const usageCalls = [];

  const modelsMap = new Map();
  let modelSwitchCount = 0;
  let familySwitchCount = 0;
  let effortSwitchCount = 0;
  let lastEffectiveModelKey = null;
  let lastEffectiveFamilyKey = null;

  const recordUsage = (stepIndex, turnObj, rawModel, input, cache, output, contextTokens, extra = {}) => {
    const family = rawModel ? normalizeModelKey(rawModel, settings.modelAliases) : null;
    const modelKey = family && family !== 'unknown' ? family : null;
    const effort = rawModel ? extractThinkingEffort(rawModel, settings.modelAliases) : null;
    const modelVariantKey = modelKey ? (effort ? `${modelKey}:${effort.key}` : modelKey) : null;
    const budget = modelKey ? settings.modelBudgets?.[modelKey] : null;
    usageCalls.push({
      stepIndex,
      turnNumber: turnObj?.turnNumber ?? null,
      modelKey,
      modelVariantKey,
      thinkingEffort: effort?.key ?? null,
      inputTokens: input,
      cacheReadTokens: cache,
      outputTokens: output,
      thinkingTokens: extra.thinkingTokens ?? null,
      toolNames: Array.isArray(extra.toolNames) ? extra.toolNames : [],
      contextTokens,
      contextLimit: budget ? Math.ceil(budget.softLimitTokens * budget.warnPercent / 100) : null
    });
  };

  const trackModelUsage = (rawModelName, metrics, turnObj = null) => {
    const raw = String(rawModelName || '').trim();
    if (!raw || raw === 'unknown') return;
    // 无 Token 消耗的空步骤（如占位/中断）不计入模型分布，避免产生虚假切换
    if (metrics.inp + metrics.cap + metrics.outp + metrics.think <= 0) return;
    const mKeyFamily = normalizeModelKey(raw, settings.modelAliases);
    const effort = extractThinkingEffort(raw, settings.modelAliases);
    const mKey = effort ? `${mKeyFamily}:${effort.key}` : mKeyFamily;
    const mLabel = getModelDisplayLabelWithEffort(raw, settings.modelAliases, settings.customPricing);
    if (lastEffectiveModelKey && lastEffectiveModelKey !== mKey) {
      modelSwitchCount += 1;
      const isEffortOnly = Boolean(lastEffectiveFamilyKey && lastEffectiveFamilyKey === mKeyFamily);
      if (isEffortOnly) effortSwitchCount += 1;
      else familySwitchCount += 1;
      if (turnObj && !turnObj.switchedFrom) {
        const prevEntry = modelsMap.get(lastEffectiveModelKey);
        turnObj.switchedFrom = prevEntry?.modelLabel || lastEffectiveModelKey;
        turnObj.switchKind = isEffortOnly ? 'effort' : 'model';
      }
    }
    lastEffectiveModelKey = mKey;
    lastEffectiveFamilyKey = mKeyFamily;

    let entry = modelsMap.get(mKey);
    if (!entry) {
      entry = {
        modelKey: mKey,
        familyKey: mKeyFamily,
        effort: effort?.label || null,
        modelLabel: mLabel,
        callCount: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        costUSD: 0,
        savedUSD: 0
      };
      modelsMap.set(mKey, entry);
    }
    entry.callCount += 1;
    entry.inputTokens += metrics.inp;
    entry.cacheReadTokens += metrics.cap;
    entry.outputTokens += metrics.outp;
    entry.thinkingTokens += metrics.think;
    entry.costUSD += metrics.costUSD;
    entry.savedUSD += metrics.savedUSD;

    if (turnObj) {
      let tm = turnObj.modelCounts.get(mKey);
      if (!tm) {
        tm = { modelKey: mKey, modelLabel: mLabel, effort: effort?.label || null, callCount: 0 };
        turnObj.modelCounts.set(mKey, tm);
      }
      tm.callCount += 1;
    }
  };

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const stepIdx = Number.isInteger(ev.step_index) ? ev.step_index : i;
    if (stepIdx > maxStepIndex) maxStepIndex = stepIdx;

    if (ev.type === 'CHECKPOINT' || ev.type === 'CONTEXT_COMPACTION') {
      compactionCount += 1;
    }
    if (ev.type === 'USER_INPUT') {
      turnCount += 1;
      currentTurn = {
        turnNumber: turnCount,
        stepIndex: stepIdx,
        createdAt: ev.created_at || '',
        userPreview: extractCleanUserPreview(ev.content),
        stepCount: 1,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        costUSD: 0,
        savedUSD: 0,
        tpsSamples: [],
        toolCounts: new Map(),
        modelCounts: new Map(),
        switchedFrom: null,
        switchKind: null,
        contextTokensAfter: null
      };
      turnRecords.push(currentTurn);
      continue;
    }
    if (currentTurn) {
      currentTurn.stepCount += 1;
    }
    if (ev.type !== 'PLANNER_RESPONSE') continue;

    const stepToolNames = [];
    if (Array.isArray(ev.tool_calls)) {
      for (const tc of ev.tool_calls) {
        let tName = typeof tc?.name === 'string' ? tc.name.trim() : '';
        if (!tName) continue;
        if (tName === 'call_mcp_tool') {
          const mcpTool = typeof tc?.arguments?.ToolName === 'string'
            ? tc.arguments.ToolName.trim()
            : (typeof tc?.arguments?.toolName === 'string' ? tc.arguments.toolName.trim() : '');
          if (mcpTool === 'report_progress') tName = 'report_progress';
        }
        stepToolNames.push(tName);
        if (currentTurn) {
          currentTurn.toolCounts.set(tName, (currentTurn.toolCounts.get(tName) || 0) + 1);
        }
      }
    }

    const dbStep = dbMeta.stepMetaMap.get(stepIdx) || null;
    const dbUsage = dbStep?.usage || null;
    const input = tokenCount(ev.input_tokens ?? dbUsage?.inputTokens);
    const cache = tokenCount(ev.cache_read_tokens ?? dbUsage?.cacheReadTokens);
    const output = tokenCount(ev.output_tokens ?? dbUsage?.outputTokens);
    const inp = input ?? 0;
    const cap = cache ?? 0;
    const outp = output ?? 0;
    const think = Math.max(0, Number(ev.thinking_tokens ?? dbUsage?.thinkingTokens ?? 0));
    const observedModel = dbStep?.model || ev.model || dbStep?.modelExactId;
    const modelRaw = String(observedModel || latestModelRaw || 'unknown').trim();
    if (modelRaw && modelRaw !== 'unknown') latestModelRaw = modelRaw;

    let stepCostUSD = 0;
    let stepSavedUSD = 0;
    const responseId = String(ev.response_id || dbStep?.responseId || '').trim();
    const evId = responseId || `${targetId}#${stepIdx}`;
    const dKey = typeof ev.created_at === 'string' && ev.created_at.length >= 10 ? ev.created_at.slice(0, 10) : '';
    const costInfo = calculateCallCost({
      model: modelRaw,
      date: dKey,
      inputTokens: inp,
      cacheReadTokens: cap,
      outputTokens: outp
    }, settings);
    stepCostUSD = costInfo.costUSD;
    stepSavedUSD = costInfo.savedByCacheUSD;

    const isNewUsage = !seenEventIds.has(evId);
    if (isNewUsage) {
      seenEventIds.add(evId);
      inputTokens += inp;
      cacheReadTokens += cap;
      outputTokens += outp;
      thinkingTokens += think;
      if (dKey) latestDate = dKey;
      sessionCostUSD += stepCostUSD;
      savedByCacheUSD += stepSavedUSD;
    }

    let stepTps = null;
    const decodeInfo = computeDecodeSpeed({
      outputTokens: outp,
      ttftSec: dbStep?.ttftSec ?? null,
      streamingSec: dbStep?.streamingSec ?? null
    });
    if (decodeInfo.speed !== null) {
      tpsList.push(decodeInfo.speed);
      stepTps = decodeInfo.speed;
    }

    const stepCtxUsed = dbStep?.context?.usedTokens ?? (inp + cap + outp);
    if (dbStep?.context?.maxTokens) latestCtxMax = dbStep.context.maxTokens;
    if (dbStep?.context?.groups) latestBreakdown = dbStep.context.groups;
    if (stepCtxUsed > 0) latestCtxUsed = stepCtxUsed;

    if (!currentTurn) {
      turnCount += 1;
      currentTurn = {
        turnNumber: turnCount,
        stepIndex: stepIdx,
        createdAt: ev.created_at || '',
        userPreview: '',
        stepCount: 1,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        costUSD: 0,
        savedUSD: 0,
        tpsSamples: [],
        toolCounts: new Map(),
        modelCounts: new Map(),
        switchedFrom: null,
        switchKind: null,
        contextTokensAfter: null
      };
      turnRecords.push(currentTurn);
    }
    if (isNewUsage && inp + cap + outp + think > 0) {
      seenUsageSteps.set(stepIdx, responseId);
      recordUsage(
        stepIdx,
        currentTurn,
        observedModel,
        input,
        cache,
        output,
        dbStep?.context?.usedTokens ?? (input !== null && cache !== null ? inp + cap + outp : null),
        { thinkingTokens: think, toolNames: stepToolNames }
      );
      trackModelUsage(modelRaw, { inp, cap, outp, think, costUSD: stepCostUSD, savedUSD: stepSavedUSD }, currentTurn);
    }
    if (!isNewUsage) continue;
    currentTurn.inputTokens += inp;
    currentTurn.cacheReadTokens += cap;
    currentTurn.outputTokens += outp;
    currentTurn.thinkingTokens += think;
    currentTurn.costUSD += stepCostUSD;
    currentTurn.savedUSD += stepSavedUSD;
    if (stepTps !== null) currentTurn.tpsSamples.push(stepTps);
    currentTurn.contextTokensAfter = stepCtxUsed;
  }

  // 若 LS generatorMetadata 比本地 transcript 更前（例如正在流式或刚完成还未落盘），补充增量
  for (const gm of lsGenMeta) {
    const cm = gm?.chatModel || {};
    const lastRetry = Array.isArray(cm.retryInfos) && cm.retryInfos.length ? cm.retryInfos[cm.retryInfos.length - 1] : null;
    const usage = lastRetry?.usage || cm.usage || null;
    if (!usage) continue;

    const respId = String(usage.responseId || '').trim();
    const gmStepIdxs = Array.isArray(gm.stepIndices) ? gm.stepIndices.filter(Number.isInteger) : [];
    const topStep = gmStepIdxs.length ? Math.max(...gmStepIdxs) : null;
    const fallbackId = topStep !== null ? `${targetId}#${topStep}` : '';
    const dedupeKey = respId || fallbackId;
    if (topStep !== null && topStep > maxStepIndex) maxStepIndex = topStep;

    const observedModel = cm.modelLabel || cm.model;
    const modelRaw = String(observedModel || latestModelRaw || 'unknown').trim();
    if (modelRaw && modelRaw !== 'unknown') latestModelRaw = modelRaw;

    const sSec = parseDurationSec(cm.streamingDuration);
    const tSec = parseDurationSec(cm.timeToFirstToken);
    const output = tokenCount(usage.outputTokens);
    const outp = output ?? 0;
    const lsDecode = computeDecodeSpeed({ outputTokens: outp, ttftSec: tSec, streamingSec: sSec });
    if (lsDecode.speed !== null) {
      tpsList.push(lsDecode.speed);
    }

    const alreadyLogged = gmStepIdxs.some((step) => {
      const logResponseId = seenUsageSteps.get(step);
      return logResponseId !== undefined && (!logResponseId || !respId || logResponseId === respId);
    });
    if (dedupeKey && !seenEventIds.has(dedupeKey) && !alreadyLogged) {
      seenEventIds.add(dedupeKey);
      const input = tokenCount(usage.inputTokens);
      const cache = tokenCount(usage.cacheReadTokens);
      const inp = input ?? 0;
      const cap = cache ?? 0;
      const think = Math.max(0, Number(usage.thinkingOutputTokens ?? 0));
      inputTokens += inp;
      cacheReadTokens += cap;
      outputTokens += outp;
      thinkingTokens += think;
      const costInfo = calculateCallCost({
        model: modelRaw,
        date: latestDate,
        inputTokens: inp,
        cacheReadTokens: cap,
        outputTokens: outp
      }, settings);
      sessionCostUSD += costInfo.costUSD;
      savedByCacheUSD += costInfo.savedByCacheUSD;
      if (inp + cap + outp + think > 0) {
        const matchingTurn = topStep === null ? null : turnRecords.findLast((turn) => turn.stepIndex <= topStep);
        recordUsage(
          topStep ?? maxStepIndex,
          matchingTurn,
          observedModel,
          input,
          cache,
          output,
          input !== null && cache !== null ? inp + cap + outp : null,
          { thinkingTokens: think }
        );
      }
      trackModelUsage(modelRaw, {
        inp,
        cap,
        outp,
        think,
        costUSD: costInfo.costUSD,
        savedUSD: costInfo.savedByCacheUSD
      });
      if (inp + cap + outp > 0) latestCtxUsed = inp + cap + outp;
    }
  }

  const modelKey = normalizeModelKey(latestModelRaw, settings.modelAliases);
  const modelEffort = extractThinkingEffort(latestModelRaw, settings.modelAliases)?.label || null;
  const modelLabel = getModelDisplayLabelWithEffort(latestModelRaw, settings.modelAliases, settings.customPricing);
  const modelBaseLabel = getModelDisplayLabel(latestModelRaw, settings.modelAliases, settings.customPricing);
  const quotaSnap = (includeQuota || !latestCtxMax)
    ? await fetchQuotaSnapshot({ settings, ...lsOptions }).catch(() => null)
    : null;
  const quotaModel = quotaSnap?.models?.find((m) => m.modelKey === modelKey) || null;
  const hostMaxTokens = latestCtxMax || quotaModel?.maxTokens || 256000;
  const userBudget = settings.modelBudgets?.[modelKey] || null;
  const softBudgetTokens = userBudget?.softLimitTokens || hostMaxTokens;
  const warnPercent = userBudget?.warnPercent || 80;

  const totalTokens = inputTokens + cacheReadTokens + outputTokens;
  const promptTotal = inputTokens + cacheReadTokens;
  const cacheHitRate = promptTotal > 0 ? Number(((cacheReadTokens / promptTotal) * 100).toFixed(1)) : 0;
  const compactInfo = dbMeta.compactInfo || {
    completedCompactCount: 0,
    hasPendingCompact: false,
    compacted: false,
    postCompactUsedTokens: null
  };
  const compactedNow = Boolean(compactInfo.compacted && compactInfo.postCompactUsedTokens !== null);
  const usedCtx = compactedNow ? compactInfo.postCompactUsedTokens : (latestCtxUsed ?? 0);
  const effectiveCompactionCount = Math.max(compactionCount, Number(compactInfo.completedCompactCount || 0));
  const hostPercent = hostMaxTokens > 0 ? Number(Math.min(100, (usedCtx / hostMaxTokens) * 100).toFixed(1)) : 0;
  const softPercent = softBudgetTokens > 0 ? Number(Math.min(100, (usedCtx / softBudgetTokens) * 100).toFixed(1)) : 0;
  const composition = buildContextComposition({
    breakdown: latestBreakdown,
    events,
    usedTokens: usedCtx,
    maxTokens: hostMaxTokens,
    turnRecords
  });
  const { usageStats, diagnostics } = analyzeSessionUsage({
    calls: usageCalls,
    toolContext: composition.source === 'official'
      ? { usedTokens: composition.usedTokens, turns: composition.turnToolsByNumber }
      : null,
    contextSummary: {
      usedTokens: usedCtx,
      softBudgetTokens,
      hostMaxTokens,
      warnPercent,
      softPercent,
      cacheHitRate,
      thinkingTokens,
      outputTokens,
      turnCount: Math.max(turnCount, seenEventIds.size ? 1 : 0),
      modelEffort
    }
  });

  // 汇总近 20 轮详细信息（含提问摘要、费用、速率与每轮工具 Token 拆分）
  const recentTurns = [];
  const sliceStart = Math.max(0, turnRecords.length - 20);
  const turnToolsMap = composition.turnToolsByNumber || {};
  for (let i = sliceStart; i < turnRecords.length; i++) {
    const cur = turnRecords[i];
    const prev = i > 0 ? turnRecords[i - 1] : null;
    const delta = (prev && cur.contextTokensAfter != null && prev.contextTokensAfter != null)
      ? cur.contextTokensAfter - prev.contextTokensAfter
      : null;

    const officialTools = turnToolsMap[cur.turnNumber];
    let tools = [];
    if (Array.isArray(officialTools) && officialTools.length > 0) {
      tools = officialTools;
    } else if (cur.toolCounts.size > 0) {
      tools = Array.from(cur.toolCounts.entries())
        .map(([name, count]) => ({ name, count, tokens: 0 }))
        .sort((a, b) => b.count - a.count);
    }

    const avgTps = cur.tpsSamples.length
      ? Number((cur.tpsSamples.reduce((a, b) => a + b, 0) / cur.tpsSamples.length).toFixed(1))
      : null;

    const turnModels = cur.modelCounts ? Array.from(cur.modelCounts.values()) : [];

    recentTurns.push({
      turnNumber: cur.turnNumber,
      stepIndex: cur.stepIndex,
      stepCount: cur.stepCount,
      createdAt: cur.createdAt,
      userPreview: cur.userPreview,
      contextTokens: cur.contextTokensAfter,
      deltaTokens: delta,
      inputTokens: cur.inputTokens,
      cacheReadTokens: cur.cacheReadTokens,
      outputTokens: cur.outputTokens,
      thinkingTokens: cur.thinkingTokens,
      costUSD: Number(cur.costUSD.toFixed(4)),
      savedUSD: Number(cur.savedUSD.toFixed(4)),
      avgTps,
      tools,
      models: turnModels,
      switchedFrom: cur.switchedFrom || null,
      switchKind: cur.switchKind || null
    });
  }

  const modelsUsed = Array.from(modelsMap.values())
    .map((m) => ({
      ...m,
      costUSD: Number(m.costUSD.toFixed(4)),
      savedUSD: Number(m.savedUSD.toFixed(4))
    }))
    .sort((a, b) => b.callCount - a.callCount);

  const stepCount = Math.max(
    Number(lsSummary?.stepCount ?? 0),
    Number(summaryMeta?.stepCount ?? 0),
    events.length,
    maxStepIndex + (events.length ? 1 : 0)
  );
  const latestTps = tpsList.length ? tpsList[tpsList.length - 1] : null;

  return {
    ok: true,
    conversationId: targetId,
    activeConversationId: activeConversationId || targetId,
    title: summaryMeta?.title || lsSummary?.summary || summaryMeta?.preview || targetId.slice(0, 8),
    status: String(lsSummary?.status || summaryMeta?.status || ''),
    modelKey,
    modelLabel,
    modelBaseLabel,
    modelEffort,
    modelSwitchCount,
    familySwitchCount,
    effortSwitchCount,
    modelsUsed,
    usageStats,
    diagnostics,
    turnCount: Math.max(turnCount, seenEventIds.size ? 1 : 0),
    stepCount,
    tps: latestTps,
    totalTokens,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    thinkingTokens,
    cacheHitRate,
    sessionCostUSD: Number(sessionCostUSD.toFixed(4)),
    savedByCacheUSD: Number(savedByCacheUSD.toFixed(4)),
    context: {
      usedTokens: usedCtx,
      hostMaxTokens,
      softBudgetTokens,
      warnPercent,
      hostPercent,
      softPercent,
      isOverWarn: softPercent >= warnPercent,
      compactionCount: effectiveCompactionCount,
      compacted: compactedNow,
      completedCompactCount: Number(compactInfo.completedCompactCount || 0),
      hasPendingCompact: Boolean(compactInfo.hasPendingCompact),
      breakdown: latestBreakdown,
      composition
    },
    recentTurns: recentTurns.reverse(),
    quota: quotaSnap,
    generatedAtMs: Date.now()
  };
}
