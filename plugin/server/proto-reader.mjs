import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { estimatePostCompactContext, extractPrimaryCommand, extractSkillName } from './metrics-utils.mjs';

function readPbVarint(buf, offset, end = buf.length) {
  let value = 0;
  let multiplier = 1;
  let pos = offset;
  while (pos < end && pos - offset < 10) {
    const byte = buf[pos++];
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) {
      return { value, next: pos };
    }
    multiplier *= 128;
  }
  return null;
}

function walkPbFields(buf, start, end, onField) {
  let pos = start;
  while (pos < end) {
    const tagInfo = readPbVarint(buf, pos, end);
    if (!tagInfo) break;
    pos = tagInfo.next;
    const fieldNum = Math.floor(tagInfo.value / 8);
    const wireType = tagInfo.value % 8;
    if (fieldNum <= 0) break;

    if (wireType === 0) {
      const valInfo = readPbVarint(buf, pos, end);
      if (!valInfo) break;
      pos = valInfo.next;
      onField(fieldNum, wireType, valInfo.value, 0, 0);
    } else if (wireType === 1) {
      if (pos + 8 > end) break;
      pos += 8;
      onField(fieldNum, wireType, 0, pos - 8, pos);
    } else if (wireType === 2) {
      const lenInfo = readPbVarint(buf, pos, end);
      if (!lenInfo || lenInfo.value < 0) break;
      const valStart = lenInfo.next;
      const valEnd = valStart + lenInfo.value;
      if (valEnd > end) break;
      pos = valEnd;
      onField(fieldNum, wireType, 0, valStart, valEnd);
    } else if (wireType === 5) {
      if (pos + 4 > end) break;
      pos += 4;
      onField(fieldNum, wireType, 0, pos - 4, pos);
    } else {
      break;
    }
  }
}

function parsePbDurationSec(buf, start, end) {
  let seconds = 0;
  let nanos = 0;
  let hasField = false;
  walkPbFields(buf, start, end, (fn, wt, val) => {
    if (wt !== 0) return;
    if (fn === 1) {
      seconds = val;
      hasField = true;
    } else if (fn === 2) {
      nanos = val;
      hasField = true;
    }
  });
  if (!hasField) return null;
  const secVal = seconds + nanos / 1e9;
  return Number.isFinite(secVal) && secVal >= 0 ? Number(secVal.toFixed(4)) : null;
}

function readContextBreakdownGroups(buf, start, end) {
  const groups = [];
  walkPbFields(buf, start, end, (bfn, bwt, _bval, bvs, bve) => {
    if (bfn !== 1 || bwt !== 2 || groups.length >= 20) return;
    const group = { label: '', tokens: 0, children: [] };
    walkPbFields(buf, bvs, bve, (gfn, gwt, gval, gvs, gve) => {
      if (gfn === 1 && gwt === 2) {
        group.label = buf.toString('utf8', gvs, gve).trim();
      } else if ((gfn === 4 || gfn === 3) && gwt === 0) {
        group.tokens = Number(gval) || 0;
      } else if (gfn === 5 && gwt === 2 && group.children.length < 3000) {
        const child = { label: '', tokens: 0 };
        walkPbFields(buf, gvs, gve, (hfn, hwt, hval, hvs, hve) => {
          if (hfn === 1 && hwt === 2) child.label = buf.toString('utf8', hvs, hve).trim();
          else if ((hfn === 3 || hfn === 4) && hwt === 0) child.tokens = Number(hval) || 0;
        });
        if (child.label || child.tokens > 0) group.children.push(child);
      }
    });
    if (group.label || group.tokens > 0) groups.push(group);
  });
  if (!groups.length) return null;
  const total = groups.reduce((sum, g) => sum + Math.max(0, g.tokens || 0), 0);
  return { groups, total };
}

/**
 * 解析 Antigravity conversations/*.db 中 gen_metadata.data 的 Protobuf 负载。
 */
