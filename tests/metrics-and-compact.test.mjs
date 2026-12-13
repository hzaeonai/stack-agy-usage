import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDecodeSpeed,
  computePercentile,
  estimatePostCompactContext,
  extractPrimaryCommand,
  extractSkillName,
  extractWorkspaceLabel
} from '../plugin/server/metrics-utils.mjs';
import {
  evaluateAutoCompactGuard,
  inspectQueuedItemIsCompact
} from '../plugin/sidecars/usage_capsule/compact-guard.mjs';

test('computeDecodeSpeed excludes TTFT and filters short steps and buffered bursts', () => {
  const normal = computeDecodeSpeed({ outputTokens: 200, ttftSec: 2.0, streamingSec: 2.5 });
  assert.equal(normal.speed, 80);
  assert.equal(normal.e2eSpeed, 44.4);
  assert.equal(normal.validForWeighted, true);

  const shortTok = computeDecodeSpeed({ outputTokens: 30, ttftSec: 0.5, streamingSec: 1.0 });
  assert.equal(shortTok.speed, null);
  assert.equal(shortTok.skipReason, 'short_step');

  const shortStream = computeDecodeSpeed({ outputTokens: 100, ttftSec: 0.5, streamingSec: 0.2 });
  assert.equal(shortStream.speed, null);
  assert.equal(shortStream.skipReason, 'short_step');

  const burst = computeDecodeSpeed({ outputTokens: 5000, ttftSec: 0.5, streamingSec: 1.0 });
  assert.equal(burst.speed, null);
  assert.equal(burst.skipReason, 'buffered_burst');
});

test('computePercentile, command, skill, workspace and post-compact helpers work accurately', () => {
  assert.equal(computePercentile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(computePercentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 20], 0.95), 20);
  assert.equal(extractPrimaryCommand('NODE_ENV=test sudo /usr/bin/git status | head -n 5'), 'git');
  assert.equal(extractSkillName('/Users/me/.agents/skills/stack-ppt-studio/SKILL.md'), 'stack-ppt-studio');
  assert.equal(extractWorkspaceLabel('["file:///Users/whizzy/Documents/stack-agy-usage/"]'), 'stack-agy-usage');

  const est = estimatePostCompactContext({
    firstGenCtx: 18_000,
    maxContext: 256_000,
    prevUsedContext: 190_000,
    summaryTokens: 3_500,
    extraTokens: 500
  });
  assert.equal(est, 22_000);
});

test('auto-compact guard enforces queued, running, subagent, SQLite completion and cooldown checks', () => {
  assert.equal(inspectQueuedItemIsCompact('/compact'), true);
  assert.equal(
    inspectQueuedItemIsCompact({
      items: [{ chunk: { case: 'item', value: { scopeItem: { case: 'slashCommand', value: { info: { name: 'compact' } } } } } }]
    }),
    true
  );
  assert.equal(inspectQueuedItemIsCompact('hello world'), false);

  const baseCtx = {
    conversationId: 'conv-1',
    contextPct: 86,
    compacted: false,
    hasPendingCompact: false,
    completedCompactCount: 1,
    requestCount: 12
  };
  const baseCtrl = {
    isRunning: false,
    queuedCount: 0,
    hasQueuedCompact: false,
    hasActiveBackgroundWork: false
  };

  assert.equal(evaluateAutoCompactGuard({ threshold: 80, context: baseCtx, control: baseCtrl }).allow, true);
  assert.equal(
    evaluateAutoCompactGuard({ threshold: 80, context: baseCtx, control: { ...baseCtrl, hasQueuedCompact: true } }).reason,
    'queued-compact-exists'
  );
  assert.equal(
    evaluateAutoCompactGuard({ threshold: 80, context: baseCtx, control: { ...baseCtrl, hasActiveBackgroundWork: true } }).reason,
    'background-work-active'
  );
  assert.equal(
    evaluateAutoCompactGuard({
      threshold: 80,
      context: baseCtx,
      control: baseCtrl,
      prevRecord: { at: Date.now() - 120_000, completedCompactCount: 1, reqCount: 10 }
    }).reason,
    'awaiting-previous-compact-completion'
  );
  assert.equal(
    evaluateAutoCompactGuard({
      threshold: 80,
      context: { ...baseCtx, completedCompactCount: 2 },
      control: baseCtrl,
      prevRecord: { at: Date.now() - 10_000, completedCompactCount: 1, reqCount: 10 }
    }).reason,
    'cooldown'
  );
  assert.equal(
    evaluateAutoCompactGuard({
      threshold: 80,
      context: { ...baseCtx, completedCompactCount: 2 },
      control: baseCtrl,
      prevRecord: { at: Date.now() - 120_000, completedCompactCount: 1, reqCount: 10 }
    }).allow,
    true
  );
});
