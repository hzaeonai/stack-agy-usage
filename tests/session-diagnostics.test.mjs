import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSessionUsage } from '../plugin/server/session-diagnostics.mjs';

function call(turn, step, overrides = {}) {
  return {
    turnNumber: turn, stepIndex: step, modelKey: 'model-a', inputTokens: 5_000,
    cacheReadTokens: 95_000, outputTokens: 1_000, contextTokens: 101_000, ...overrides
  };
}

test('flags a measured cache drop after a model change, not a healthy switch or missing metric', () => {
  const before = call(1, 1);
  const after = call(2, 3, { modelKey: 'model-b', inputTokens: 55_000, cacheReadTokens: 45_000 });
  const flags = (calls) => analyzeSessionUsage({ calls }).diagnostics;
  assert.deepEqual(flags([before, after]).findings[0].signals[0], {
    kind: 'cache-drop', beforePercent: 95, afterPercent: 45, extraInputTokens: 50_000
  });
  assert.equal(flags([before, { ...after, inputTokens: 6_000, cacheReadTokens: 94_000 }]).findings.length, 0);
  assert.equal(flags([before, { ...after, modelKey: 'model-a' }]).findings.length, 0);
  assert.equal(flags([before, { ...after, cacheReadTokens: null }]).findings.length, 0);
  assert.equal(flags([before, { ...after, cacheReadTokens: null }]).status, 'limited');
  assert.equal(flags([before, { ...after, inputTokens: 1_000_000 }]).findings.length, 0);
  assert.equal(flags([before, { ...after, cacheReadTokens: 0, inputTokens: 100_000 }]).findings.length, 1);
});

test('groups overlapping tool, long context, and call-count signals by round', () => {
  const calls = [1, 2, 3].flatMap((turn) => Array.from({ length: 8 }, (_, n) =>
    call(turn, turn * 10 + n, { inputTokens: 60_000, cacheReadTokens: 90_000, contextTokens: 151_000 })));
  const result = analyzeSessionUsage({
    calls, toolContext: { usedTokens: 151_000, turns: { 3: [{ name: 'run_command', tokens: 39_000 }] } }
  });
  assert.deepEqual(result.diagnostics.findings[0].signals.map((s) => s.kind),
    ['long-context', 'many-calls', 'large-tool-output']);
  assert.equal(result.diagnostics.findings[0].turnNumber, 3);
  assert.equal(result.usageStats.callCount, 24);
  assert.equal(result.usageStats.totalTokens, 24 * 151_000);
  assert.equal(result.usageStats.inputTokens, 24 * 60_000);
});

test('healthy long sessions and estimated tool splits do not trigger alarms', () => {
  const calls = [1, 2, 3].map((turn) => call(turn, turn * 2, { contextTokens: 180_000 }));
  assert.deepEqual(analyzeSessionUsage({ calls }).diagnostics.findings, []);
  assert.equal(analyzeSessionUsage({ calls }).diagnostics.status, 'limited');
  assert.equal(analyzeSessionUsage({ calls, toolContext: { usedTokens: 180_000, turns: {} } }).diagnostics.status, 'clear');
  assert.equal(analyzeSessionUsage({ calls: [] }).usageStats.totalTokens, null);
  assert.equal(analyzeSessionUsage({ calls: [call(1, 2, { outputTokens: null })] }).usageStats.totalTokens, null);
  assert.equal(analyzeSessionUsage({ calls: [call(1, 2, { cacheReadTokens: null })] }).usageStats.inputTokens, 5_000);
});

test('only shows actionable rounds in the latest window and uses each round budget', () => {
  const calls = Array.from({ length: 8 }, (_, n) => call(n + 1, n * 2, {
    inputTokens: 25_000, outputTokens: 1_000,
    contextTokens: n < 5 ? 101_000 : 75_000, contextLimit: 100_000
  }));
  const result = analyzeSessionUsage({
    calls, toolContext: { usedTokens: 75_000, turns: { 2: [{ name: 'read_file', tokens: 55_000 }] } }
  });
  assert.deepEqual(result.diagnostics.findings, []);
});