export function extractStepMetaFromGenMetadataBlob(rawData) {
  if (!rawData || !rawData.length) return [];
  const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData);
  const steps = [];
  let rawModel = '';
  let label = '';
  let modelEnum = '';
  let requestedModel = '';
  let responseId = '';
  let ttftSec = null;
  let streamingSec = null;
  let parentCascadeId = '';
  let rootCascadeId = '';
  let usageInputTokens = null;
  let usageOutputTokens = null;
  let usageCacheReadTokens = null;
  let usageThinkingTokens = null;
  let usageResponseTokens = null;
  let contextUsedTokens = null;
  let contextMaxTokens = null;
  let contextBreakdown = null;

  walkPbFields(buf, 0, buf.length, (fn, wt, val, vs, ve) => {
    if (fn === 2) {
      if (wt === 0 && Number.isInteger(val) && val >= 0) {
        steps.push(val);
      } else if (wt === 2) {
        let p = vs;
        while (p < ve) {
          const item = readPbVarint(buf, p, ve);
          if (!item) break;
          if (Number.isInteger(item.value) && item.value >= 0) {
            steps.push(item.value);
          }
          p = item.next;
        }
      }
    } else if (fn === 1 && wt === 2) {
      walkPbFields(buf, vs, ve, (cfn, cwt, _cval, cvs, cve) => {
        if (cwt !== 2) return;
        if (cfn === 4) {
          walkPbFields(buf, cvs, cve, (ufn, uwt, uval, uvs, uve) => {
            if (uwt === 0) {
              if (ufn === 2) usageInputTokens = Number(uval);
              else if (ufn === 3) usageOutputTokens = Number(uval);
              else if (ufn === 5) usageCacheReadTokens = Number(uval);
              else if (ufn === 9) usageThinkingTokens = Number(uval);
              else if (ufn === 10) usageResponseTokens = Number(uval);
            } else if (ufn === 7 && uwt === 2) {
              const str = buf.toString('utf8', uvs, uve).trim();
              if (str) responseId = str;
            }
          });
        } else if (cfn === 9) {
          walkPbFields(buf, cvs, cve, (sfn, swt, _sval, svs, sve) => {
            if (sfn !== 10 || swt !== 2) return;
            walkPbFields(buf, svs, sve, (mfn, mwt, mval, mvs, mve) => {
              if (mfn === 1 && mwt === 0) contextUsedTokens = Number(mval);
              else if ((mfn === 4 || mfn === 2) && mwt === 0) contextMaxTokens = Number(mval);
              else if (mfn === 3 && mwt === 2) contextBreakdown = readContextBreakdownGroups(buf, mvs, mve);
            });
          });
        } else if (cfn === 11) {
          const d = parsePbDurationSec(buf, cvs, cve);
          if (d !== null) ttftSec = d;
        } else if (cfn === 12) {
          const d = parsePbDurationSec(buf, cvs, cve);
          if (d !== null) streamingSec = d;
        } else if (cfn === 19) {
          const str = buf.toString('utf8', cvs, cve).trim();
          if (str) rawModel = str;
        } else if (cfn === 20) {
          let k = '';
          let v = '';
          walkPbFields(buf, cvs, cve, (kfn, kwt, _kval, kvs, kve) => {
            if (kwt !== 2) return;
            if (kfn === 1) k = buf.toString('utf8', kvs, kve).trim();
            else if (kfn === 2) v = buf.toString('utf8', kvs, kve).trim();
          });
          if (k === 'model_enum' && v) modelEnum = v;
          else if ((k === 'requested_model' || k === 'requested_model_id') && v) requestedModel = v;
          else if (k === 'parent_cascade_id' && v) parentCascadeId = v;
          else if (k === 'root_cascade_id' && v) rootCascadeId = v;
        } else if (cfn === 21) {
          const str = buf.toString('utf8', cvs, cve).trim();
          if (str) label = str;
        }
      });
    }
  });

  const resolvedModel = label || rawModel || modelEnum;
  const resolvedExactId = modelEnum || rawModel || '';
  const resolvedRequestedModel = requestedModel || (modelEnum && rawModel && modelEnum !== rawModel ? modelEnum : '');
  if (!steps.length) return [];
  if (
    !resolvedModel && !resolvedExactId && !resolvedRequestedModel &&
    !responseId && ttftSec === null && streamingSec === null &&
    !parentCascadeId && !rootCascadeId && !contextBreakdown &&
    usageInputTokens === null && contextUsedTokens === null
  ) {
    return [];
  }

  const hasUsage = usageInputTokens !== null || usageOutputTokens !== null || usageCacheReadTokens !== null
    || usageThinkingTokens !== null || usageResponseTokens !== null;
  const usage = hasUsage
    ? {
        inputTokens: usageInputTokens === null ? null : Math.max(0, usageInputTokens),
        outputTokens: usageOutputTokens === null ? null : Math.max(0, usageOutputTokens),
        cacheReadTokens: usageCacheReadTokens === null ? null : Math.max(0, usageCacheReadTokens),
        thinkingTokens: Math.max(0, Number(usageThinkingTokens) || 0),
        responseTokens: Math.max(0, Number(usageResponseTokens) || 0)
      }
    : null;

  const hasContext = contextUsedTokens !== null || contextMaxTokens !== null || Boolean(contextBreakdown);
  const context = hasContext
    ? {
        usedTokens: contextUsedTokens !== null ? Math.max(0, Number(contextUsedTokens) || 0) : null,
        maxTokens: contextMaxTokens !== null ? Math.max(0, Number(contextMaxTokens) || 0) : null,
        groups: contextBreakdown?.groups || null,
        groupTokens: contextBreakdown?.total || 0
      }
    : null;

  const topStepIndex = steps.reduce((max, idx) => (idx > max ? idx : max), steps[0]);
  return steps.map((stepIndex) => ({
    stepIndex,
    model: resolvedModel,
    rawModel,
    modelLabel: label,
    modelExactId: resolvedExactId,
    ...(resolvedRequestedModel ? { requestedModel: resolvedRequestedModel } : {}),
    responseId,
    ttftSec,
    streamingSec,
    parentCascadeId,
    rootCascadeId,
    ...(usage ? { usage } : {}),
    ...(context ? {
      context: {
        ...context,
        groups: (stepIndex === topStepIndex && contextBreakdown?.groups) ? contextBreakdown.groups : null
      }
    } : {})
  }));
}

