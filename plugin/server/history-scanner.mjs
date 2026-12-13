import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readConversationDbMetaSafe, loadConversationSummariesSafe } from './proto-reader.mjs';
import { calculateCallCost, getModelDisplayLabel, normalizeModelKey } from './pricing.mjs';
import { computeDecodeSpeed, computePercentile, extractWorkspaceLabel } from './metrics-utils.mjs';

const SKIP_DIRS = new Set(['steps', 'scratch', 'node_modules', '.git', 'tempmediaStorage']);
const MAX_TASK_GAP_MS = 30 * 60 * 1000;

function formatLocalDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMedian(nums) {
  if (!nums.length) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function resolveScanRoots(options = {}) {
  const home = options.homeDir || os.homedir();
  const desktopRoot = options.desktopRoot || path.join(home, '.gemini', 'antigravity');
  const cliRoot = options.cliRoot || path.join(home, '.gemini', 'antigravity-cli');
  return {
    desktopDirs: fs.existsSync(desktopRoot) ? [desktopRoot] : [],
    cliDirs: options.includeCli !== false && fs.existsSync(cliRoot) ? [cliRoot] : []
  };
}

function collectTranscriptFiles(rootDir, sourceName) {
  const brainDir = path.join(rootDir, 'brain');
  const convDir = path.join(rootDir, 'conversations');
  const jobs = [];
  if (!fs.existsSync(brainDir)) return jobs;

  let entries = [];
  try {
    entries = fs.readdirSync(brainDir, { withFileTypes: true });
  } catch {
    return jobs;
  }

  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const dirPath = path.join(brainDir, entry.name);
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;

    const stdLog = path.join(dirPath, '.system_generated', 'logs', 'transcript.jsonl');
    const directLog = path.join(dirPath, 'transcript.jsonl');
    if (fs.existsSync(stdLog)) {
      jobs.push({ path: stdLog, conversationId: entry.name, source: sourceName, convDir });
    } else if (fs.existsSync(directLog)) {
      jobs.push({ path: directLog, conversationId: entry.name, source: sourceName, convDir });
    }
  }
  return jobs;
}

// 单文件内存缓存：key = filePath -> { sig, value }
const fileParseCache = new Map();
const LEDGER_CACHE_VERSION = 3;
let ledgerHydrated = false;

