// 模型映射、默认参考定价表（USD / 百万 tokens）与订阅套餐参考

export const PLACEHOLDER_MODEL_LABELS = {
  'gemini-flash-worker-agy': 'Gemini 4 Hydrogen (Orchestrator)',
  'model_placeholder_m669': 'Gemini 4 Hydrogen (Orchestrator)',
  'm669': 'Gemini 4 Hydrogen (Orchestrator)',
  'model_placeholder_m667': 'Orchestrator (Carbon)',
  'm667': 'Orchestrator (Carbon)',
  'model_placeholder_m668': 'Orchestrator (Argon)',
  'm668': 'Orchestrator (Argon)',
  'model_placeholder_m681': 'Orchestrator (Argon)',
  'm681': 'Orchestrator (Argon)',
  'model_placeholder_m670': 'Gemini 4 Carbon',
  'm670': 'Gemini 4 Carbon',
  'gemini-4-hydrogen-sonar': 'Gemini 4 Hydrogen',
  'model_placeholder_m578': 'Gemini 4 Hydrogen',
  'm578': 'Gemini 4 Hydrogen',
  'gemini-4-hydrogen-tiered-high': 'Gemini 4 Hydrogen (High)',
  'model_placeholder_m530': 'Gemini 4 Hydrogen (High)',
  'm530': 'Gemini 4 Hydrogen (High)',
  'gemini-4-hydrogen-tiered-xhigh': 'Gemini 4 Hydrogen (XHigh)',
  'model_placeholder_m531': 'Gemini 4 Hydrogen (XHigh)',
  'm531': 'Gemini 4 Hydrogen (XHigh)',
  'model_placeholder_m525': 'Gemini 4 Hydrogen (High)',
  'm525': 'Gemini 4 Hydrogen (High)',
  'model_placeholder_m526': 'Gemini 4 Hydrogen (Medium)',
  'm526': 'Gemini 4 Hydrogen (Medium)',
  'model_placeholder_m527': 'Gemini 4 Hydrogen (Low)',
  'm527': 'Gemini 4 Hydrogen (Low)',
  'model_placeholder_m528': 'Gemini 4 Hydrogen (XHigh)',
  'm528': 'Gemini 4 Hydrogen (XHigh)',
  'model_placeholder_m532': 'Gemini 4 Neon (High)',
  'm532': 'Gemini 4 Neon (High)',
  'model_placeholder_m533': 'Gemini 4 Neon (Medium)',
  'm533': 'Gemini 4 Neon (Medium)',
  'model_placeholder_m534': 'Gemini 4 Neon (Low)',
  'm534': 'Gemini 4 Neon (Low)',
  'model_placeholder_m535': 'Gemini 4 Neon (XHigh)',
  'm535': 'Gemini 4 Neon (XHigh)',
  'model_placeholder_m537': 'Orchestrator (Neon)',
  'm537': 'Orchestrator (Neon)',
  'model_placeholder_m417': 'Gemini 4 Argon (High)',
  'm417': 'Gemini 4 Argon (High)',
  'model_placeholder_m418': 'Gemini 4 Argon (Medium)',
  'm418': 'Gemini 4 Argon (Medium)',
  'model_placeholder_m419': 'Gemini 4 Argon (Low)',
  'm419': 'Gemini 4 Argon (Low)',
  'model_placeholder_m427': 'Gemini 4 Carbon (High)',
  'm427': 'Gemini 4 Carbon (High)',
  'model_placeholder_m437': 'Gemini 4 Carbon (Medium)',
  'm437': 'Gemini 4 Carbon (Medium)',
  'model_placeholder_m438': 'Gemini 4 Carbon (Low)',
  'm438': 'Gemini 4 Carbon (Low)',
  'gemini-3.8-flash-tiered': 'Gemini 3.8 Flash',
  'model_placeholder_m322': 'Gemini 3.8 Flash',
  'm322': 'Gemini 3.8 Flash',
  'model_placeholder_m318': 'Gemini 3.8 Flash (High)',
  'm318': 'Gemini 3.8 Flash (High)',
  'model_placeholder_m319': 'Gemini 3.8 Flash (Medium)',
  'm319': 'Gemini 3.8 Flash (Medium)',
  'model_placeholder_m320': 'Gemini 3.8 Flash (Low)',
  'm320': 'Gemini 3.8 Flash (Low)',
  'model_placeholder_m400': 'Claude Opus 5.5 (Low)',
  'm400': 'Claude Opus 5.5 (Low)',
  'model_placeholder_m401': 'Claude Opus 5.5 (Medium)',
  'm401': 'Claude Opus 5.5 (Medium)',
  'model_placeholder_m402': 'Claude Opus 5.5 (High)',
  'm402': 'Claude Opus 5.5 (High)',
  'model_placeholder_m403': 'Claude Sonnet 5.5 (Low)',
  'm403': 'Claude Sonnet 5.5 (Low)',
  'model_placeholder_m404': 'Claude Sonnet 5.5 (Medium)',
  'm404': 'Claude Sonnet 5.5 (Medium)',
  'model_placeholder_m405': 'Claude Sonnet 5.5 (High)',
  'm405': 'Claude Sonnet 5.5 (High)',
  'model_placeholder_m198': 'Gemini 3.5 Flash-Lite',
  'm198': 'Gemini 3.5 Flash-Lite',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash-Lite',
  'model_placeholder_m50': 'Gemini 3.1 Flash-Lite',
  'm50': 'Gemini 3.1 Flash-Lite',
  'gemini-3-flash': 'Gemini 3 Flash',
  'model_placeholder_m18': 'Gemini 3 Flash',
  'm18': 'Gemini 3 Flash'
};