function getDbFileCacheSig(dbPath) {
  try {
    const stDb = fs.statSync(dbPath);
    if (!stDb.isFile()) return null;
    const walPath = `${dbPath}-wal`;
    const shmPath = `${dbPath}-shm`;
    let walSize = 0;
    let walMtimeMs = 0;
    let hasWal = false;
    let hasShm = false;
    if (fs.existsSync(walPath)) {
      const stWal = fs.statSync(walPath);
      hasWal = stWal.isFile();
      walSize = stWal.size || 0;
      walMtimeMs = stWal.mtimeMs || 0;
    }
    if (fs.existsSync(shmPath)) {
      hasShm = fs.statSync(shmPath).isFile();
    }
    return {
      sig: `${stDb.size}:${stDb.mtimeMs}:${hasWal ? 1 : 0}:${walSize}:${walMtimeMs}:${hasShm ? 1 : 0}`,
      dbSize: stDb.size || 0,
      hasWal,
      walSize,
      hasShm
    };
  } catch {
    return null;
  }
}

const dbMetaCache = new Map();
const DB_META_CACHE_MAX = 32;

export function clearProtoCaches() {
  dbMetaCache.clear();
  summariesDbCache.clear();
}

function readPbTimestampMs(buf, start, end) {
  let seconds = 0;
  let nanos = 0;
  let hasField = false;
  walkPbFields(buf, start, end, (fn, wt, val) => {
    if (wt !== 0) return;
    if (fn === 1) {
      seconds = Number(val) || 0;
      hasField = true;
    } else if (fn === 2) {
      nanos = Number(val) || 0;
      hasField = true;
    }
  });
  if (!hasField || seconds <= 0) return 0;
  return seconds * 1000 + Math.floor(nanos / 1e6);
}

