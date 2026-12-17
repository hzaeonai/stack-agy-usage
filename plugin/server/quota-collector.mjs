import { callLanguageServer } from './ls-client.mjs';
import { getModelDisplayLabel, getSharedPoolKey, normalizeModelKey, PLAN_CATALOG } from './pricing.mjs';

const QUOTA_CACHE_TTL_MS = 15_000;
const RATE_LIMIT_BACKOFF_MS = 60_000;

let cachedQuotaResult = null;
let cachedAtMs = 0;
let backoffUntilMs = 0;

export function resetQuotaCache() {
  cachedQuotaResult = null;
  cachedAtMs = 0;
  backoffUntilMs = 0;
}

export function parseUserPlan(userStatusRes) {
  const us = userStatusRes?.userStatus || userStatusRes;
  if (!us || typeof us !== 'object') {
    return {
      status: 'unidentified',
      tierKey: 'unknown',
      tierName: '未识别',
      email: null,
      officialPriceUSD: null,
      priceNote: '未获取到套餐信息'
    };
  }
  const userTier = us.userTier || {};
  const planStatus = us.planStatus || {};
  const planInfo = planStatus.planInfo || {};
  const email = typeof us.email === 'string' && us.email.trim() ? us.email.trim() : null;
  const rawTierName = String(userTier.name || planInfo.planName || '').trim();
  const rawTeamsTier = String(planInfo.teamsTier || '').trim();

  const hasEvidence = Boolean(
    rawTierName ||
    userTier.id ||
    rawTeamsTier ||
    planStatus.availablePromptCredits !== undefined ||
    planInfo.monthlyPromptCredits !== undefined
  );
  if (!hasEvidence) {
    return {
      status: 'unidentified',
      tierKey: 'unknown',
      tierName: '未识别',
      email,
      officialPriceUSD: null,
      priceNote: '暂未识别到套餐信息'
    };
  }

  let tierKey = 'unknown';
  let multiplier = Number(
    userTier.multiplier ?? planInfo.multiplier ?? planStatus.quotaMultiplier ?? userTier.tierMultiplier
  );
  if (!Number.isFinite(multiplier) || multiplier <= 0) multiplier = null;

  const combined = `${rawTierName} ${userTier.id || ''} ${userTier.description || ''} ${planInfo.planName || ''} ${rawTeamsTier}`;
  if (/ultra/i.test(combined)) {
    const mMatch = combined.match(/(?:ultra)?[_\-\s]*(20|5)\s*[x×]?/i);
    const detected = mMatch ? Number(mMatch[1]) : multiplier;
    if (detected === 5) tierKey = 'ultra_5x';
    else if (detected === 20) tierKey = 'ultra_20x';
    else {
      const mp = Number(planInfo.monthlyPromptCredits);
      const mf = Number(planInfo.monthlyFlowCredits);
      if ((Number.isFinite(mp) && mp >= 500000) || (Number.isFinite(mf) && mf >= 2000000)) tierKey = 'ultra_20x';
      else if ((Number.isFinite(mp) && mp >= 200000) || (Number.isFinite(mf) && mf >= 500000)) tierKey = 'ultra_5x';
      else tierKey = 'ultra';
    }
  } else if (/pro/i.test(combined)) {
    tierKey = 'pro';
  } else if (/plus/i.test(combined)) {
    tierKey = 'plus';
  } else if (/free/i.test(combined)) {
    tierKey = 'free';
  }

  const catalog = PLAN_CATALOG[tierKey];
  return {
    status: 'identified',
    tierKey,
    tierName: catalog ? catalog.name : (rawTierName || '自定义套餐'),
    email,
    officialPriceUSD: catalog ? catalog.monthlyPriceUSD : null,
    priceNote: catalog ? catalog.note : (rawTierName || '参考价格未知'),
    promptCredits: {
      available: planStatus.availablePromptCredits ?? null,
      monthly: planInfo.monthlyPromptCredits ?? null
    },
    flowCredits: {
      available: planStatus.availableFlowCredits ?? null,
      monthly: planInfo.monthlyFlowCredits ?? null
    }
  };
}