export const BUILTIN_PRICING_TABLE = {
  'gemini-4-neon': [
    { inputPerMillion: 3.00, outputPerMillion: 15.00, cacheReadPerMillion: 0.15 }
  ],
  'gemini-4-hydrogen': [
    { inputPerMillion: 1.50, outputPerMillion: 7.50, cacheReadPerMillion: 0.075 }
  ],
  'gemini-4-carbon': [
    { effectiveTo: '2026-11-30', inputPerMillion: 2.00, outputPerMillion: 10.00, cacheReadPerMillion: 0.10 },
    { effectiveFrom: '2026-12-01', inputPerMillion: 4.00, outputPerMillion: 20.00, cacheReadPerMillion: 0.20 }
  ],
  'gemini-4-argon': [
    { effectiveTo: '2026-11-30', inputPerMillion: 2.00, outputPerMillion: 10.00, cacheReadPerMillion: 0.10 },
    { effectiveFrom: '2026-12-01', inputPerMillion: 4.00, outputPerMillion: 20.00, cacheReadPerMillion: 0.20 }
  ],
  'gemini-3.8-flash': [
    { effectiveTo: '2026-12-31', inputPerMillion: 0.75, outputPerMillion: 3.75, cacheReadPerMillion: 0.075 },
    { effectiveFrom: '2027-01-01', inputPerMillion: 1.50, outputPerMillion: 7.50, cacheReadPerMillion: 0.15 }
  ],
  'gemini-3.5-flash-lite': [
    { inputPerMillion: 0.30, outputPerMillion: 2.50, cacheReadPerMillion: 0.03 }
  ],
  'gemini-3.1-pro-preview': [
    { maxPromptTokens: 200000, inputPerMillion: 2.00, outputPerMillion: 12.00, cacheReadPerMillion: 0.20 },
    { minPromptTokens: 200001, inputPerMillion: 4.00, outputPerMillion: 18.00, cacheReadPerMillion: 0.40 }
  ],
  'gemini-2.5-pro': [
    { maxPromptTokens: 200000, inputPerMillion: 1.25, outputPerMillion: 10.00, cacheReadPerMillion: 0.125 },
    { minPromptTokens: 200001, inputPerMillion: 2.50, outputPerMillion: 15.00, cacheReadPerMillion: 0.25 }
  ],
  'claude-opus-5-5': [
    { inputPerMillion: 4.00, outputPerMillion: 20.00, cacheReadPerMillion: 0.20 }
  ],
  'claude-sonnet-5-5': [
    { inputPerMillion: 2.00, outputPerMillion: 10.00, cacheReadPerMillion: 0.10 }
  ],
  'claude-4-5-sonnet': [
    { inputPerMillion: 3.00, outputPerMillion: 15.00, cacheReadPerMillion: 0.30 }
  ],
  'claude-4-5-haiku': [
    { inputPerMillion: 1.00, outputPerMillion: 5.00, cacheReadPerMillion: 0.10 }
  ],
  'gpt-oss-120b': [
    { inputPerMillion: 0.50, outputPerMillion: 2.00, cacheReadPerMillion: 0.05 }
  ]
};

