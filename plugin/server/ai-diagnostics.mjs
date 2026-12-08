// OpenAI 兼容接口驱动的实时会话 AI 深度诊断引擎

export const AI_PROVIDER_PRESETS = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    requiresKey: true
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    requiresKey: true
  },
  siliconflow: {
    label: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V3',
    requiresKey: true
  },
  ollama: {
    label: 'Ollama (Local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
    requiresKey: false
  },
  custom: {
    label: 'Custom OpenAI-Compatible',
    baseUrl: '',
    model: '',
    requiresKey: false
  }
};

const AI_DIAG_CACHE_MAX = 32;
const aiDiagnosisCache = new Map();
const latestByConversation = new Map();

export function clearAiDiagnosisCache(store = null) {
  aiDiagnosisCache.clear();
  latestByConversation.clear();
  if (store && typeof store.clearAiDiagCache === 'function') {
    store.clearAiDiagCache();
  }
}

export function getLatestAiDiagnosis(conversationId, store = null) {
  const cid = String(conversationId || '').trim();
  if (!cid) return null;
  if (latestByConversation.has(cid)) {
    return latestByConversation.get(cid);
  }
  if (store && typeof store.loadAiDiagCache === 'function') {
    const persisted = store.loadAiDiagCache();
    if (persisted?.[cid]?.ok) {
      latestByConversation.set(cid, persisted[cid]);
      return persisted[cid];
    }
  }
  return null;
}

function persistLatestAiDiagnosis(conversationId, result, store = null) {
  const cid = String(conversationId || '').trim();
  if (!cid || !result?.ok) return;
  latestByConversation.set(cid, result);
  if (latestByConversation.size > AI_DIAG_CACHE_MAX) {
    const oldest = latestByConversation.keys().next().value;
    if (oldest) latestByConversation.delete(oldest);
  }
  if (store && typeof store.loadAiDiagCache === 'function' && typeof store.saveAiDiagCache === 'function') {
    try {
      const all = store.loadAiDiagCache();
      all[cid] = result;
      const entries = Object.entries(all)
        .sort((a, b) => Number(b[1]?.generatedAtMs || 0) - Number(a[1]?.generatedAtMs || 0))
        .slice(0, 30);
      store.saveAiDiagCache(Object.fromEntries(entries));
    } catch {
      // ignore persistence failures
    }
  }
}

function normalizeEndpoint(baseUrl) {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (/\/chat\/completions$/i.test(clean)) return clean;
  return `${clean}/chat/completions`;
}

