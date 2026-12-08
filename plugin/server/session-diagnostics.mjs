const RECENT_TURNS = 5;
const LONG_CONTEXT_DEFAULT = 150_000;
const MIN_CACHE_DROP = 25;
const MIN_EXTRA_INPUT = 20_000;
const MIN_LONG_CONTEXT_INPUT = 50_000;
const MIN_DENSE_CALLS = 8;
const MIN_DENSE_INPUT = 50_000;
const MIN_TOOL_TOKENS = 15_000;
const MIN_HEAVY_THINKING = 6_000;
const MIN_HIGH_EFFORT_THINKING = 4_000;
const MIN_CONTEXT_SURGE = 35_000;
const MIN_DRIFT_TOOL_CALLS = 8;
const MIN_DRIFT_REPEAT_TOOL = 5;
const META_STATUS_TOOLS = new Set([
  'report_progress',
  'update_focus',
  'update_steps',
  'task_boundary',
  'notify_user'
]);

function sum(calls, key) {
  return calls.length && calls.every((call) => Number.isFinite(call[key]))
    ? calls.reduce((total, call) => total + call[key], 0)
    : null;
}

function sumPositive(calls, key) {
  let total = 0;
  let hasAny = false;
  for (const call of calls) {
    if (Number.isFinite(call?.[key])) {
      total += Math.max(0, call[key]);
      hasAny = true;
    }
  }
  return hasAny ? total : null;
}

function promptTokens(call) {
  return Number.isFinite(call?.inputTokens) && Number.isFinite(call.cacheReadTokens)
    ? call.inputTokens + call.cacheReadTokens
    : null;
}

function buildRealtimeGuidance({ ordered, byTurn, recent, findings, contextSummary }) {
  const turns = Math.max(Number(contextSummary?.turnCount || 0), byTurn.size);
  const softBudget = Number(contextSummary?.softBudgetTokens || contextSummary?.hostMaxTokens || 0);
  const usedTokens = Number.isFinite(contextSummary?.usedTokens)
    ? contextSummary.usedTokens
    : (ordered.at(-1)?.contextTokens ?? null);
  const contextPercent = Number.isFinite(contextSummary?.softPercent)
    ? Number(contextSummary.softPercent)
    : (softBudget > 0 && Number.isFinite(usedTokens)
      ? Number(Math.min(100, (usedTokens / softBudget) * 100).toFixed(1))
      : null);
  const warnPercent = Number(contextSummary?.warnPercent || 80);

  const totalInput = sum(ordered, 'inputTokens');
  const totalCache = sum(ordered, 'cacheReadTokens');
  const totalPrompt = (totalInput ?? 0) + (totalCache ?? 0);
  const cacheHitRate = Number.isFinite(contextSummary?.cacheHitRate)
    ? Number(contextSummary.cacheHitRate)
    : (totalPrompt > 0 && totalCache !== null
      ? Number(((totalCache / totalPrompt) * 100).toFixed(1))
      : null);

  const totalThinking = Number.isFinite(contextSummary?.thinkingTokens)
    ? contextSummary.thinkingTokens
    : sumPositive(ordered, 'thinkingTokens');
  const totalOutput = Number.isFinite(contextSummary?.outputTokens)
    ? contextSummary.outputTokens
    : sumPositive(ordered, 'outputTokens');
  const thinkingShare = (Number.isFinite(totalThinking) && totalThinking > 0 && Number.isFinite(totalOutput))
    ? Math.round((totalThinking / Math.max(1, totalThinking + totalOutput)) * 100)
    : null;

  let recentTurnDelta = null;
  if (recent.length >= 2) {
    const prevTurn = byTurn.get(recent.at(-2));
    const curTurn = byTurn.get(recent.at(-1));
    const prevCtx = prevTurn?.at(-1)?.contextTokens;
    const curCtx = curTurn?.at(-1)?.contextTokens;
    if (Number.isFinite(prevCtx) && Number.isFinite(curCtx)) {
      recentTurnDelta = curCtx - prevCtx;
    }
  }

  const tips = [];
  if (contextPercent !== null && contextPercent >= Math.min(75, warnPercent)) {
    tips.push({ kind: 'context', params: { pct: Math.round(contextPercent) } });
  }
  if (thinkingShare !== null && thinkingShare >= 65 && (totalThinking ?? 0) >= 3_000) {
    tips.push({
      kind: 'thinking',
      params: { pct: thinkingShare, effort: contextSummary?.modelEffort || '' }
    });
  }
  if (turns >= 2 && cacheHitRate !== null && cacheHitRate < 50 && totalPrompt >= 10_000) {
    tips.push({ kind: 'cache', params: { pct: Math.round(cacheHitRate) } });
  }
  if (recentTurnDelta !== null && recentTurnDelta >= 20_000) {
    tips.push({ kind: 'scope', params: { tokens: recentTurnDelta } });
  }

  let level = 'good';
  if (findings.length > 0) {
    level = 'action';
  } else if (tips.length > 0) {
    level = 'watch';
  }

  if (!tips.length && findings.length === 0) {
    tips.push({ kind: turns <= 2 ? 'early-healthy' : 'healthy', params: { turns: Math.max(1, turns) } });
  }

  const headlineKey = level === 'action'
    ? 'diagnostics.guide.headline.action'
    : level === 'watch'
      ? 'diagnostics.guide.headline.watch'
      : 'diagnostics.guide.headline.good';

  return {
    level,
    headlineKey,
    metrics: {
      turns,
      contextPercent,
      cacheHitRate,
      thinkingShare,
      recentTurnDelta
    },
    tips: tips.slice(0, 2)
  };
}