export const MODEL_DISPLAY_TITLES = {
  'gemini-4-neon': 'Gemini 4 Neon',
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-4-carbon': 'Gemini 4 Carbon',
  'gemini-4-argon': 'Gemini 4 Argon',
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
  'gemini-3.1-pro-preview': 'Gemini 3.1 Pro',
  'gemini-2.5-pro': 'Gemini 2.5 Pro',
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-4-5-sonnet': 'Claude Sonnet 4.5',
  'claude-4-5-haiku': 'Claude Haiku 4.5',
  'gpt-oss-120b': 'GPT-OSS 120B'
};

export const PLAN_CATALOG = {
  free: { key: 'free', name: 'Free', monthlyPriceUSD: 0, note: '免费额度档位' },
  plus: { key: 'plus', name: 'Google AI Plus', monthlyPriceUSD: 4.99, note: '$4.99/月 · 参考价' },
  pro: { key: 'pro', name: 'Google AI Pro', monthlyPriceUSD: 19.99, note: '$19.99/月 · 参考价' },
  ultra_5x: { key: 'ultra_5x', name: 'Google AI Ultra 5x', monthlyPriceUSD: 99.99, note: '$99.99/月 · 参考价' },
  ultra_20x: { key: 'ultra_20x', name: 'Google AI Ultra 20x', monthlyPriceUSD: 199.99, note: '$199.99/月 · 参考价' },
  ultra: { key: 'ultra', name: 'Google AI Ultra', monthlyPriceUSD: 149.99, note: '$99.99–$199.99/月 · 参考区间' }
};

function lookupPlaceholderLabel(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return '';
  const stripped = clean.replace(/^model_/, '');
  const candidates = [clean, stripped];
  const m = stripped.match(/placeholder[_-]?(m\d+)$/);
  if (m) candidates.push(`model_placeholder_${m[1]}`, m[1]);
  for (const key of candidates) {
    if (PLACEHOLDER_MODEL_LABELS[key]) return PLACEHOLDER_MODEL_LABELS[key];
  }
  return '';
}