function extractJsonObject(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function buildAiDiagnosisPayload(snap, locale = 'zh-CN') {
  const turnsAsc = Array.isArray(snap?.recentTurns) ? [...snap.recentTurns].reverse() : [];
  const firstTurn = turnsAsc[0] || null;
  const recentWindow = turnsAsc.slice(-4);
  const topBlocks = Array.isArray(snap?.context?.composition?.blocks)
    ? snap.context.composition.blocks
        .filter((b) => b.category !== 'free' && b.tokens > 0)
        .sort((a, b) => b.tokens - a.tokens)
        .slice(0, 5)
        .map((b) => ({ title: b.title, category: b.category, tokens: b.tokens, percent: b.percent }))
    : [];

  const compactSummary = {
    title: snap?.title || '',
    model: snap?.modelLabel || snap?.modelKey || 'unknown',
    thinkingEffort: snap?.modelEffort || null,
    turnCount: snap?.turnCount || 0,
    stepCount: snap?.stepCount || 0,
    contextUsedTokens: snap?.context?.usedTokens || 0,
    contextSoftBudgetTokens: snap?.context?.softBudgetTokens || snap?.context?.hostMaxTokens || 0,
    contextSoftPercent: snap?.context?.softPercent || 0,
    cacheHitRatePercent: snap?.cacheHitRate || 0,
    inputTokens: snap?.inputTokens || 0,
    outputTokens: snap?.outputTokens || 0,
    thinkingTokens: snap?.thinkingTokens || 0,
    modelSwitchCount: snap?.familySwitchCount ?? snap?.modelSwitchCount ?? 0,
    effortSwitchCount: snap?.effortSwitchCount ?? 0,
    topContextBlocks: topBlocks,
    initialGoal: firstTurn ? { turn: firstTurn.turnNumber, prompt: firstTurn.userPreview } : null,
    recentTurns: recentWindow.map((t) => ({
      turn: t.turnNumber,
      prompt: t.userPreview,
      deltaTokens: t.deltaTokens,
      inputTokens: t.inputTokens,
      outputTokens: t.outputTokens,
      thinkingTokens: t.thinkingTokens,
      switchedFrom: t.switchedFrom || null,
      switchKind: t.switchKind || null,
      tools: Array.isArray(t.tools) ? t.tools.slice(0, 6).map((x) => `${x.name}x${x.count}`) : []
    })),
    ruleSignals: Array.isArray(snap?.diagnostics?.findings)
      ? snap.diagnostics.findings.slice(0, 3)
      : []
  };

  const isEn = String(locale || '').toLowerCase().startsWith('en');
  const isTw = String(locale || '').toLowerCase() === 'zh-tw';
  const langInstruction = isEn
    ? 'Respond in concise English.'
    : isTw
      ? '請使用簡明繁體中文回覆。'
      : '请使用简明简体中文回复。';

  const systemPrompt = [
    'You are a real-time AI coding session usage & context advisor.',
    'Analyze the user session metrics, initial goal, recent turns, thinking effort, and context breakdown.',
    'Focus on two practical goals: (1) prevent quota/token burn too fast; (2) detect goal drift early and guide the user back on track.',
    'Do NOT treat progress/status tools as drift. Be concrete and actionable, referencing actual turns/tools/context when relevant.',
    langInstruction,
    'Return ONLY valid JSON matching this exact schema:',
    '{"status":"good|watch|action","driftRisk":"low|medium|high","summary":"<=32 chars headline","driftAssessment":"<=60 chars goal alignment check","actions":["actionable step 1","actionable step 2"],"effortAdvice":"<=45 chars advice on thinking effort or /compact (optional)"}'
  ].join('\n');

  return {
    systemPrompt,
    userPrompt: JSON.stringify(compactSummary)
  };
}

function buildThinkingParams(thinkingEffort) {
  const level = String(thinkingEffort || 'off').toLowerCase();
  if (level === 'off') {
    return { reasoning_effort: 'none', enable_thinking: false };
  }
  if (level === 'low' || level === 'medium' || level === 'high') {
    return { reasoning_effort: level };
  }
  return {};
}

async function callOpenAiCompatible({
  baseUrl,
  apiKey,
  model,
  messages,
  thinkingEffort = 'off',
  maxTokens = 420,
  timeoutSec = 20,
  fetchImpl = fetch
}) {
  const endpoint = normalizeEndpoint(baseUrl);
  if (!endpoint) throw new Error('请先在设置页填写模型接口地址（Base URL）');
  if (!model || !String(model).trim()) throw new Error('请先在设置页填写模型名称（Model）');

  const sendOnce = async (extraParams) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(5, Math.min(60, Number(timeoutSec) || 20)) * 1000);
    const startedAt = Date.now();
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey && String(apiKey).trim()) {
        headers.Authorization = `Bearer ${String(apiKey).trim()}`;
      }
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: String(model).trim(),
          messages,
          temperature: 0.2,
          max_tokens: maxTokens,
          ...extraParams
        }),
        signal: controller.signal
      });
      const rawText = await res.text();
      if (!res.ok) {
        let errMsg = `HTTP ${res.status}`;
        try {
          const parsedErr = JSON.parse(rawText);
          errMsg = parsedErr?.error?.message || parsedErr?.message || errMsg;
        } catch {
          if (rawText) errMsg = `${errMsg}: ${rawText.slice(0, 140)}`;
        }
        const error = new Error(errMsg);
        error.httpStatus = res.status;
        throw error;
      }
      const data = JSON.parse(rawText);
      const content = data?.choices?.[0]?.message?.content || '';
      return {
        content,
        latencyMs: Date.now() - startedAt,
        usage: data?.usage || null
      };
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new Error('模型请求超时，请检查网络或调大超时时间');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  const extra = buildThinkingParams(thinkingEffort);
  try {
    return await sendOnce(extra);
  } catch (err) {
    // 若网关不支持 reasoning_effort / enable_thinking 返回 400，自动降级去掉思考参数重试一次
    if (
      Object.keys(extra).length > 0 &&
      (err?.httpStatus === 400 || err?.httpStatus === 422) &&
      /(reasoning_effort|enable_thinking|unknown|unsupported|unrecognized|invalid|extra_forbidden)/i.test(String(err?.message || ''))
    ) {
      return await sendOnce({});
    }
    throw err;
  }
}