function parseTranscriptFile(job) {
  const st = fs.statSync(job.path);
  const sig = `${st.size}:${st.mtimeMs}`;
  const dbPath = path.join(job.convDir, `${job.conversationId}.db`);
  let dbSig = 'missing';
  try {
    if (fs.existsSync(dbPath)) {
      const dst = fs.statSync(dbPath);
      dbSig = `${dst.size}:${dst.mtimeMs}`;
    }
  } catch { /* ignore */ }
  const combinedSig = `${sig}|${dbSig}`;
  const cached = fileParseCache.get(job.path);
  if (cached && cached.sig === combinedSig) {
    return { value: cached.value, cacheHit: true };
  }

  const raw = fs.readFileSync(job.path, 'utf8');
  const lines = raw.split(/\r?\n/);
  const dbMeta = readConversationDbMetaSafe(dbPath);

  const calls = [];
  let userTurnStarts = [];
  let lastTurnEndMs = null;
  let longestTaskSec = 0;
  let activeTurnStartMs = null;
  let sessionFirstDate = null;
  let latestTimestampMs = 0;
  let accountEmail = '';

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trim();
    if (!line || line[0] !== '{') continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const tsMs = Date.parse(obj.created_at || '');
    const validTs = Number.isFinite(tsMs) && tsMs > 946684800000;
    if (validTs) {
      if (tsMs > latestTimestampMs) latestTimestampMs = tsMs;
      const dKey = formatLocalDateKey(new Date(tsMs));
      if (!sessionFirstDate || dKey < sessionFirstDate) sessionFirstDate = dKey;
    }

    if (!accountEmail && typeof obj.account_email === 'string' && obj.account_email.trim()) {
      accountEmail = obj.account_email.trim();
    }

    if (obj.type === 'USER_INPUT' && validTs) {
      if (activeTurnStartMs !== null && lastTurnEndMs !== null && lastTurnEndMs >= activeTurnStartMs) {
        const dur = (lastTurnEndMs - activeTurnStartMs) / 1000;
        if (dur > longestTaskSec && dur * 1000 <= MAX_TASK_GAP_MS) longestTaskSec = dur;
      }
      activeTurnStartMs = tsMs;
      lastTurnEndMs = tsMs;
      userTurnStarts.push({ stepIndex: obj.step_index ?? idx, tsMs });
      continue;
    }

    if (obj.type !== 'PLANNER_RESPONSE') continue;

    if (validTs && activeTurnStartMs !== null && tsMs >= activeTurnStartMs && tsMs - activeTurnStartMs <= MAX_TASK_GAP_MS) {
      lastTurnEndMs = tsMs;
      const dur = (tsMs - activeTurnStartMs) / 1000;
      if (dur > longestTaskSec) longestTaskSec = dur;
    }

    const stepIndex = Number.isInteger(obj.step_index) ? obj.step_index : idx;
    const dbStep = dbMeta.stepMetaMap.get(stepIndex) || null;
    const dbUsage = dbStep?.usage || null;

    const inputTokens = Math.max(0, Number(obj.input_tokens ?? dbUsage?.inputTokens ?? 0));
    const cacheReadTokens = Math.max(0, Number(obj.cache_read_tokens ?? dbUsage?.cacheReadTokens ?? 0));
    const outputTokens = Math.max(0, Number(obj.output_tokens ?? dbUsage?.outputTokens ?? 0));
    const thinkingTokens = Math.max(0, Number(obj.thinking_tokens ?? dbUsage?.thinkingTokens ?? 0));
    const totalTokens = inputTokens + cacheReadTokens + outputTokens;
    if (totalTokens <= 0) continue;

    const rawModel = String(dbStep?.model || obj.model || dbStep?.modelExactId || 'unknown').trim();
    const responseId = String(obj.response_id || dbStep?.responseId || '').trim();
    const eventId = responseId || `${job.conversationId}#${stepIndex}`;

    const ttftSec = typeof dbStep?.ttftSec === 'number' ? dbStep.ttftSec : (typeof obj.ttft_sec === 'number' ? obj.ttft_sec : null);
    const streamingSec = typeof dbStep?.streamingSec === 'number' ? dbStep.streamingSec : (typeof obj.streaming_sec === 'number' ? obj.streaming_sec : null);
    const durationSec = (ttftSec !== null || streamingSec !== null)
      ? Number(((ttftSec || 0) + (streamingSec || 0)).toFixed(4))
      : null;
    const decode = computeDecodeSpeed({ outputTokens, ttftSec, streamingSec });

    calls.push({
      eventId,
      conversationId: job.conversationId,
      stepIndex,
      source: job.source,
      account: accountEmail || '',
      rawModel,
      createdAt: obj.created_at || (validTs ? new Date(tsMs).toISOString() : ''),
      timestampMs: validTs ? tsMs : 0,
      date: validTs ? formatLocalDateKey(new Date(tsMs)) : '',
      inputTokens,
      cacheReadTokens,
      outputTokens,
      thinkingTokens,
      totalTokens,
      ttftSec,
      streamingSec,
      durationSec,
      tps: decode.speed,
      e2eTps: decode.e2eSpeed,
      validForWeightedSpeed: decode.validForWeighted,
      contextUsedTokens: dbStep?.context?.usedTokens ?? null,
      contextMaxTokens: dbStep?.context?.maxTokens ?? null
    });
  }

  const compactInfo = dbMeta.compactInfo || {};
  const lastCall = calls.length ? calls[calls.length - 1] : null;
  const rawCtxUsed = dbMeta.latestContext?.usedTokens ?? lastCall?.contextUsedTokens ?? (lastCall ? lastCall.inputTokens + lastCall.cacheReadTokens + lastCall.outputTokens : 0);
  const ctxMax = dbMeta.latestContext?.maxTokens ?? lastCall?.contextMaxTokens ?? 256000;
  const compacted = Boolean(compactInfo.compacted && compactInfo.postCompactUsedTokens != null);
  const effectiveCtxUsed = compacted ? compactInfo.postCompactUsedTokens : (rawCtxUsed || 0);

  const result = {
    conversationId: job.conversationId,
    source: job.source,
    accountEmail,
    calls,
    toolEvents: Array.isArray(dbMeta.toolEvents) ? dbMeta.toolEvents : [],
    turnCount: userTurnStarts.length,
    longestTaskSec: Number(longestTaskSec.toFixed(1)),
    latestTimestampMs,
    firstDate: sessionFirstDate,
    contextUsed: effectiveCtxUsed,
    contextMax: ctxMax || 256000,
    compacted
  };
  fileParseCache.set(job.path, { sig: combinedSig, value: result });
  return { value: result, cacheHit: false };
}

export function clearScannerCaches() {
  fileParseCache.clear();
  ledgerHydrated = false;
}