function parseStepMetadataInfo(metadataBuf) {
  if (!metadataBuf || !metadataBuf.length) {
    return { startMs: 0, endMs: 0, durationSec: 0, toolCall: null, summaryTokens: 0 };
  }
  const buf = Buffer.isBuffer(metadataBuf) ? metadataBuf : Buffer.from(metadataBuf);
  let ts1 = 0;
  let ts7 = 0;
  let ts8 = 0;
  let toolCall = null;
  let summaryTokens = 0;

  walkPbFields(buf, 0, buf.length, (fn, wt, _val, vs, ve) => {
    if (wt !== 2) return;
    if (fn === 1) ts1 = readPbTimestampMs(buf, vs, ve) || ts1;
    else if (fn === 7) ts7 = readPbTimestampMs(buf, vs, ve) || ts7;
    else if (fn === 8) ts8 = readPbTimestampMs(buf, vs, ve) || ts8;
    else if (fn === 9) {
      let replyTok = 0;
      let totalOut = 0;
      let thinkTok = 0;
      walkPbFields(buf, vs, ve, (ufn, uwt, uval) => {
        if (uwt !== 0) return;
        if (ufn === 3) totalOut = Number(uval) || 0;
        else if (ufn === 9) thinkTok = Number(uval) || 0;
        else if (ufn === 10) replyTok = Number(uval) || 0;
      });
      const tok = replyTok || Math.max(0, totalOut - thinkTok);
      if (tok > 0) summaryTokens = tok;
    }
    if (!toolCall && ve - vs >= 6) {
      let name = '';
      let argsStr = '';
      walkPbFields(buf, vs, ve, (ifn, iwt, _ival, ivs, ive) => {
        if (iwt !== 2) return;
        if (ifn === 2) name = buf.toString('utf8', ivs, ive).trim();
        else if (ifn === 3) argsStr = buf.toString('utf8', ivs, ive);
      });
      if (name && name.length <= 80 && /^[a-zA-Z0-9_.:-]+$/.test(name) && argsStr.startsWith('{')) {
        let command = '';
        let skillName = '';
        let displayName = name;
        try {
          const parsed = JSON.parse(argsStr);
          if (name === 'call_mcp_tool') {
            const mcpTool = String(parsed.ToolName || parsed.toolName || '').trim();
            if (mcpTool) displayName = mcpTool;
          }
          if (name === 'run_command' || name.includes('command') || name.includes('bash')) {
            command = extractPrimaryCommand(parsed.CommandLine || parsed.command || parsed.cmd || '');
          }
          const pathArg = parsed.Path || parsed.AbsolutePath || parsed.TargetFile || parsed.FilePath || parsed.DirectoryPath || '';
          if (typeof pathArg === 'string' && /SKILL\.md$/i.test(pathArg)) {
            skillName = extractSkillName(pathArg);
          }
        } catch { /* ignore */ }
        toolCall = { name: displayName, rawName: name, command, skillName };
      }
    }
  });

  const startMs = ts1 || ts7 || ts8 || 0;
  const endMs = Math.max(ts8, ts7, ts1);
  const rawDur = startMs > 0 && endMs > startMs ? (endMs - startMs) / 1000 : 0;
  const durationSec = rawDur > 0 && rawDur <= 600 ? Number(rawDur.toFixed(3)) : 0;
  return { startMs, endMs, durationSec, toolCall, summaryTokens };
}

function parseCompactPayloadExtraTokens(payloadBuf) {
  if (!payloadBuf || !payloadBuf.length) return { summaryBytes: 0, extraTokens: 0 };
  const buf = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf);
  let summaryBytes = 0;
  let extraBytes = 0;
  walkPbFields(buf, 0, buf.length, (fn, wt, _val, vs, ve) => {
    if (fn !== 30 || wt !== 2) return;
    walkPbFields(buf, vs, ve, (mfn, mwt, _mval, mvs, mve) => {
      if (mwt !== 2) return;
      if (mfn === 5) summaryBytes = Math.max(summaryBytes, mve - mvs);
      else if (mfn === 14 || mfn === 30) extraBytes += Math.max(0, mve - mvs);
    });
  });
  const extraTokens = extraBytes > 0 ? Math.min(8_000, Math.round(extraBytes / 3.5)) : 0;
  return { summaryBytes, extraTokens };
}

/**
 * 严格只读且兼顾 WAL 一致性读取 conversations/<cid>.db，不写入也不新建伴生文件。
 */
