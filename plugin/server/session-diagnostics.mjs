const RECENT_TURNS = 5;
const LONG_CONTEXT_DEFAULT = 150_000;
const MIN_CACHE_DROP = 25;
const MIN_EXTRA_INPUT = 20_000;
const MIN_LONG_CONTEXT_INPUT = 50_000;
const MIN_DENSE_CALLS = 8;
const MIN_DENSE_INPUT = 50_000;
const MIN_TOOL_TOKENS = 15_000;

function sum(calls, key) {
  return calls.length && calls.every((call) => Number.isFinite(call[key]))
    ? calls.reduce((total, call) => total + call[key], 0)
    : null;
}

function promptTokens(call) {
  return Number.isFinite(call?.inputTokens) && Number.isFinite(call.cacheReadTokens)
    ? call.inputTokens + call.cacheReadTokens
    : null;
}

export function analyzeSessionUsage({ calls, toolContext = null }) {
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
  const recent = [...byTurn.keys()].slice(-RECENT_TURNS);
  const signals = new Map(recent.map((turn) => [turn, []]));

  for (let i = 1; i < ordered.length; i++) {
    const previous = ordered[i - 1];
    const call = ordered[i];
    const roundSignals = signals.get(call.turnNumber);
    if (!roundSignals || !previous.modelKey || !call.modelKey || previous.modelKey === call.modelKey) continue;
    const before = promptTokens(previous);
    const after = promptTokens(call);
    // Avoid comparing a new or substantially different prompt to a warm one.
    if (!before || !after || after / before < 0.75 || after / before > 1.25) continue;
    const beforePercent = previous.cacheReadTokens / before * 100;
    const afterPercent = call.cacheReadTokens / after * 100;
    const extraInputTokens = call.inputTokens - previous.inputTokens;
    if (beforePercent - afterPercent < MIN_CACHE_DROP || extraInputTokens < MIN_EXTRA_INPUT) continue;
    const signal = {
      kind: 'cache-drop', beforePercent: Math.round(beforePercent),
      afterPercent: Math.round(afterPercent), extraInputTokens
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
    const roundInput = sum(round, 'inputTokens');
    if (round.length >= MIN_DENSE_CALLS && roundInput >= MIN_DENSE_INPUT) {
      signals.get(turn).push({ kind: 'many-calls', callCount: round.length, inputTokens: roundInput });
    }
    const tools = toolContext?.turns?.[turn] || [];
    const tokens = tools.reduce((total, tool) => total + tool.tokens, 0);
    if (tokens >= MIN_TOOL_TOKENS && tokens >= toolContext.usedTokens * 0.2) {
      const largest = tools.reduce((a, b) => a.tokens >= b.tokens ? a : b);
      signals.get(turn).push({ kind: 'large-tool-output', tokens, toolName: largest.name });
    }
  }

  const findings = recent.slice().reverse()
    .filter((turn) => signals.get(turn).length > 0)
    .map((turn) => ({ turnNumber: turn, signals: signals.get(turn) }));
  const recentCalls = recent.flatMap((turn) => byTurn.get(turn));
  const incomplete = recent.length < 3 || !toolContext || recentCalls.some((call) =>
    !promptTokens(call) || !call.modelKey || !Number.isFinite(call.contextTokens));
  return { usageStats, diagnostics: { findings, status: findings.length ? 'attention' : incomplete ? 'limited' : 'clear' } };
}
