import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getSessionSnapshot, getActiveSessionHint, clearSessionCaches } from '../plugin/server/session-collector.mjs';

test('getSessionSnapshot tracks multiple models, switch count, and per-turn model switches', async () => {
  clearSessionCaches();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-usage-session-test-'));
  const desktopRoot = path.join(tmpRoot, 'desktop');
  const cliRoot = path.join(tmpRoot, 'cli');
  const cid = '11111111-2222-3333-4444-555555555555';
  const logsDir = path.join(desktopRoot, 'brain', cid, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });

  const events = [
    {
      type: 'USER_INPUT',
      step_index: 0,
      created_at: '2026-12-07T01:00:00Z',
      content: [{ text: '第一轮提问' }]
    },
    {
      type: 'PLANNER_RESPONSE',
      step_index: 1,
      created_at: '2026-12-07T01:00:05Z',
      response_id: 'r1',
      model: 'Gemini 4 Neon (High)',
      input_tokens: 10000,
      cache_read_tokens: 0,
      output_tokens: 200,
      thinking_tokens: 50
    },
    {
      type: 'USER_INPUT',
      step_index: 2,
      created_at: '2026-12-07T01:01:00Z',
      content: [{ text: '第二轮切换模型' }]
    },
    {
      type: 'PLANNER_RESPONSE',
      step_index: 3,
      created_at: '2026-12-07T01:01:05Z',
      response_id: 'r2',
      model: 'Gemini 4 Hydrogen (High)',
      input_tokens: 12000,
      cache_read_tokens: 0,
      output_tokens: 300,
      thinking_tokens: 30
    },
    {
      type: 'PLANNER_RESPONSE',
      step_index: 4,
      created_at: '2026-12-07T01:01:10Z',
      response_id: 'r3',
      model: 'Gemini 4 Neon (High)',
      input_tokens: 13000,
      cache_read_tokens: 0,
      output_tokens: 150,
      thinking_tokens: 20
    }
  ];

  fs.writeFileSync(
    path.join(logsDir, 'transcript.jsonl'),
    events.map((e) => JSON.stringify(e)).join('\n'),
    'utf8'
  );

  const mockStore = {
    getActiveSession: () => ({ conversationId: cid, modelName: 'Gemini 4 Neon (High)', updatedAtMs: Date.now() })
  };

  try {
    const snap = await getSessionSnapshot({
      store: mockStore,
      settings: {},
      lsOptions: { _callRpc: async (method) => method === 'GetCascadeTrajectoryGeneratorMetadata' ? {
        generatorMetadata: [
          { stepIndices: [1], chatModel: { usage: { inputTokens: 10000, cacheReadTokens: 0, outputTokens: 200 } } },
          { stepIndices: [4], chatModel: { usage: { responseId: 'r3', inputTokens: 13000, cacheReadTokens: 0, outputTokens: 150 } } },
          { stepIndices: [5], chatModel: {
            modelLabel: 'Gemini 4 Neon (High)',
            usage: { responseId: 'r4', inputTokens: 500, cacheReadTokens: 100, outputTokens: 50 }
          } }
        ]
      } : {} },
      fsOptions: { homeDir: tmpRoot, desktopRoot, cliRoot }
    });

    assert.equal(snap.ok, true);
    assert.equal(snap.conversationId, cid);
    assert.equal(snap.activeConversationId, cid);
    assert.equal(snap.modelLabel, 'Gemini 4 Neon (High)');
    assert.equal(snap.modelEffort, 'High');
    assert.equal(snap.modelSwitchCount, 2);
    assert.equal(snap.familySwitchCount, 2);
    assert.equal(snap.effortSwitchCount, 0);
    assert.equal(snap.modelsUsed.length, 2);
    assert.equal(snap.modelsUsed[0].modelLabel, 'Gemini 4 Neon (High)');
    assert.equal(snap.modelsUsed[0].callCount, 3);
    assert.equal(snap.modelsUsed[1].modelLabel, 'Gemini 4 Hydrogen (High)');
    assert.equal(snap.modelsUsed[1].callCount, 1);

    // recentTurns 为倒序，第 2 轮在下标 0
    const turn2 = snap.recentTurns[0];
    assert.equal(turn2.turnNumber, 2);
    assert.equal(turn2.switchedFrom, 'Gemini 4 Neon (High)');
    assert.equal(turn2.switchKind, 'model');
    assert.equal(turn2.models.length, 2);
    assert.deepEqual(snap.usageStats, { callCount: 4, inputTokens: 35_500, totalTokens: 36_300 });
    assert.equal(snap.diagnostics.status, 'limited');
    assert.equal(snap.diagnostics.guidance.metrics.turns, 2);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('getSessionSnapshot extracts thinking effort from placeholder model IDs and tracks effort-only switches', async () => {
  clearSessionCaches();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-usage-effort-test-'));
  const desktopRoot = path.join(tmpRoot, 'desktop');
  const cliRoot = path.join(tmpRoot, 'cli');
  const cid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const logsDir = path.join(desktopRoot, 'brain', cid, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });

  const events = [
    { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-07T02:00:00Z', content: [{ text: '第一轮 Medium' }] },
    {
      type: 'PLANNER_RESPONSE',
      step_index: 1,
      created_at: '2026-12-07T02:00:05Z',
      response_id: 'e1',
      model: 'model_placeholder_m533',
      input_tokens: 5000,
      cache_read_tokens: 45000,
      output_tokens: 400,
      thinking_tokens: 800
    },
    { type: 'USER_INPUT', step_index: 2, created_at: '2026-12-07T02:01:00Z', content: [{ text: '第二轮调高思考强度' }] },
    {
      type: 'PLANNER_RESPONSE',
      step_index: 3,
      created_at: '2026-12-07T02:01:05Z',
      response_id: 'e2',
      model: 'model_placeholder_m532',
      input_tokens: 30000,
      cache_read_tokens: 20000,
      output_tokens: 500,
      thinking_tokens: 6500
    }
  ];

  fs.writeFileSync(path.join(logsDir, 'transcript.jsonl'), events.map((e) => JSON.stringify(e)).join('\n'), 'utf8');
  const mockStore = {
    getActiveSession: () => ({ conversationId: cid, modelName: 'model_placeholder_m532', updatedAtMs: Date.now() })
  };

  try {
    const snap = await getSessionSnapshot({
      store: mockStore,
      settings: {},
      lsOptions: { _callRpc: async () => ({}) },
      fsOptions: { homeDir: tmpRoot, desktopRoot, cliRoot }
    });

    assert.equal(snap.modelLabel, 'Gemini 4 Neon (High)');
    assert.equal(snap.modelEffort, 'High');
    assert.equal(snap.familySwitchCount, 0);
    assert.equal(snap.effortSwitchCount, 1);
    assert.equal(snap.recentTurns[0].switchKind, 'effort');
    assert.equal(snap.recentTurns[0].switchedFrom, 'Gemini 4 Neon (Medium)');
    const kinds = snap.diagnostics.findings[0].signals.map((s) => s.kind);
    assert.ok(kinds.includes('effort-cache-drop'));
    assert.ok(kinds.includes('heavy-thinking'));

    const hint = await getActiveSessionHint({
      store: mockStore,
      lsOptions: { _callRpc: async () => ({}) },
      fsOptions: { homeDir: tmpRoot, desktopRoot, cliRoot }
    });
    assert.equal(hint.activeConversationId, cid);
    assert.ok(hint.updatedAtMs > 0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