export function readConversationDbMetaSafe(dbPath) {
  const emptyResult = {
    stepMetaMap: new Map(),
    latestContext: null,
    toolEvents: [],
    compactInfo: {
      completedCompactCount: 0,
      hasPendingCompact: false,
      compacted: false,
      latestCompactStepIndex: -1,
      postCompactUsedTokens: null
    },
    readMode: 'skipped'
  };
  if (!dbPath || !fs.existsSync(dbPath)) return emptyResult;
  const sigInfo = getDbFileCacheSig(dbPath);
  if (!sigInfo || !sigInfo.dbSize) return emptyResult;

  const cached = dbMetaCache.get(dbPath);
  if (cached && cached.sig === sigInfo.sig) {
    dbMetaCache.delete(dbPath);
    dbMetaCache.set(dbPath, cached);
    return cached.value;
  }

  let targetUri = null;
  let readMode = 'immutable';
  const baseUrl = pathToFileURL(path.resolve(dbPath)).href;
  if (!sigInfo.hasWal || sigInfo.walSize === 0) {
    targetUri = `${baseUrl}?immutable=1`;
    readMode = 'immutable';
  } else if (sigInfo.hasShm) {
    targetUri = `${baseUrl}?mode=ro`;
    readMode = 'mode_ro_wal';
  } else {
    return emptyResult;
  }

  const stepMetaMap = new Map();
  let latestContext = null;
  let firstGenCtx = 0;
  let firstGenStepIdx = Number.POSITIVE_INFINITY;
  let latestGenStepIdx = -1;
  const toolEvents = [];
  let completedCompactCount = 0;
  let hasPendingCompact = false;
  let latestCompact = null;
  const completedCompactIndices = [];
  let db = null;
  try {
    db = new DatabaseSync(targetUri, { readOnly: true });
    const rows = db.prepare('SELECT data FROM gen_metadata').all();
    for (const row of rows) {
      const items = extractStepMetaFromGenMetadataBlob(row?.data);
      for (const item of items) {
        if (!item || !Number.isInteger(item.stepIndex)) continue;
        stepMetaMap.set(item.stepIndex, item);
        if (item.stepIndex > latestGenStepIdx) latestGenStepIdx = item.stepIndex;
        const ctxTokens = item.context?.usedTokens ?? (item.usage ? (item.usage.inputTokens || 0) + (item.usage.cacheReadTokens || 0) : 0);
        if (ctxTokens > 0 && item.stepIndex < firstGenStepIdx) {
          firstGenStepIdx = item.stepIndex;
          firstGenCtx = ctxTokens;
        }
        if (item.context && (latestContext === null || item.stepIndex > latestContext.stepIndex)) {
          latestContext = {
            stepIndex: item.stepIndex,
            usedTokens: item.context.usedTokens ?? null,
            maxTokens: item.context.maxTokens ?? null,
            groupTokens: item.context.groupTokens || 0,
            groups: item.context.groups || null,
            usage: item.usage || null
          };
        }
      }
    }

    try {
      const stepRows = db.prepare(
        'SELECT idx, step_type, status, metadata, CASE WHEN step_type = 23 AND status = 3 THEN step_payload ELSE NULL END AS compact_payload FROM steps'
      ).all();
      for (const s of stepRows) {
        const sIdx = Number(s?.idx);
        const sType = Number(s?.step_type);
        const sStatus = Number(s?.status);
        const metaInfo = parseStepMetadataInfo(s?.metadata);

        if (sType === 23) {
          if (sStatus === 3) {
            completedCompactCount += 1;
            completedCompactIndices.push({ idx: sIdx, summaryTokens: metaInfo.summaryTokens, payload: s?.compact_payload || null });
            if (!latestCompact || sIdx > latestCompact.idx) {
              const payloadInfo = parseCompactPayloadExtraTokens(s?.compact_payload);
              const summaryTokens = metaInfo.summaryTokens || (payloadInfo.summaryBytes > 0 ? Math.round(payloadInfo.summaryBytes / 3.2) : 0);
              latestCompact = {
                idx: sIdx,
                summaryTokens,
                extraTokens: payloadInfo.extraTokens
              };
            }
          } else if (sStatus !== 6 && sStatus !== 7) {
            hasPendingCompact = true;
          }
        }

        if (metaInfo.toolCall && metaInfo.toolCall.name) {
          toolEvents.push({
            stepIndex: Number.isInteger(sIdx) ? sIdx : -1,
            name: metaInfo.toolCall.name,
            command: metaInfo.toolCall.command,
            skillName: metaInfo.toolCall.skillName,
            durationSec: metaInfo.durationSec,
            atMs: metaInfo.startMs || metaInfo.endMs || 0
          });
        }
      }
    } catch {
      // 旧版或精简测试库可能无 steps 表，平滑降级
    }
  } catch {
    return emptyResult;
  } finally {
    try { db?.close?.(); } catch { /* ignore */ }
  }

  let compacted = false;
  let postCompactUsedTokens = null;
  if (latestCompact && latestCompact.idx > latestGenStepIdx) {
    let learnedBaseTokens = 0;
    for (const prev of completedCompactIndices) {
      if (prev.idx >= latestCompact.idx) continue;
      let nextStep = null;
      for (const [k, v] of stepMetaMap.entries()) {
        if (k > prev.idx && (!nextStep || k < nextStep.stepIndex)) {
          nextStep = v;
        }
      }
      if (nextStep) {
        const nextCtx = nextStep.context?.usedTokens ?? ((nextStep.usage?.inputTokens || 0) + (nextStep.usage?.cacheReadTokens || 0));
        if (nextCtx > 0 && prev.summaryTokens > 0 && nextCtx > prev.summaryTokens) {
          learnedBaseTokens = Math.max(0, nextCtx - prev.summaryTokens);
        }
      }
    }
    compacted = true;
    postCompactUsedTokens = estimatePostCompactContext({
      firstGenCtx,
      learnedBaseTokens,
      maxContext: latestContext?.maxTokens || 200_000,
      prevUsedContext: latestContext?.usedTokens || 0,
      summaryTokens: latestCompact.summaryTokens,
      extraTokens: latestCompact.extraTokens
    });
  }

  const out = {
    stepMetaMap,
    latestContext,
    toolEvents,
    compactInfo: {
      completedCompactCount,
      hasPendingCompact,
      compacted,
      latestCompactStepIndex: latestCompact ? latestCompact.idx : -1,
      postCompactUsedTokens
    },
    readMode
  };
  if (dbMetaCache.has(dbPath)) {
    dbMetaCache.delete(dbPath);
  } else if (dbMetaCache.size >= DB_META_CACHE_MAX) {
    const firstKey = dbMetaCache.keys().next().value;
    if (firstKey) dbMetaCache.delete(firstKey);
  }
  dbMetaCache.set(dbPath, { sig: sigInfo.sig, value: out });
  return out;
}