export function normalizeModelKey(rawModel, modelAliases = {}) {
  const rawStr = String(rawModel || '').trim();
  if (!rawStr) return 'unknown';
  const aliasHit = modelAliases[rawStr.toLowerCase()];
  const mappedLabel = aliasHit || lookupPlaceholderLabel(rawStr) || rawStr;
  const s = mappedLabel.toLowerCase().trim();

  if (s.includes('carbon') || s.includes('m670')) return 'gemini-4-carbon';
  if (s.includes('argon') || s.includes('m668') || s.includes('m681')) return 'gemini-4-argon';
  if (s.includes('neon') || s.includes('m532') || s.includes('m533') || s.includes('m534') || s.includes('m535') || s.includes('m537')) return 'gemini-4-neon';
  if (s.includes('hydrogen') || s.includes('m578') || s.includes('m525') || s.includes('m526') || s.includes('m527') || s.includes('m528') || s.includes('m530') || s.includes('m531')) return 'gemini-4-hydrogen';
  if (s.includes('flash-lite') || s.includes('flash_lite') || s.includes('m198') || s.includes('m50')) return 'gemini-3.5-flash-lite';
  if (s.includes('3.8') && s.includes('flash')) return 'gemini-3.8-flash';
  if (s.includes('flash')) return 'gemini-3.8-flash';
  if (s.includes('3.1') && s.includes('pro')) return 'gemini-3.1-pro-preview';
  if (s.includes('2.5') && s.includes('pro')) return 'gemini-2.5-pro';
  if (s.includes('opus')) return 'claude-opus-5-5';
  if (s.includes('haiku')) return 'claude-4-5-haiku';
  if (s.includes('4.5') && s.includes('sonnet')) return 'claude-4-5-sonnet';
  if (s.includes('sonnet') || s.includes('claude')) return 'claude-sonnet-5-5';
  if (s.includes('gpt-oss') || s.includes('gpt')) return 'gpt-oss-120b';
  if (s.includes('pro')) return 'gemini-4-hydrogen';

  const clean = s
    .replace(/\s*\((?:low|medium|high|xhigh|minimal|thinking|orchestrator)\)\s*$/i, '')
    .replace(/^models?\//, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return clean || 'unknown';
}

export function extractThinkingEffort(rawModel, modelAliases = {}) {
  const rawStr = String(rawModel || '').trim();
  if (!rawStr) return null;
  const aliasHit = modelAliases[rawStr.toLowerCase()];
  const mappedLabel = aliasHit || lookupPlaceholderLabel(rawStr) || rawStr;
  const tierMatch = mappedLabel.match(/(?:\(|[-_\s])(xhigh|high|medium|low)\)?\s*$/i)
    || rawStr.match(/(?:\(|[-_\s])(xhigh|high|medium|low)\)?\s*$/i);
  if (!tierMatch) return null;
  const key = tierMatch[1].toLowerCase();
  const labelMap = { xhigh: 'XHigh', high: 'High', medium: 'Medium', low: 'Low' };
  const label = labelMap[key];
  return label ? { key, label } : null;
}

export function getModelDisplayLabel(rawModel, modelAliases = {}, customPricing = {}) {
  const key = normalizeModelKey(rawModel, modelAliases);
  if (customPricing[key]?.displayName) return customPricing[key].displayName;
  if (MODEL_DISPLAY_TITLES[key]) return MODEL_DISPLAY_TITLES[key];
  const mapped = lookupPlaceholderLabel(rawModel);
  if (mapped) return mapped.replace(/\s*\((?:Low|Medium|High|XHigh)\)\s*$/i, '').trim();
  return String(rawModel || '未知模型').trim() || '未知模型';
}

export function getModelDisplayLabelWithEffort(rawModel, modelAliases = {}, customPricing = {}) {
  const baseLabel = getModelDisplayLabel(rawModel, modelAliases, customPricing);
  const effort = extractThinkingEffort(rawModel, modelAliases);
  if (effort && !/\((?:Low|Medium|High|XHigh)\)\s*$/i.test(baseLabel)) {
    return `${baseLabel} (${effort.label})`;
  }
  return baseLabel;
}

export function getSharedPoolKey(modelKey) {
  if (modelKey === 'gemini-4-neon' || modelKey === 'gemini-4-hydrogen' || modelKey === 'gemini-3.8-flash') {
    return 'shared_gemini_main';
  }
  if (modelKey === 'claude-opus-5-5' || modelKey === 'claude-sonnet-5-5' || modelKey === 'claude-4-5-sonnet' || modelKey === 'claude-4-5-haiku' || modelKey === 'gpt-oss-120b') {
    return 'shared_3p_pool';
  }
  if (modelKey === 'gemini-4-argon') return 'shared_gemini_argon';
  if (modelKey === 'gemini-4-carbon') return 'shared_gemini_carbon';
  return `pool_${modelKey}`;
}

export function getPricingRule(modelKey, { dateStr = null, promptTokens = 0, customPricing = {} } = {}) {
  const custom = customPricing?.[modelKey];
  if (custom && Number.isFinite(Number(custom.inputPerMillion)) && Number.isFinite(Number(custom.outputPerMillion))) {
    return {
      inputPerMillion: Number(custom.inputPerMillion),
      outputPerMillion: Number(custom.outputPerMillion),
      cacheReadPerMillion: Number(custom.cacheReadPerMillion ?? 0),
      source: 'custom'
    };
  }
  const rules = BUILTIN_PRICING_TABLE[modelKey];
  if (!Array.isArray(rules) || !rules.length) return null;

  const day = dateStr ? String(dateStr).slice(0, 10) : new Date().toISOString().slice(0, 10);
  for (const r of rules) {
    if (r.effectiveTo && day > r.effectiveTo) continue;
    if (r.effectiveFrom && day < r.effectiveFrom) continue;
    if (r.minPromptTokens && promptTokens < r.minPromptTokens) continue;
    if (r.maxPromptTokens && promptTokens > r.maxPromptTokens) continue;
    return {
      inputPerMillion: r.inputPerMillion,
      outputPerMillion: r.outputPerMillion,
      cacheReadPerMillion: r.cacheReadPerMillion,
      source: 'builtin'
    };
  }
  const fallback = rules[0];
  return {
    inputPerMillion: fallback.inputPerMillion,
    outputPerMillion: fallback.outputPerMillion,
    cacheReadPerMillion: fallback.cacheReadPerMillion,
    source: 'builtin'
  };
}

export function calculateCallCost(rec, settings = {}) {
  const modelKey = rec.modelKey || normalizeModelKey(rec.model, settings.modelAliases);
  const input = Math.max(0, Number(rec.inputTokens) || 0);
  const cacheRead = Math.max(0, Number(rec.cacheReadTokens) || 0);
  const output = Math.max(0, Number(rec.outputTokens) || 0);
  const rule = getPricingRule(modelKey, {
    dateStr: rec.date,
    promptTokens: input + cacheRead,
    customPricing: settings.customPricing
  });

  if (!rule) {
    return { isPriced: false, costUSD: 0, savedByCacheUSD: 0, pricingSource: 'unpriced' };
  }
  const inputCost = (input * rule.inputPerMillion) / 1_000_000;
  const cacheCost = (cacheRead * rule.cacheReadPerMillion) / 1_000_000;
  const outputCost = (output * rule.outputPerMillion) / 1_000_000;
  const costUSD = inputCost + cacheCost + outputCost;
  // 缓存收益 = 若这些 cacheRead 按标准 input 单价计费减去实际 cacheRead 费用的差额
  const savedByCacheUSD = Math.max(0, ((cacheRead * (rule.inputPerMillion - rule.cacheReadPerMillion)) / 1_000_000));

  return {
    isPriced: true,
    costUSD: Number(costUSD.toFixed(6)),
    savedByCacheUSD: Number(savedByCacheUSD.toFixed(6)),
    pricingSource: rule.source
  };
}

export function getBuiltinPricingList() {
  return Object.entries(BUILTIN_PRICING_TABLE).map(([modelKey, rules]) => {
    const latest = rules[rules.length - 1];
    return {
      modelKey,
      displayName: MODEL_DISPLAY_TITLES[modelKey] || modelKey,
      inputPerMillion: latest.inputPerMillion,
      outputPerMillion: latest.outputPerMillion,
      cacheReadPerMillion: latest.cacheReadPerMillion
    };
  });
}