function computeStreaks(dayKeysSorted, todayKey) {
  if (!dayKeysSorted.length) return { longestStreakDays: 0, currentStreakDays: 0 };
  const set = new Set(dayKeysSorted);
  let longest = 0;
  let run = 0;
  let prevMs = null;

  for (const key of dayKeysSorted) {
    const ms = Date.parse(`${key}T00:00:00Z`);
    if (prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prevMs = ms;
  }

  let current = 0;
  let cursorMs = Date.parse(`${todayKey}T00:00:00Z`);
  if (!set.has(todayKey)) {
    cursorMs -= 86400000;
  }
  while (true) {
    const key = new Date(cursorMs).toISOString().slice(0, 10);
    if (!set.has(key)) break;
    current += 1;
    cursorMs -= 86400000;
  }
  return { longestStreakDays: longest, currentStreakDays: current };
}

function getIsoWeekKey(dateKey) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * 扫描并聚合桌面端 + CLI 的历史用量数据。
 */
export function scanUsageHistory(options = {}) {
  const settings = options.settings || {};
  const sourceFilter = options.source === 'desktop' || options.source === 'cli' ? options.source : 'all';
  const accountFilter = typeof options.account === 'string' && options.account.trim() && options.account !== 'all'
    ? options.account.trim()
    : 'all';
  const defaultAccountEmail = typeof options.currentAccountEmail === 'string' ? options.currentAccountEmail.trim() : '';

  const { desktopDirs, cliDirs } = resolveScanRoots({
    homeDir: options.homeDir,
    desktopRoot: options.desktopRoot,
    cliRoot: options.cliRoot,
    includeCli: settings.includeCli !== false
  });

  const store = options.store || null;
  if (store && !ledgerHydrated) {
    ledgerHydrated = true;
    try {
      const saved = store.loadLedgerCache();
      if (saved?.version === LEDGER_CACHE_VERSION && saved.files && typeof saved.files === 'object') {
        for (const [fPath, entry] of Object.entries(saved.files)) {
          if (entry && typeof entry.sig === 'string' && entry.value && Array.isArray(entry.value.calls)) {
            fileParseCache.set(fPath, { sig: entry.sig, value: entry.value });
          }
        }
      }
    } catch { /* ignore */ }
  }

  const summaries = loadConversationSummariesSafe([...desktopDirs, ...cliDirs]);
  const jobs = [
    ...desktopDirs.flatMap((d) => collectTranscriptFiles(d, 'desktop')),
    ...cliDirs.flatMap((d) => collectTranscriptFiles(d, 'cli'))
  ];

  // 清理已不存在的缓存条目（如被删会话）
  let cacheMutated = false;
  if (fileParseCache.size > jobs.length) {
    for (const cachedPath of Array.from(fileParseCache.keys())) {
      if (!fs.existsSync(cachedPath)) {
        fileParseCache.delete(cachedPath);
        cacheMutated = true;
      }
    }
  }

  // 去重所有调用事件 & 收集会话级摘要与工具事件
  const dedupedCalls = new Map();
  const discoveredAccounts = new Set();
  if (defaultAccountEmail) discoveredAccounts.add(defaultAccountEmail);

  let longestTaskSecGlobal = 0;
  const sessionMetaById = new Map();
  const allToolEvents = [];

  for (const job of jobs) {
    let parsed;
    try {
      const res = parseTranscriptFile(job);
      parsed = res.value;
      if (!res.cacheHit) cacheMutated = true;
    } catch {
      continue;
    }
    const acct = parsed.accountEmail || defaultAccountEmail || '本机默认账号';
    if (acct) discoveredAccounts.add(acct);

    const matchesSource = sourceFilter === 'all' || job.source === sourceFilter;
    const matchesAccount = accountFilter === 'all' || acct === accountFilter;
    if (!matchesSource || !matchesAccount) continue;

    if (parsed.longestTaskSec > longestTaskSecGlobal) {
      longestTaskSecGlobal = parsed.longestTaskSec;
    }

    const summary = summaries.get(job.conversationId.toLowerCase());
    const workspace = extractWorkspaceLabel(summary?.workspaceUris) || '全局对话';
    const sessionTitle = summary?.title || summary?.preview || job.conversationId.slice(0, 8);
    const toolList = Array.isArray(parsed.toolEvents) ? parsed.toolEvents : [];

    for (const ev of toolList) {
      allToolEvents.push({
        ...ev,
        conversationId: job.conversationId,
        workspace,
        date: ev.atMs > 0 ? formatLocalDateKey(new Date(ev.atMs)) : (parsed.latestTimestampMs > 0 ? formatLocalDateKey(new Date(parsed.latestTimestampMs)) : '')
      });
    }

    const existingSess = sessionMetaById.get(job.conversationId);
    if (!existingSess || (parsed.latestTimestampMs || 0) >= existingSess.updatedAtMs) {
      sessionMetaById.set(job.conversationId, {
        conversationId: job.conversationId,
        title: sessionTitle,
        workspace,
        source: job.source,
        turnCount: parsed.turnCount || 0,
        toolCalls: toolList.length,
        toolDurationSec: toolList.reduce((sum, e) => sum + (Number(e.durationSec) || 0), 0),
        contextUsed: parsed.contextUsed || 0,
        contextMax: parsed.contextMax || 256000,
        compacted: Boolean(parsed.compacted),
        updatedAtMs: parsed.latestTimestampMs || 0
      });
    }

    for (const rawCall of parsed.calls) {
      const modelKey = normalizeModelKey(rawCall.rawModel, settings.modelAliases);
      const modelLabel = getModelDisplayLabel(rawCall.rawModel, settings.modelAliases, settings.customPricing);
      const costInfo = calculateCallCost({ ...rawCall, modelKey, model: rawCall.rawModel }, settings);
      const enriched = {
        ...rawCall,
        account: acct,
        sessionTitle,
        workspace,
        modelKey,
        modelLabel,
        ...costInfo
      };

      const prev = dedupedCalls.get(enriched.eventId);
      if (!prev || enriched.totalTokens >= prev.totalTokens) {
        dedupedCalls.set(enriched.eventId, enriched);
      }
    }
  }

  const now = options.nowMs ? new Date(options.nowMs) : new Date();
  const todayKey = formatLocalDateKey(now);
  const monthPrefix = todayKey.slice(0, 7);
  const yearPrefix = todayKey.slice(0, 4);

  const periods = {
    all: { tokens: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, costUSD: 0, savedUSD: 0, requests: 0, days: new Set() },
    today: { tokens: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, costUSD: 0, savedUSD: 0, requests: 0 },
    month: { tokens: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, costUSD: 0, savedUSD: 0, requests: 0, days: new Set() },
    year: { tokens: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, costUSD: 0, savedUSD: 0, requests: 0, days: new Set() }
  };

  const dailyMap = new Map();
  const hourlyBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    date: todayKey,
    tokens: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    costUSD: 0,
    savedUSD: 0,
    requests: 0,
    modelStats: new Map()
  }));
  const modelMap = new Map();
  const speedMap = new Map();
  const allCalls = Array.from(dedupedCalls.values());

  const addModelStat = (map, c) => {
    let entry = map.get(c.modelLabel);
    if (!entry) {
      entry = { label: c.modelLabel, tokens: 0, costUSD: 0, requests: 0 };
      map.set(c.modelLabel, entry);
    }
    entry.tokens += c.totalTokens;
    entry.costUSD += c.costUSD;
    entry.requests += 1;
  };

  const formatModelStats = (map) =>
    Array.from(map.values())
      .map((m) => ({
        label: m.label,
        tokens: m.tokens,
        costUSD: Number(m.costUSD.toFixed(4)),
        requests: m.requests
      }))
      .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests);

  let firstUseDate = null;

  for (const c of allCalls) {
    if (c.date && (!firstUseDate || c.date < firstUseDate)) firstUseDate = c.date;

    const addBucket = (b) => {
      b.tokens += c.totalTokens;
      b.inputTokens += c.inputTokens;
      b.cacheReadTokens += c.cacheReadTokens;
      b.outputTokens += c.outputTokens;
      b.costUSD += c.costUSD;
      b.savedUSD += c.savedByCacheUSD;
      b.requests += 1;
      if (b.days && c.date) b.days.add(c.date);
    };

    addBucket(periods.all);
    if (c.date === todayKey) addBucket(periods.today);
    if (c.date.startsWith(monthPrefix)) addBucket(periods.month);
    if (c.date.startsWith(yearPrefix)) addBucket(periods.year);

    if (c.date) {
      let day = dailyMap.get(c.date);
      if (!day) {
        day = {
          date: c.date,
          tokens: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          costUSD: 0,
          savedUSD: 0,
          requests: 0,
          byModel: {},
          _modelStats: new Map()
        };
        dailyMap.set(c.date, day);
      }
      day.tokens += c.totalTokens;
      day.inputTokens += c.inputTokens;
      day.cacheReadTokens += c.cacheReadTokens;
      day.outputTokens += c.outputTokens;
      day.costUSD += c.costUSD;
      day.savedUSD += c.savedByCacheUSD;
      day.requests += 1;
      day.byModel[c.modelLabel] = (day.byModel[c.modelLabel] || 0) + c.totalTokens;
      addModelStat(day._modelStats, c);
    }

    if (c.date === todayKey && Number.isFinite(c.timestampMs) && c.timestampMs > 0) {
      const h = new Date(c.timestampMs).getHours();
      const hb = hourlyBuckets[h];
      if (hb) {
        hb.tokens += c.totalTokens;
        hb.inputTokens += c.inputTokens;
        hb.cacheReadTokens += c.cacheReadTokens;
        hb.outputTokens += c.outputTokens;
        hb.costUSD += c.costUSD;
        hb.savedUSD += c.savedByCacheUSD;
        hb.requests += 1;
        addModelStat(hb.modelStats, c);
      }
    }

    let mAgg = modelMap.get(c.modelKey);
    if (!mAgg) {
      mAgg = {
        modelKey: c.modelKey,
        modelLabel: c.modelLabel,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        totalTokens: 0,
        costUSD: 0,
        savedUSD: 0,
        requests: 0
      };
      modelMap.set(c.modelKey, mAgg);
    }
    mAgg.inputTokens += c.inputTokens;
    mAgg.cacheReadTokens += c.cacheReadTokens;
    mAgg.outputTokens += c.outputTokens;
    mAgg.thinkingTokens += c.thinkingTokens;
    mAgg.totalTokens += c.totalTokens;
    mAgg.costUSD += c.costUSD;
    mAgg.savedUSD += c.savedByCacheUSD;
    mAgg.requests += 1;

    if (c.tps !== null || c.ttftSec !== null) {
      let sAgg = speedMap.get(c.modelKey);
      if (!sAgg) {
        sAgg = {
          modelKey: c.modelKey,
          modelLabel: c.modelLabel,
          tpsSamples: [],
          ttftSamples: [],
          weightedOutSum: 0,
          weightedStreamSum: 0,
          totalOutputTokens: 0
        };
        speedMap.set(c.modelKey, sAgg);
      }
      if (c.tps !== null) {
        sAgg.tpsSamples.push(c.tps);
        if (c.validForWeightedSpeed && typeof c.streamingSec === 'number' && c.streamingSec > 0) {
          sAgg.weightedOutSum += c.outputTokens;
          sAgg.weightedStreamSum += c.streamingSec;
        }
      }
      if (c.ttftSec !== null) sAgg.ttftSamples.push(c.ttftSec);
      sAgg.totalOutputTokens += c.outputTokens;
    }
  }

  const dayKeysSorted = Array.from(dailyMap.keys()).sort();
  let peakDay = { date: '', tokens: 0 };
  for (const day of dailyMap.values()) {
    if (day.tokens > peakDay.tokens) {
      peakDay = { date: day.date, tokens: day.tokens };
    }
  }
  const streaks = computeStreaks(dayKeysSorted, todayKey);

  const finalizePeriod = (p) => {
    const activeDays = p.days ? Math.max(1, p.days.size) : 1;
    return {
      tokens: p.tokens,
      inputTokens: p.inputTokens,
      cacheReadTokens: p.cacheReadTokens,
      outputTokens: p.outputTokens,
      costUSD: Number(p.costUSD.toFixed(4)),
      savedUSD: Number(p.savedUSD.toFixed(4)),
      dailyAvgCostUSD: Number((p.costUSD / activeDays).toFixed(4)),
      requests: p.requests,
      activeDays: p.days ? p.days.size : (p.requests > 0 ? 1 : 0)
    };
  };

  const byModel = Array.from(modelMap.values())
    .map((m) => {
      const promptTotal = m.inputTokens + m.cacheReadTokens;
      return {
        ...m,
        costUSD: Number(m.costUSD.toFixed(4)),
        savedUSD: Number(m.savedUSD.toFixed(4)),
        cacheHitRate: promptTotal > 0 ? Number(((m.cacheReadTokens / promptTotal) * 100).toFixed(1)) : 0
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens);

  const speedByModel = Array.from(speedMap.values())
    .map((s) => {
      const avgTps = s.weightedStreamSum > 0
        ? Number((s.weightedOutSum / s.weightedStreamSum).toFixed(1))
        : (s.tpsSamples.length
          ? Number((s.tpsSamples.reduce((a, b) => a + b, 0) / s.tpsSamples.length).toFixed(1))
          : null);
      const p50Val = computePercentile(s.tpsSamples, 0.5);
      const p50Tps = p50Val !== null ? Number(p50Val.toFixed(1)) : null;
      const avgTtftSec = s.ttftSamples.length
        ? Number((s.ttftSamples.reduce((a, b) => a + b, 0) / s.ttftSamples.length).toFixed(2))
        : null;
      const p95Val = computePercentile(s.ttftSamples, 0.95);
      const p95TtftSec = p95Val !== null ? Number(p95Val.toFixed(2)) : null;
      return {
        modelKey: s.modelKey,
        modelLabel: s.modelLabel,
        avgTps,
        p50Tps,
        avgTtftSec,
        p95TtftSec,
        sampleCount: Math.max(s.tpsSamples.length, s.ttftSamples.length),
        totalOutputTokens: s.totalOutputTokens
      };
    })
    .sort((a, b) => (b.avgTps || 0) - (a.avgTps || 0));

  const recentRequests = [...allCalls]
    .sort((a, b) => b.timestampMs - a.timestampMs || b.stepIndex - a.stepIndex)
    .slice(0, 300)
    .map((c) => ({
      eventId: c.eventId,
      conversationId: c.conversationId,
      sessionTitle: c.sessionTitle,
      workspace: c.workspace || '全局对话',
      source: c.source,
      modelLabel: c.modelLabel,
      modelKey: c.modelKey,
      createdAt: c.createdAt,
      inputTokens: c.inputTokens,
      cacheReadTokens: c.cacheReadTokens,
      outputTokens: c.outputTokens,
      thinkingTokens: c.thinkingTokens || 0,
      totalTokens: c.totalTokens,
      tps: c.tps,
      e2eTps: c.e2eTps ?? null,
      ttftSec: c.ttftSec,
      streamingSec: c.streamingSec ?? null,
      costUSD: Number(c.costUSD.toFixed(4)),
      savedByCacheUSD: Number(c.savedByCacheUSD.toFixed(4))
    }));

  // 效率分析四时段桶（今日 / 近7天 / 近30天 / 全部）
  const nowMs = now.getTime();
  const day7Cutoff = nowMs - 7 * 86400_000;
  const day30Cutoff = nowMs - 30 * 86400_000;
  const makeEffBucket = () => ({
    tokens: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    thinkingTokens: 0,
    replyTokens: 0,
    outputTokens: 0,
    costUSD: 0,
    savedUSD: 0,
    requests: 0,
    toolCalls: 0,
    waitSec: 0,
    thinkSec: 0,
    replySec: 0,
    toolSec: 0,
    weightedOutSum: 0,
    weightedStreamSum: 0,
    ttftSamples: [],
    byTool: new Map(),
    byCommand: new Map(),
    bySkill: new Map(),
    byWorkspace: new Map()
  });
  const effBuckets = {
    today: makeEffBucket(),
    week: makeEffBucket(),
    month: makeEffBucket(),
    all: makeEffBucket()
  };

  const addCallToEff = (b, c) => {
    const replyTok = Math.max(0, (c.outputTokens || 0) - (c.thinkingTokens || 0));
    b.tokens += c.totalTokens;
    b.inputTokens += c.inputTokens;
    b.cacheReadTokens += c.cacheReadTokens;
    b.thinkingTokens += c.thinkingTokens || 0;
    b.replyTokens += replyTok;
    b.outputTokens += c.outputTokens;
    b.costUSD += c.costUSD;
    b.savedUSD += c.savedByCacheUSD;
    b.requests += 1;
    if (typeof c.ttftSec === 'number' && c.ttftSec > 0) {
      b.waitSec += c.ttftSec;
      b.ttftSamples.push(c.ttftSec);
    }
    if (typeof c.streamingSec === 'number' && c.streamingSec > 0) {
      const outSum = (c.thinkingTokens || 0) + replyTok;
      const thinkShare = outSum > 0 ? (c.thinkingTokens || 0) / outSum : 0;
      b.thinkSec += c.streamingSec * thinkShare;
      b.replySec += c.streamingSec * (1 - thinkShare);
    }
    if (c.validForWeightedSpeed && typeof c.streamingSec === 'number' && c.streamingSec > 0) {
      b.weightedOutSum += c.outputTokens;
      b.weightedStreamSum += c.streamingSec;
    }
    const wsName = c.workspace || '全局对话';
    let ws = b.byWorkspace.get(wsName);
    if (!ws) {
      ws = { name: wsName, sessions: new Set(), tokens: 0, costUSD: 0, requests: 0 };
      b.byWorkspace.set(wsName, ws);
    }
    ws.sessions.add(c.conversationId);
    ws.tokens += c.totalTokens;
    ws.costUSD += c.costUSD;
    ws.requests += 1;
  };

  const addToolToEff = (b, ev) => {
    b.toolCalls += 1;
    b.toolSec += Number(ev.durationSec) || 0;
    let t = b.byTool.get(ev.name);
    if (!t) {
      t = { name: ev.name, count: 0, durationSec: 0 };
      b.byTool.set(ev.name, t);
    }
    t.count += 1;
    t.durationSec += Number(ev.durationSec) || 0;
    if (ev.command) {
      let cmd = b.byCommand.get(ev.command);
      if (!cmd) {
        cmd = { name: ev.command, count: 0 };
        b.byCommand.set(ev.command, cmd);
      }
      cmd.count += 1;
    }
    if (ev.skillName) {
      let sk = b.bySkill.get(ev.skillName);
      if (!sk) {
        sk = { name: ev.skillName, count: 0, lastUsedMs: 0 };
        b.bySkill.set(ev.skillName, sk);
      }
      sk.count += 1;
      if ((ev.atMs || 0) > sk.lastUsedMs) sk.lastUsedMs = ev.atMs || 0;
    }
  };

  const sessionAggMap = new Map();
  for (const c of allCalls) {
    addCallToEff(effBuckets.all, c);
    if (c.date === todayKey) addCallToEff(effBuckets.today, c);
    if (c.timestampMs >= day7Cutoff) addCallToEff(effBuckets.week, c);
    if (c.timestampMs >= day30Cutoff) addCallToEff(effBuckets.month, c);

    let sa = sessionAggMap.get(c.conversationId);
    if (!sa) {
      const meta = sessionMetaById.get(c.conversationId);
      sa = {
        conversationId: c.conversationId,
        title: meta?.title || c.sessionTitle || c.conversationId.slice(0, 8),
        workspace: meta?.workspace || c.workspace || '全局对话',
        source: meta?.source || c.source,
        modelLabel: c.modelLabel,
        tokens: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        costUSD: 0,
        savedUSD: 0,
        requests: 0,
        turnCount: meta?.turnCount || 0,
        toolCalls: meta?.toolCalls || 0,
        activeSec: meta?.toolDurationSec || 0,
        contextUsed: meta?.contextUsed || 0,
        contextMax: meta?.contextMax || 256000,
        compacted: Boolean(meta?.compacted),
        updatedAtMs: meta?.updatedAtMs || c.timestampMs || 0
      };
      sessionAggMap.set(c.conversationId, sa);
    }
    sa.tokens += c.totalTokens;
    sa.inputTokens += c.inputTokens;
    sa.cacheReadTokens += c.cacheReadTokens;
    sa.outputTokens += c.outputTokens;
    sa.costUSD += c.costUSD;
    sa.savedUSD += c.savedByCacheUSD;
    sa.requests += 1;
    sa.activeSec += (c.ttftSec || 0) + (c.streamingSec || 0);
    if (c.timestampMs >= sa.updatedAtMs) {
      sa.updatedAtMs = c.timestampMs;
      sa.modelLabel = c.modelLabel;
    }
  }

  for (const ev of allToolEvents) {
    addToolToEff(effBuckets.all, ev);
    if (ev.date === todayKey) addToolToEff(effBuckets.today, ev);
    if (ev.atMs >= day7Cutoff) addToolToEff(effBuckets.week, ev);
    if (ev.atMs >= day30Cutoff) addToolToEff(effBuckets.month, ev);
  }

  const finalizeEffBucket = (b) => {
    const totalSec = b.waitSec + b.thinkSec + b.replySec + b.toolSec;
    const avgTps = b.weightedStreamSum > 0 ? Number((b.weightedOutSum / b.weightedStreamSum).toFixed(1)) : null;
    const avgTtftSec = b.ttftSamples.length
      ? Number((b.ttftSamples.reduce((a, v) => a + v, 0) / b.ttftSamples.length).toFixed(2))
      : null;
    const p95TtftRaw = computePercentile(b.ttftSamples, 0.95);
    const p95TtftSec = p95TtftRaw !== null ? Number(p95TtftRaw.toFixed(2)) : null;
    return {
      tokens: b.tokens,
      costUSD: Number(b.costUSD.toFixed(4)),
      savedUSD: Number(b.savedUSD.toFixed(4)),
      requests: b.requests,
      toolCalls: b.toolCalls,
      avgTps,
      avgTtftSec,
      p95TtftSec,
      tokenBreakdown: {
        cacheRead: b.cacheReadTokens,
        input: b.inputTokens,
        thinking: b.thinkingTokens,
        reply: b.replyTokens,
        total: b.tokens
      },
      timings: {
        waitSec: Number(b.waitSec.toFixed(1)),
        thinkSec: Number(b.thinkSec.toFixed(1)),
        replySec: Number(b.replySec.toFixed(1)),
        toolSec: Number(b.toolSec.toFixed(1)),
        totalSec: Number(totalSec.toFixed(1))
      },
      topTools: Array.from(b.byTool.values())
        .map((t) => ({ name: t.name, count: t.count, durationSec: Number(t.durationSec.toFixed(1)) }))
        .sort((a, b2) => b2.count - a.count)
        .slice(0, 10),
      topCommands: Array.from(b.byCommand.values())
        .sort((a, b2) => b2.count - a.count)
        .slice(0, 10),
      topSkills: Array.from(b.bySkill.values())
        .sort((a, b2) => b2.count - a.count)
        .slice(0, 10),
      byWorkspace: Array.from(b.byWorkspace.values())
        .map((w) => ({
          name: w.name,
          sessions: w.sessions.size,
          tokens: w.tokens,
          costUSD: Number(w.costUSD.toFixed(4)),
          requests: w.requests
        }))
        .sort((a, b2) => b2.costUSD - a.costUSD)
        .slice(0, 10)
    };
  };

  const sessions = Array.from(sessionAggMap.values())
    .map((s) => {
      const promptTotal = s.inputTokens + s.cacheReadTokens;
      const contextPercent = s.contextMax > 0
        ? Number(Math.min(100, (s.contextUsed / s.contextMax) * 100).toFixed(1))
        : 0;
      return {
        ...s,
        costUSD: Number(s.costUSD.toFixed(4)),
        savedUSD: Number(s.savedUSD.toFixed(4)),
        activeSec: Number(s.activeSec.toFixed(1)),
        cacheHitRate: promptTotal > 0 ? Number(((s.cacheReadTokens / promptTotal) * 100).toFixed(1)) : 0,
        contextPercent
      };
    })
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, 200);

  const cacheRecords = [...allCalls]
    .filter((c) => c.cacheReadTokens > 0)
    .sort((a, b) => b.savedByCacheUSD - a.savedByCacheUSD || b.cacheReadTokens - a.cacheReadTokens)
    .slice(0, 120)
    .map((c) => {
      const promptTotal = c.inputTokens + c.cacheReadTokens;
      return {
        eventId: c.eventId,
        sessionTitle: c.sessionTitle,
        source: c.source,
        modelLabel: c.modelLabel,
        createdAt: c.createdAt,
        inputTokens: c.inputTokens,
        cacheReadTokens: c.cacheReadTokens,
        hitRate: promptTotal > 0 ? Number(((c.cacheReadTokens / promptTotal) * 100).toFixed(1)) : 0,
        savedByCacheUSD: Number(c.savedByCacheUSD.toFixed(4))
      };
    });

  // 月度趋势（今日 24H 分时脉冲 + 最近 30 天每日脉冲 + 周际汇总 + 高消耗节点）
  const hourlyPulse = hourlyBuckets.map((hb) => ({
    hour: hb.hour,
    label: hb.label,
    date: hb.date,
    tokens: hb.tokens,
    inputTokens: hb.inputTokens,
    cacheReadTokens: hb.cacheReadTokens,
    outputTokens: hb.outputTokens,
    costUSD: Number(hb.costUSD.toFixed(4)),
    savedUSD: Number(hb.savedUSD.toFixed(4)),
    requests: hb.requests,
    models: formatModelStats(hb.modelStats)
  }));

  const last30Days = [];
  const todayUtc = Date.parse(`${todayKey}T00:00:00Z`);
  for (let i = 29; i >= 0; i--) {
    const key = new Date(todayUtc - i * 86400000).toISOString().slice(0, 10);
    const d = dailyMap.get(key);
    last30Days.push({
      date: key,
      tokens: d?.tokens || 0,
      inputTokens: d?.inputTokens || 0,
      cacheReadTokens: d?.cacheReadTokens || 0,
      outputTokens: d?.outputTokens || 0,
      costUSD: d ? Number(d.costUSD.toFixed(4)) : 0,
      savedUSD: d ? Number(d.savedUSD.toFixed(4)) : 0,
      requests: d?.requests || 0,
      models: d ? formatModelStats(d._modelStats) : []
    });
  }

  const weeklyMap = new Map();
  for (const d of last30Days) {
    const wk = getIsoWeekKey(d.date);
    let w = weeklyMap.get(wk);
    if (!w) {
      w = { week: wk, tokens: 0, costUSD: 0, requests: 0, activeDays: 0 };
      weeklyMap.set(wk, w);
    }
    w.tokens += d.tokens;
    w.costUSD += d.costUSD;
    w.requests += d.requests;
    if (d.tokens > 0) w.activeDays += 1;
  }

  const topDays = [...dailyMap.values()]
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 5)
    .map((d) => ({
      date: d.date,
      tokens: d.tokens,
      costUSD: Number(d.costUSD.toFixed(4)),
      requests: d.requests
    }));

  const heatmap = {};
  for (const [k, v] of dailyMap.entries()) {
    const { _modelStats, ...rest } = v;
    heatmap[k] = {
      ...rest,
      costUSD: Number(v.costUSD.toFixed(4)),
      savedUSD: Number(v.savedUSD.toFixed(4))
    };
  }

  if (cacheMutated && store) {
    persistLedgerIfDirty(store);
  }

  return {
    generatedAtMs: Date.now(),
    filters: { source: sourceFilter, account: accountFilter },
    accounts: Array.from(discoveredAccounts),
    firstUseDate,
    summaryCards: {
      totalTokens: periods.all.tokens,
      peakDayTokens: peakDay.tokens,
      peakDayDate: peakDay.date,
      longestTaskSec: longestTaskSecGlobal,
      longestStreakDays: streaks.longestStreakDays,
      currentStreakDays: streaks.currentStreakDays
    },
    periods: {
      all: finalizePeriod(periods.all),
      today: finalizePeriod(periods.today),
      month: finalizePeriod(periods.month),
      year: finalizePeriod(periods.year)
    },
    heatmap,
    byModel,
    speedByModel,
    recentRequests,
    cacheRecords,
    sessions,
    efficiency: {
      today: finalizeEffBucket(effBuckets.today),
      week: finalizeEffBucket(effBuckets.week),
      month: finalizeEffBucket(effBuckets.month),
      all: finalizeEffBucket(effBuckets.all)
    },
    monthlyTrend: {
      hourlyPulse,
      dailyPulse: last30Days,
      weeklyBuckets: Array.from(weeklyMap.values()).map((w) => ({
        ...w,
        costUSD: Number(w.costUSD.toFixed(4))
      })),
      topDays
    }
  };
}

export function persistLedgerIfDirty(store) {
  if (!store) return;
  try {
    store.saveLedgerCache({
      version: LEDGER_CACHE_VERSION,
      savedAtMs: Date.now(),
      files: Object.fromEntries(fileParseCache.entries())
    });
  } catch { /* ignore */ }
}