const summariesDbCache = new Map();

export function loadConversationSummariesSafe(rootDirs = []) {
  const result = new Map();
  for (const dir of rootDirs) {
    if (!dir) continue;
    const dbPath = path.join(dir, 'conversation_summaries.db');
    try {
      if (!fs.existsSync(dbPath)) continue;
      const sigInfo = getDbFileCacheSig(dbPath);
      if (!sigInfo || !sigInfo.dbSize) continue;
      const cached = summariesDbCache.get(dbPath);
      let rowsMap = null;
      if (cached && cached.sig === sigInfo.sig) {
        rowsMap = cached.map;
      } else {
        rowsMap = new Map();
        const baseUrl = pathToFileURL(path.resolve(dbPath)).href;
        const targetUri = (!sigInfo.hasWal || sigInfo.walSize === 0)
          ? `${baseUrl}?immutable=1`
          : (sigInfo.hasShm ? `${baseUrl}?mode=ro` : null);
        if (!targetUri) continue;
        let db = null;
        try {
          db = new DatabaseSync(targetUri, { readOnly: true });
          const rows = db.prepare(
            'SELECT conversation_id, title, preview, workspace_uris, step_count, status, killed FROM conversation_summaries'
          ).all();
          for (const r of rows) {
            const cid = String(r?.conversation_id || '').trim().toLowerCase();
            if (!cid) continue;
            rowsMap.set(cid, {
              title: typeof r?.title === 'string' ? r.title.trim() : '',
              preview: typeof r?.preview === 'string' ? r.preview.trim() : '',
              workspaceUris: String(r?.workspace_uris || ''),
              stepCount: Number(r?.step_count || 0),
              status: String(r?.status || ''),
              archived: Boolean(r?.killed)
            });
          }
          summariesDbCache.set(dbPath, { sig: sigInfo.sig, map: rowsMap });
        } finally {
          try { db?.close?.(); } catch { /* ignore */ }
        }
      }
      for (const [k, v] of rowsMap.entries()) {
        if (!result.has(k)) result.set(k, v);
      }
    } catch {
      // ignore
    }
  }
  return result;
}
