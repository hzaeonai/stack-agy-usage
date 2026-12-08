import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAiDiagnosisCache,
  getLatestAiDiagnosis,
  runAiSessionDiagnosis,
  testAiConnection
} from '../plugin/server/ai-diagnostics.mjs';

test('runAiSessionDiagnosis calls OpenAI-compatible API, parses JSON, and caches per turn/step', async () => {
  clearAiDiagnosisCache();
  let fetchCount = 0;
  const fakeFetch = async (url, init) => {
    fetchCount += 1;
    assert.equal(url, 'https://api.deepseek.com/v1/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer sk-test');
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        choices: [
          {
            message: {
              content: '```json\n{"status":"watch","driftRisk":"medium","summary":"探索范围略广，建议收口","driftAssessment":"第3轮偏离了最初的按钮样式修复目标","actions":["先汇总已确认文件","限定只改 SettingsView.tsx"],"effortAdvice":"可将思考强度从 High 降到 Medium"}\n```'
            }
          }
        ]
      })
    };
  };

  const snap = {
    ok: true,
    conversationId: 'conv-1',
    title: 'UI 样式修复',
    modelLabel: 'Gemini 4 Neon (High)',
    modelEffort: 'High',
    turnCount: 3,
    stepCount: 12,
    inputTokens: 15000,
    outputTokens: 1200,
    thinkingTokens: 3200,
    cacheHitRate: 85,
    context: { usedTokens: 45000, softBudgetTokens: 256000, softPercent: 17.6 },
    recentTurns: [
      { turnNumber: 3, userPreview: '看看其他页面怎么写的', deltaTokens: 8000, tools: [{ name: 'read_file', count: 5 }] },
      { turnNumber: 1, userPreview: '修复设置页按钮对齐', deltaTokens: null, tools: [] }
    ],
    diagnostics: { findings: [] }
  };

  const aiConfig = {
    enabled: true,
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-test',
    model: 'deepseek-chat',
    timeoutSec: 15
  };

  const first = await runAiSessionDiagnosis({ snap, aiConfig, locale: 'zh-CN', fetchImpl: fakeFetch });
  assert.equal(first.ok, true);
  assert.equal(first.cached, false);
  assert.equal(first.diagnosis.status, 'watch');
  assert.equal(first.diagnosis.driftRisk, 'medium');
  assert.equal(first.diagnosis.actions.length, 2);
  assert.equal(fetchCount, 1);

  const second = await runAiSessionDiagnosis({ snap, aiConfig, locale: 'zh-CN', fetchImpl: fakeFetch });
  assert.equal(second.ok, true);
  assert.equal(second.cached, true);
  assert.equal(fetchCount, 1);

  const forced = await runAiSessionDiagnosis({ snap, aiConfig, locale: 'zh-CN', force: true, fetchImpl: fakeFetch });
  assert.equal(forced.cached, false);
  assert.equal(fetchCount, 2);
});

test('testAiConnection validates required key and handles healthy response', async () => {
  const missing = await testAiConnection({ provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat' });
  assert.equal(missing.ok, false);

  const okRes = await testAiConnection(
    { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'qwen2.5:7b' },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ choices: [{ message: { content: 'OK' } }] })
      })
    }
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.model, 'qwen2.5:7b');
});

test('thinkingEffort=off falls back gracefully when gateway rejects reasoning_effort and persists latest diagnosis', async () => {
  clearAiDiagnosisCache();
  let calls = 0;
  const fakeFetch = async (_url, init) => {
    calls += 1;
    const body = JSON.parse(init.body);
    if (calls === 1) {
      assert.equal(body.reasoning_effort, 'none');
      assert.equal(body.enable_thinking, false);
      return {
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ error: { message: 'Unknown parameter: reasoning_effort' } })
      };
    }
    assert.equal(body.reasoning_effort, undefined);
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        choices: [{ message: { content: '{"status":"good","driftRisk":"low","summary":"节奏正常","driftAssessment":"聚焦目标","actions":["继续推进"],"effortAdvice":""}' } }]
      })
    };
  };

  let savedCache = {};
  const fakeStore = {
    loadAiDiagCache: () => ({ ...savedCache }),
    saveAiDiagCache: (obj) => { savedCache = { ...obj }; },
    clearAiDiagCache: () => { savedCache = {}; }
  };

  const res = await runAiSessionDiagnosis({
    snap: { ok: true, conversationId: 'conv-persist', title: 'test', turnCount: 2, stepCount: 5, context: {} },
    aiConfig: { provider: 'custom', baseUrl: 'https://gw.example/v1', apiKey: 'k', model: 'DeepSeek-V4-Flash', thinkingEffort: 'off' },
    store: fakeStore,
    fetchImpl: fakeFetch
  });
  assert.equal(res.ok, true);
  assert.equal(calls, 2);

  // 清空内存缓存后仍可从 store 恢复最近一次诊断结果，避免刷新消失
  clearAiDiagnosisCache();
  const restored = getLatestAiDiagnosis('conv-persist', fakeStore);
  assert.equal(restored?.ok, true);
  assert.equal(restored?.diagnosis?.summary, '节奏正常');
});