export async function testAiConnection(aiConfig = {}, { fetchImpl = fetch } = {}) {
  const baseUrl = String(aiConfig.baseUrl || '').trim();
  const apiKey = String(aiConfig.apiKey || '').trim();
  const model = String(aiConfig.model || '').trim();
  const preset = AI_PROVIDER_PRESETS[aiConfig.provider];
  if (preset?.requiresKey && !apiKey) {
    return { ok: false, message: '请先填写 API Key' };
  }
  try {
    const res = await callOpenAiCompatible({
      baseUrl,
      apiKey,
      model,
      thinkingEffort: aiConfig.thinkingEffort || 'off',
      messages: [{ role: 'user', content: 'Reply with OK only.' }],
      maxTokens: 8,
      timeoutSec: aiConfig.timeoutSec || 15,
      fetchImpl
    });
    return {
      ok: true,
      latencyMs: res.latencyMs,
      model,
      message: `连接成功（${res.latencyMs}ms）`
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '连接失败'
    };
  }
}

export async function runAiSessionDiagnosis({
  snap,
  aiConfig = {},
  locale = 'zh-CN',
  force = false,
  store = null,
  fetchImpl = fetch
}) {
  if (!snap?.ok) {
    return { ok: false, error: '当前没有可诊断的会话数据' };
  }
  const baseUrl = String(aiConfig.baseUrl || '').trim();
  const apiKey = String(aiConfig.apiKey || '').trim();
  const model = String(aiConfig.model || '').trim();
  const thinkingEffort = String(aiConfig.thinkingEffort || 'off').trim();
  const preset = AI_PROVIDER_PRESETS[aiConfig.provider];
  if (!baseUrl || !model || (preset?.requiresKey && !apiKey)) {
    return { ok: false, notConfigured: true, error: '请先在设置页配置 AI 诊断模型与 API Key' };
  }

  const cacheKey = `${snap.conversationId}:${snap.turnCount}:${snap.stepCount}:${model}:${thinkingEffort}:${locale}`;
  if (!force && aiDiagnosisCache.has(cacheKey)) {
    const cachedRes = { ...aiDiagnosisCache.get(cacheKey), cached: true };
    persistLatestAiDiagnosis(snap.conversationId, cachedRes, store);
    return cachedRes;
  }

  const { systemPrompt, userPrompt } = buildAiDiagnosisPayload(snap, locale);
  const res = await callOpenAiCompatible({
    baseUrl,
    apiKey,
    model,
    thinkingEffort,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    maxTokens: 420,
    timeoutSec: aiConfig.timeoutSec || 20,
    fetchImpl
  });

  const parsed = extractJsonObject(res.content);
  const status = parsed?.status === 'action' || parsed?.status === 'watch' ? parsed.status : 'good';
  const driftRisk = parsed?.driftRisk === 'high' || parsed?.driftRisk === 'medium' ? parsed.driftRisk : 'low';
  const summary = typeof parsed?.summary === 'string' && parsed.summary.trim()
    ? parsed.summary.trim()
    : String(res.content || '').trim().slice(0, 120);
  const driftAssessment = typeof parsed?.driftAssessment === 'string' ? parsed.driftAssessment.trim() : '';
  const actions = Array.isArray(parsed?.actions)
    ? parsed.actions.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 3)
    : [];
  const effortAdvice = typeof parsed?.effortAdvice === 'string' ? parsed.effortAdvice.trim() : '';

  const result = {
    ok: true,
    conversationId: snap.conversationId,
    turnCount: snap.turnCount,
    stepCount: snap.stepCount,
    model,
    thinkingEffort,
    latencyMs: res.latencyMs,
    generatedAtMs: Date.now(),
    cached: false,
    diagnosis: {
      status,
      driftRisk,
      summary,
      driftAssessment,
      actions,
      effortAdvice
    }
  };

  if (aiDiagnosisCache.size >= AI_DIAG_CACHE_MAX) {
    const oldest = aiDiagnosisCache.keys().next().value;
    if (oldest) aiDiagnosisCache.delete(oldest);
  }
  aiDiagnosisCache.set(cacheKey, result);
  persistLatestAiDiagnosis(snap.conversationId, result, store);
  return result;
}