function formatCountdown(resetIso, nowMs) {
  if (!resetIso) return { hasResetTime: false, resetTimeIso: null, countdownText: '', resetTimeText: '' };
  const ts = Date.parse(resetIso);
  if (!Number.isFinite(ts)) {
    return { hasResetTime: false, resetTimeIso: String(resetIso), countdownText: '', resetTimeText: String(resetIso) };
  }
  const d = new Date(ts);
  const resetTimeText = `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const diffMs = ts - nowMs;
  if (diffMs <= 0) {
    return { hasResetTime: true, resetTimeIso: d.toISOString(), countdownText: '即将重置', resetTimeText };
  }
  const totalMin = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
  let countdownText = '';
  if (days > 0) countdownText = `${days}天 ${hours}小时`;
  else if (hours > 0) countdownText = `${hours}小时 ${mins}分`;
  else countdownText = `${Math.max(1, mins)}分钟`;
  return { hasResetTime: true, resetTimeIso: d.toISOString(), countdownText, resetTimeText };
}

function inferWindowMeta(bucket, idx) {
  const hint = `${bucket.window || ''} ${bucket.bucketId || ''} ${bucket.id || ''} ${bucket.label || ''}`.toLowerCase();
  if (hint.includes('7d') || hint.includes('week') || hint.includes('168h') || hint.includes('weekly')) {
    return { windowKey: '7d', short: '7D', label: '每周额度 (7D)' };
  }
  if (hint.includes('5h') || hint.includes('hour') || hint.includes('session') || hint.includes('burst') || idx === 0) {
    return { windowKey: '5h', short: '5H', label: '5小时额度 (5H)' };
  }
  return { windowKey: `w${idx}`, short: `W${idx + 1}`, label: bucket.bucketId || `周期 ${idx + 1}` };
}

function parseFraction(obj) {
  if (!obj || typeof obj !== 'object') return null;
  for (const val of [obj.remainingFraction, obj.remaining_fraction, obj.fraction]) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      return Math.max(0, Math.min(1, val));
    }
  }
  // Protobuf3 JSON 序列化会省略默认值为 0 的标量字段；
  // 若 remainingFraction 缺失但带有 resetTime 或耗尽文案，说明当前桶已归零 (0%)。
  const hasReset = Boolean(obj.resetTime || obj.reset_time);
  const desc = String(obj.description || '').toLowerCase();
  if (hasReset || /exhausted|depleted|limit reached|\b0%/.test(desc)) {
    return 0;
  }
  return null;
}

export function buildQuotaSnapshot({ userStatusRes = null, quotaSummaryRes = null, nowMs = Date.now(), settings = {} } = {}) {
  const usRoot = userStatusRes?.userStatus || userStatusRes || null;
  const plan = parseUserPlan(userStatusRes);
  const summaryRoot = quotaSummaryRes?.response || quotaSummaryRes || null;
  const rawGroups = Array.isArray(summaryRoot?.groups) ? summaryRoot.groups : [];
  const rawConfigs = Array.isArray(usRoot?.cascadeModelConfigData?.clientModelConfigs)
    ? usRoot.cascadeModelConfigData.clientModelConfigs
    : [];

  const pools = rawGroups.map((g, idx) => {
    const title = String(g.displayName || g.display_name || g.name || g.groupId || `额度池 ${idx + 1}`).trim();
    const desc = typeof g.description === 'string' ? g.description.trim() : '';
    const modelIds = Array.isArray(g.modelIds) ? g.modelIds.map(String) : [];
    const joined = `${g.groupId || ''} ${title} ${desc} ${modelIds.join(' ')}`.toLowerCase();
    let poolKey = `group_${g.groupId || idx}`;
    if (joined.includes('3p') || joined.includes('claude') || joined.includes('gpt')) poolKey = 'shared_3p_pool';
    else if (joined.includes('argon')) poolKey = 'shared_gemini_argon';
    else if (joined.includes('carbon')) poolKey = 'shared_gemini_carbon';
    else if (joined.includes('hydrogen') || joined.includes('neon') || joined.includes('flash') || joined.includes('gemini')) poolKey = 'shared_gemini_main';

    const bucketList = Array.isArray(g.buckets) ? g.buckets : [];
    const buckets = bucketList.map((b, bIdx) => {
      const frac = parseFraction(b);
      const wMeta = inferWindowMeta(b, bIdx);
      const reset = formatCountdown(b.resetTime || b.reset_time || null, nowMs);
      return {
        bucketId: b.bucketId || b.id || `bucket-${bIdx}`,
        windowKey: wMeta.windowKey,
        short: wMeta.short,
        label: wMeta.label,
        remainingFraction: frac,
        remainingPercent: frac !== null ? Math.round(frac * 100) : null,
        isExhausted: frac !== null ? frac <= 0 : false,
        ...reset
      };
    });

    return {
      poolKey,
      groupId: g.groupId || `group-${idx}`,
      title,
      description: desc,
      modelIds,
      buckets
    };
  });

  // 如果 RetrieveUserQuotaSummary 未返回 groups，则从 clientModelConfigs 聚合额度兜底
  const models = [];
  const seenModels = new Set();
  const fallbackPoolBuckets = new Map();

  for (const cfg of rawConfigs) {
    if (!cfg || typeof cfg !== 'object') continue;
    if (cfg.isHistorical || cfg.isInternal) continue;
    const rawId = String(cfg.modelId || cfg.model || cfg.modelOrAlias?.model || cfg.label || '').trim();
    if (!rawId || /^chat_\d+$/i.test(rawId) || /^tab_/i.test(rawId)) continue;
    const modelKey = normalizeModelKey(rawId, settings.modelAliases);
    if (modelKey === 'unknown') continue;
    const displayName = getModelDisplayLabel(rawId, settings.modelAliases, settings.customPricing);
    const poolKey = getSharedPoolKey(modelKey);
    const frac = parseFraction(cfg.quotaInfo);
    const reset = formatCountdown(cfg.quotaInfo?.resetTime || null, nowMs);

    const maxTokens = Number(
      cfg.maxTokens ?? cfg.contextWindow ?? cfg.maxContextTokens ?? cfg.modelInfo?.maxTokens ?? cfg.modelInfo?.contextLength
    );

    if (!seenModels.has(modelKey)) {
      seenModels.add(modelKey);
      models.push({
        modelKey,
        displayName,
        rawId,
        poolKey,
        maxTokens: Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : null,
        remainingFraction: frac,
        remainingPercent: frac !== null ? Math.round(frac * 100) : null,
        ...reset
      });
    }

    if (!pools.length && (frac !== null || reset.hasResetTime)) {
      if (!fallbackPoolBuckets.has(poolKey)) {
        const titleMap = {
          shared_gemini_main: 'Gemini 主模型共享池',
          shared_3p_pool: 'Claude / GPT 第三方共享池',
          shared_gemini_argon: 'Gemini 4 Argon',
          shared_gemini_carbon: 'Gemini 4 Carbon'
        };
        fallbackPoolBuckets.set(poolKey, {
          poolKey,
          groupId: poolKey,
          title: titleMap[poolKey] || displayName,
          description: '',
          modelIds: [displayName],
          buckets: [{
            bucketId: 'primary',
            windowKey: '5h',
            short: '额度',
            label: '当前周期余量',
            remainingFraction: frac,
            remainingPercent: frac !== null ? Math.round(frac * 100) : null,
            isExhausted: frac !== null ? frac <= 0 : false,
            ...reset
          }]
        });
      }
    }
  }

  const finalPools = pools.length ? pools : Array.from(fallbackPoolBuckets.values());

  return {
    ok: Boolean(usRoot || summaryRoot),
    fetchedAtMs: nowMs,
    plan,
    pools: finalPools,
    models
  };
}

export async function fetchQuotaSnapshot(options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const force = options.force === true;

  if (!force && cachedQuotaResult && nowMs - cachedAtMs < QUOTA_CACHE_TTL_MS) {
    return { ...cachedQuotaResult, fromCache: true };
  }
  if (nowMs < backoffUntilMs && cachedQuotaResult) {
    return {
      ...cachedQuotaResult,
      fromCache: true,
      rateLimited: true,
      retryAfterSec: Math.ceil((backoffUntilMs - nowMs) / 1000)
    };
  }

  let userStatusRes = options.userStatusRes ?? null;
  let quotaSummaryRes = options.quotaSummaryRes ?? null;
  let errorMsg = null;

  if (userStatusRes === null && quotaSummaryRes === null) {
    const [uRes, qRes] = await Promise.allSettled([
      callLanguageServer('GetUserStatus', {}, options),
      // Language Server 对无参数的 RetrieveUserQuotaSummary 会返回数小时前的内存缓存；
      // 既然本地已有 15s TTL 与 429 退避保护，每次实际拉取都应传 forceRefresh: true 获取真实额度。
      callLanguageServer('RetrieveUserQuotaSummary', { forceRefresh: true }, options).catch((err) => {
        if (err?.statusCode === 429) throw err;
        return callLanguageServer('RetrieveUserQuotaSummary', {}, options);
      })
    ]);

    if (uRes.status === 'fulfilled') userStatusRes = uRes.value;
    if (qRes.status === 'fulfilled') quotaSummaryRes = qRes.value;

    const firstErr = (uRes.status === 'rejected' ? uRes.reason : null) || (qRes.status === 'rejected' ? qRes.reason : null);
    if (!userStatusRes && !quotaSummaryRes && firstErr) {
      if (firstErr?.statusCode === 429) {
        backoffUntilMs = nowMs + RATE_LIMIT_BACKOFF_MS;
      }
      errorMsg = firstErr.message || '获取模型额度失败';
      if (cachedQuotaResult) {
        return {
          ...cachedQuotaResult,
          fromCache: true,
          stale: true,
          error: errorMsg
        };
      }
      return {
        ok: false,
        fetchedAtMs: nowMs,
        error: errorMsg,
        plan: parseUserPlan(null),
        pools: [],
        models: []
      };
    }
  }

  const snap = buildQuotaSnapshot({
    userStatusRes,
    quotaSummaryRes,
    nowMs,
    settings: options.settings || {}
  });
  cachedQuotaResult = snap;
  cachedAtMs = nowMs;
  return snap;
}
