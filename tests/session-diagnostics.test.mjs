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

test('flags effort-only cache drop, heavy thinking, context surge, drift risk, and builds early realtime guidance', () => {
  const early = analyzeSessionUsage({
    calls: [
      call(1, 1, { modelKey: 'gemini-4-neon', modelVariantKey: 'gemini-4-neon:medium', thinkingTokens: 500, contextTokens: 20_000 }),
      call(2, 2, { modelKey: 'gemini-4-neon', modelVariantKey: 'gemini-4-neon:medium', thinkingTokens: 600, contextTokens: 26_000 })
    ],
    contextSummary: { usedTokens: 26_000, softBudgetTokens: 256_000, warnPercent: 80, cacheHitRate: 92, thinkingTokens: 1100, outputTokens: 2000, turnCount: 2 }
  });
  assert.equal(early.diagnostics.guidance.level, 'good');
  assert.equal(early.diagnostics.guidance.tips[0].kind, 'early-healthy');
  assert.equal(early.diagnostics.guidance.metrics.recentTurnDelta, 6_000);

  const flagged = analyzeSessionUsage({
    calls: [
      call(1, 1, { modelKey: 'gemini-4-neon', modelVariantKey: 'gemini-4-neon:medium', inputTokens: 5_000, cacheReadTokens: 45_000, contextTokens: 50_000 }),
      call(2, 2, {
        modelKey: 'gemini-4-neon',
        modelVariantKey: 'gemini-4-neon:high',
        thinkingEffort: 'high',
        inputTokens: 30_000,
        cacheReadTokens: 20_000,
        outputTokens: 1_000,
        thinkingTokens: 5_000,
        contextTokens: 90_000,
        toolNames: ['read_file', 'read_file', 'read_file', 'read_file', 'read_file']
      })
    ]
  });
  assert.deepEqual(
    flagged.diagnostics.findings[0].signals.map((s) => s.kind),
    ['effort-cache-drop', 'heavy-thinking', 'context-surge', 'drift-risk']
  );
  assert.equal(flagged.diagnostics.guidance.level, 'action');

  // 元状态/进度工具不应触发 drift-risk 误报
  const metaOnly = analyzeSessionUsage({
    calls: [
      call(1, 1, {
        toolNames: [
          'report_progress', 'report_progress', 'report_progress', 'report_progress', 'report_progress',
          'update_focus', 'update_steps', 'update_steps', 'read_file'
        ]
      })
    ]
  });
  assert.equal(metaOnly.diagnostics.findings.length, 0);
});