export function analyzeSessionUsage({ calls, toolContext = null, contextSummary = null }) {
  const inputTokens = sum(calls, 'inputTokens');
  const cacheReadTokens = sum(calls, 'cacheReadTokens');
  const outputTokens = sum(calls, 'outputTokens');
  const usageStats = {
    inputTokens,
    callCount: calls.length || null,
    totalTokens: [inputTokens, cacheReadTokens, outputTokens].every(Number.isFinite)
      ? inputTokens + cacheReadTokens + outputTokens
      : null
  };

  const ordered = [...calls].sort((a, b) => a.stepIndex - b.stepIndex);
  const byTurn = new Map();
  for (const call of ordered) {
    if (!call.turnNumber) continue;
    if (!byTurn.has(call.turnNumber)) byTurn.set(call.turnNumber, []);
    byTurn.get(call.turnNumber).push(call);
  }
  const allTurns = [...byTurn.keys()];
  const recent = allTurns.slice(-RECENT_TURNS);
  const signals = new Map(recent.map((turn) => [turn, []]));

  for (let i = 1; i < ordered.length; i++) {
    const previous = ordered[i - 1];
    const call = ordered[i];
    const roundSignals = signals.get(call.turnNumber);
    if (!roundSignals || !previous.modelKey || !call.modelKey) continue;
    const familyChanged = previous.modelKey !== call.modelKey;
    const effortChanged = !familyChanged
      && Boolean(previous.modelVariantKey && call.modelVariantKey && previous.modelVariantKey !== call.modelVariantKey);
    if (!familyChanged && !effortChanged) continue;
    const before = promptTokens(previous);
    const after = promptTokens(call);
    // Avoid comparing a new or substantially different prompt to a warm one.
    if (!before || !after || after / before < 0.75 || after / before > 1.25) continue;
    const beforePercent = previous.cacheReadTokens / before * 100;
    const afterPercent = call.cacheReadTokens / after * 100;
    const extraInputTokens = call.inputTokens - previous.inputTokens;
    if (beforePercent - afterPercent < MIN_CACHE_DROP || extraInputTokens < MIN_EXTRA_INPUT) continue;
    const signal = {
      kind: effortChanged ? 'effort-cache-drop' : 'cache-drop',
      beforePercent: Math.round(beforePercent),
      afterPercent: Math.round(afterPercent),
      extraInputTokens
    };
    const existing = roundSignals.findIndex((item) => item.kind === signal.kind);
    if (existing < 0) roundSignals.push(signal);
    else if (roundSignals[existing].extraInputTokens < extraInputTokens) roundSignals[existing] = signal;
  }

  const lastThree = recent.slice(-3).map((turn) => byTurn.get(turn));
  if (lastThree.length === 3) {
    const lastCalls = lastThree.map((round) => round.at(-1));
    const representative = lastCalls.at(-1);
    const inputs = lastThree.map((round) => sum(round, 'inputTokens'));
    const consecutive = lastCalls.every((call, i) => call.turnNumber === representative.turnNumber - 2 + i);
    if (consecutive && lastCalls.every((call) => call.contextTokens >= (call.contextLimit ?? LONG_CONTEXT_DEFAULT))
      && inputs.every((value) => value !== null && value >= MIN_LONG_CONTEXT_INPUT)) {
      signals.get(representative.turnNumber).push({
        kind: 'long-context', turns: 3, contextTokens: representative.contextTokens,
        inputTokens: inputs.reduce((total, value) => total + value, 0)
      });
    }
  }

  for (const turn of recent) {
    const round = byTurn.get(turn);
    const roundSignals = signals.get(turn);
    const roundInput = sum(round, 'inputTokens');
    const triggeredManyCalls = round.length >= MIN_DENSE_CALLS && roundInput >= MIN_DENSE_INPUT;
    if (triggeredManyCalls) {
      roundSignals.push({ kind: 'many-calls', callCount: round.length, inputTokens: roundInput });
    }

    const tools = toolContext?.turns?.[turn] || [];
    const tokens = tools.reduce((total, tool) => total + tool.tokens, 0);
    if (tokens >= MIN_TOOL_TOKENS && tokens >= toolContext.usedTokens * 0.2) {
      const largest = tools.reduce((a, b) => a.tokens >= b.tokens ? a : b);
      roundSignals.push({ kind: 'large-tool-output', tokens, toolName: largest.name });
    }

    // 思考消耗偏高：按轮统计 thinkingTokens，从第 1 轮即可提醒
    const roundThinking = sumPositive(round, 'thinkingTokens');
    const roundOutput = sumPositive(round, 'outputTokens');
    if (roundThinking !== null && roundThinking > 0) {
      const sharePercent = Math.round((roundThinking / Math.max(1, roundThinking + (roundOutput ?? 0))) * 100);
      const latestEffort = round.findLast((c) => c.thinkingEffort)?.thinkingEffort || null;
      const isHighEffort = latestEffort === 'high' || latestEffort === 'xhigh';
      if ((roundThinking >= MIN_HEAVY_THINKING && sharePercent >= 65)
        || (isHighEffort && roundThinking >= MIN_HIGH_EFFORT_THINKING && sharePercent >= 75)) {
        roundSignals.push({
          kind: 'heavy-thinking',
          thinkingTokens: roundThinking,
          sharePercent,
          effort: latestEffort
        });
      }
    }

    // 单轮上下文陡增：相比上一轮净增 >= 35K，提早预警避免静默膨胀
    const turnPos = allTurns.indexOf(turn);
    if (turnPos > 0) {
      const prevRound = byTurn.get(allTurns[turnPos - 1]);
      const prevCtx = prevRound?.at(-1)?.contextTokens;
      const curCtx = round.at(-1)?.contextTokens;
      const hasLongContext = roundSignals.some((s) => s.kind === 'long-context');
      if (!hasLongContext && Number.isFinite(prevCtx) && Number.isFinite(curCtx)) {
        const deltaTokens = curCtx - prevCtx;
        if (deltaTokens >= MIN_CONTEXT_SURGE) {
          roundSignals.push({ kind: 'context-surge', deltaTokens, contextTokens: curCtx });
        }
      }
    }

    // 探索发散 / 重复调用预警（防漂移）
    if (!triggeredManyCalls) {
      const toolFreq = new Map();
      let totalToolCalls = 0;
      for (const call of round) {
        if (!Array.isArray(call.toolNames)) continue;
        for (const name of call.toolNames) {
          if (!name || META_STATUS_TOOLS.has(name)) continue;
          totalToolCalls += 1;
          toolFreq.set(name, (toolFreq.get(name) || 0) + 1);
        }
      }
      if (totalToolCalls > 0) {
        let topTool = '';
        let topCount = 0;
        for (const [name, count] of toolFreq.entries()) {
          if (count > topCount) {
            topTool = name;
            topCount = count;
          }
        }
        if (totalToolCalls >= MIN_DRIFT_TOOL_CALLS || topCount >= MIN_DRIFT_REPEAT_TOOL) {
          roundSignals.push({
            kind: 'drift-risk',
            callCount: totalToolCalls,
            toolName: topTool,
            repeatCount: topCount
          });
        }
      }
    }
  }

  const findings = recent.slice().reverse()
    .filter((turn) => signals.get(turn).length > 0)
    .map((turn) => ({ turnNumber: turn, signals: signals.get(turn) }));
  const recentCalls = recent.flatMap((turn) => byTurn.get(turn));
  const incomplete = recent.length < 3 || !toolContext || recentCalls.some((call) =>
    !promptTokens(call) || !call.modelKey || !Number.isFinite(call.contextTokens));
  const guidance = buildRealtimeGuidance({ ordered, byTurn, recent, findings, contextSummary });

  return {
    usageStats,
    diagnostics: {
      findings,
      status: findings.length ? 'attention' : incomplete ? 'limited' : 'clear',
      guidance
    }
  };
}
