export const MIN_DECODE_SPEED_TOKENS = 50;
export const MIN_DECODE_SPEED_STREAM_SEC = 0.35;
export const MAX_SANE_DECODE_TOK_PER_SEC = 800;

/**
 * 计算单次 LLM 生成的真实纯解码速度（tok/s）：
 * - 分母仅使用流式输出时长（扣除首字等待 TTFT），保证跨模型横向对比公平；
 * - 过滤 <50 output token 或 <0.35s 的短工具调用步，以及 >800 tok/s 的服务端缓冲突刺。
 */
export function computeDecodeSpeed({ outputTokens = 0, ttftSec = null, streamingSec = null } = {}) {
  const out = Number(outputTokens) || 0;
  const wait = typeof ttftSec === 'number' && Number.isFinite(ttftSec) && ttftSec >= 0 ? ttftSec : 0;
  const stream = typeof streamingSec === 'number' && Number.isFinite(streamingSec) && streamingSec >= 0 ? streamingSec : null;
  const totalSec = wait + (stream || 0);
  const e2eSpeed = totalSec > 0 && out > 0 ? Number((out / totalSec).toFixed(1)) : null;

  if (out <= 0 || stream === null || stream <= 0) {
    return { speed: null, e2eSpeed, validForWeighted: false, skipReason: 'no_stream' };
  }
  if (out < MIN_DECODE_SPEED_TOKENS || stream < MIN_DECODE_SPEED_STREAM_SEC) {
    return { speed: null, e2eSpeed, validForWeighted: false, skipReason: 'short_step' };
  }
  const rawDecode = out / stream;
  if (!Number.isFinite(rawDecode) || rawDecode <= 0) {
    return { speed: null, e2eSpeed, validForWeighted: false, skipReason: 'no_stream' };
  }
  if (rawDecode > MAX_SANE_DECODE_TOK_PER_SEC) {
    return { speed: null, e2eSpeed, validForWeighted: false, skipReason: 'buffered_burst' };
  }
  return {
    speed: Number(rawDecode.toFixed(1)),
    e2eSpeed,
    validForWeighted: true,
    skipReason: ''
  };
}

export function computePercentile(values, ratio = 0.5) {
  if (!Array.isArray(values) || !values.length) return null;
  const clean = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!clean.length) return null;
  if (ratio === 0.5) {
    const mid = Math.floor(clean.length / 2);
    return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
  }
  const idx = Math.min(clean.length - 1, Math.max(0, Math.floor(clean.length * ratio)));
  return clean[idx];
}

export function extractPrimaryCommand(cmdLine) {
  const s = String(cmdLine || '').trim();
  if (!s) return '';
  const firstSegment = s.split(/[|;&\n]/)[0].trim();
  if (!firstSegment) return '';
  const tokens = firstSegment.split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tok)) continue;
    if (tok === 'sudo' || tok === 'env' || tok === 'time' || tok === 'nohup') continue;
    const base = tok.replace(/^["']|["']$/g, '').split('/').pop() || '';
    if (base && base.length <= 48) return base;
  }
  return '';
}

export function extractSkillName(targetPath) {
  const p = String(targetPath || '').replace(/\\/g, '/').trim();
  if (!p) return '';
  const m = /\/([^/]+)\/SKILL\.md$/i.exec(p);
  return m ? m[1].trim() : '';
}

export function extractWorkspaceLabel(workspaceUris) {
  const raw = String(workspaceUris || '').trim();
  if (!raw) return '';
  let candidate = '';
  try {
    if (raw.startsWith('[')) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length) candidate = String(arr[0] || '');
    } else {
      candidate = raw.split(/[\n,;]+/)[0] || '';
    }
  } catch {
    candidate = raw.split(/[\n,;]+/)[0] || '';
  }
  candidate = candidate.trim().replace(/^file:\/\//i, '');
  try {
    candidate = decodeURIComponent(candidate);
  } catch { /* ignore */ }
  candidate = candidate.replace(/\/+$/, '');
  if (!candidate) return '';
  const parts = candidate.split('/').filter(Boolean);
  return parts.length ? parts[parts.length - 1] : candidate;
}

export function estimatePostCompactContext({
  firstGenCtx = 0,
  learnedBaseTokens = 0,
  maxContext = 200_000,
  prevUsedContext = 0,
  summaryTokens = 0,
  extraTokens = 0
} = {}) {
  const baseCap = Math.max(16_000, Math.round((maxContext || 200_000) * 0.25));
  const baseSystemTokens = learnedBaseTokens > 0
    ? Math.min(learnedBaseTokens, baseCap)
    : firstGenCtx > 0
      ? Math.min(firstGenCtx, baseCap)
      : 16_000;
  const est = Math.max(summaryTokens + extraTokens, baseSystemTokens + summaryTokens + extraTokens);
  if (prevUsedContext > 0) {
    return Math.min(prevUsedContext, est);
  }
  return est;
}
