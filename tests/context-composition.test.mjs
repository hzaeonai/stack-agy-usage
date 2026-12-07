import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContextComposition } from '../plugin/server/context-composition.mjs';

test('buildContextComposition maps official breakdown + transcript tool/turn indices without token loss', () => {
  const breakdown = [
    { label: 'System Prompt', tokens: 5000, children: [{ label: 'identity', tokens: 1000 }] },
    { label: 'Tools', tokens: 8000, children: [{ label: 'run_command', tokens: 4000 }] },
    { label: 'Skills', tokens: 3000, children: [{ label: 'skills', tokens: 3000 }] },
    { label: 'Rules', tokens: 1000, children: [{ label: 'user_rules', tokens: 1000 }] },
    {
      label: 'Chat Messages',
      tokens: 83000,
      children: [
        { label: '0: USER_INPUT', tokens: 2000 },
        { label: '1: PLANNER_RESPONSE', tokens: 3000 },
        { label: '2: GENERIC', tokens: 20000 },
        { label: '3: GENERIC', tokens: 40000 },
        { label: '4: USER_INPUT', tokens: 1000 },
        { label: '5: PLANNER_RESPONSE', tokens: 2000 },
        { label: '6: USER_INPUT', tokens: 500 },
        { label: '7: PLANNER_RESPONSE', tokens: 1500 },
        { label: '8: USER_INPUT', tokens: 1000 },
        { label: '9: PLANNER_RESPONSE', tokens: 2000 }
      ]
    }
  ];

  const events = [
    { step_index: 0, type: 'USER_INPUT', media: [{ mime_type: 'image/png' }] },
    { step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'read_file' }, { name: 'run_command' }] },
    { step_index: 2, type: 'GENERIC' },
    { step_index: 3, type: 'GENERIC' },
    { step_index: 4, type: 'USER_INPUT' },
    { step_index: 5, type: 'PLANNER_RESPONSE' },
    { step_index: 6, type: 'USER_INPUT' },
    { step_index: 7, type: 'PLANNER_RESPONSE' },
    { step_index: 8, type: 'USER_INPUT' },
    { step_index: 9, type: 'PLANNER_RESPONSE' }
  ];

  const comp = buildContextComposition({
    breakdown,
    events,
    usedTokens: 100000,
    maxTokens: 512000
  });

  assert.equal(comp.source, 'official');
  assert.equal(comp.usedTokens, 100000);
  assert.equal(comp.freeTokens, 412000);

  const byKey = Object.fromEntries(comp.categories.map((c) => [c.key, c.tokens]));
  assert.equal(byKey.system, 5000);
  assert.equal(byKey.tools, 8000);
  assert.equal(byKey.skills, 3000);
  assert.equal(byKey.rules, 1000);
  assert.equal(byKey.files, 2000 + 20000); // media step 0 + read_file step 2
  assert.equal(byKey.tool_results, 40000); // run_command step 3
  assert.equal(byKey.chat, 21000); // turns (11000) + residual (10000)
  assert.equal(byKey.free, 412000);

  const catSum = comp.categories.reduce((s, c) => s + c.tokens, 0);
  assert.equal(catSum, 512000);
  assert.equal(comp.turnToolsByNumber[1][0].name, 'run_command');
  assert.equal(comp.turnToolsByNumber[1][0].tokens, 40000);
  assert.equal(comp.turnToolsByNumber[1][1].name, 'read_file');
  assert.equal(comp.turnToolsByNumber[1][1].tokens, 20000);
});
