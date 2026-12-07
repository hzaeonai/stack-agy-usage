import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getSessionSnapshot, clearSessionCaches } from '../plugin/server/session-collector.mjs';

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
      lsOptions: { homeDir: tmpRoot, daemonDir: path.join(tmpRoot, 'no-daemon') },
      fsOptions: { homeDir: tmpRoot, desktopRoot, cliRoot }
    });

    assert.equal(snap.ok, true);
    assert.equal(snap.conversationId, cid);
    assert.equal(snap.activeConversationId, cid);
    assert.equal(snap.modelSwitchCount, 2);
    assert.equal(snap.modelsUsed.length, 2);
    assert.equal(snap.modelsUsed[0].modelLabel, 'Gemini 4 Neon (High)');
    assert.equal(snap.modelsUsed[0].callCount, 2);
    assert.equal(snap.modelsUsed[1].modelLabel, 'Gemini 4 Hydrogen (High)');
    assert.equal(snap.modelsUsed[1].callCount, 1);

    // recentTurns 为倒序，第 2 轮在下标 0
    const turn2 = snap.recentTurns[0];
    assert.equal(turn2.turnNumber, 2);
    assert.equal(turn2.switchedFrom, 'Gemini 4 Neon (High)');
    assert.equal(turn2.models.length, 2);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
