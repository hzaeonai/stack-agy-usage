import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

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

/**
 * 严格只读且兼顾 WAL 一致性读取 conversations/<cid>.db，不写入也不新建伴生文件。
 */
export function readConversationDbMetaSafe(dbPath) {
  const emptyResult = {
    stepMetaMap: new Map(),
    latestContext: null,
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
  let db = null;
  try {
    db = new DatabaseSync(targetUri, { readOnly: true });
    const rows = db.prepare('SELECT data FROM gen_metadata').all();
    for (const row of rows) {
      const items = extractStepMetaFromGenMetadataBlob(row?.data);
      for (const item of items) {
        if (!item || !Number.isInteger(item.stepIndex)) continue;
        stepMetaMap.set(item.stepIndex, item);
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
  } catch {
    return emptyResult;
  } finally {
    try { db?.close?.(); } catch { /* ignore */ }
  }

  const out = { stepMetaMap, latestContext, readMode };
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
