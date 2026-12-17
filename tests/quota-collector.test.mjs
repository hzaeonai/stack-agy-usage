import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuotaSnapshot, fetchQuotaSnapshot, resetQuotaCache } from '../plugin/server/quota-collector.mjs';

test('buildQuotaSnapshot parses plan and shared 5h/7d pools', () => {
  const snap = buildQuotaSnapshot({
    nowMs: Date.parse('2026-12-07T02:00:00Z'),
    userStatusRes: {
      userStatus: {
        email: 'dev@example.com',
        userTier: { id: 'google_ai_pro', name: 'Google AI Pro' },
        cascadeModelConfigData: {
          clientModelConfigs: [
            { modelId: 'gemini-4-neon', label: 'Gemini 4 Neon', maxTokens: 256000 }
          ]
        }
      }
    },
    quotaSummaryRes: {
      groups: [
        {
          groupId: 'gemini_main',
          displayName: 'Gemini 4 主力池',
          buckets: [
            { bucketId: '5h', window: '5h', remainingFraction: 0.82, resetTime: '2026-12-07T04:15:00Z' },
            { bucketId: '7d', window: '7d', remainingFraction: 0.65, resetTime: '2026-12-10T02:00:00Z' }
          ]
        }
      ]
    }
  });

  assert.equal(snap.ok, true);
  assert.equal(snap.plan.tierKey, 'pro');
  assert.equal(snap.plan.email, 'dev@example.com');
  assert.equal(snap.pools.length, 1);
  assert.equal(snap.pools[0].buckets[0].remainingPercent, 82);
  assert.equal(snap.pools[0].buckets[0].short, '5H');
  assert.equal(snap.pools[0].buckets[1].short, '7D');
});

test('fetchQuotaSnapshot enforces 15s TTL cache and 429 rate-limit backoff', async () => {
  resetQuotaCache();
  let calls = 0;
  const mockRpc = async (method) => {
    calls += 1;
    if (method === 'GetUserStatus') {
      return { userStatus: { email: 'u@example.com', userTier: { name: 'Free' } } };
    }
    return { groups: [{ groupId: 'g1', displayName: 'Pool', buckets: [{ bucketId: '5h', remainingFraction: 0.9 }] }] };
  };

  const t0 = 1_700_000_000_000;
  const r1 = await fetchQuotaSnapshot({ nowMs: t0, _callRpc: mockRpc });
  assert.equal(r1.ok, true);
  assert.equal(calls, 2);

  const r2 = await fetchQuotaSnapshot({ nowMs: t0 + 5000, _callRpc: mockRpc });
  assert.equal(r2.fromCache, true);
  assert.equal(calls, 2);

  // 触发 429 退避保护
  const r3 = await fetchQuotaSnapshot({
    nowMs: t0 + 20_000,
    _callRpc: async () => {
      const err = new Error('Too Many Requests');
      err.statusCode = 429;
      throw err;
    }
  });
  assert.equal(r3.fromCache, true);
  assert.equal(r3.ok, true);
});

test('buildQuotaSnapshot treats omitted remainingFraction with resetTime as 0% exhausted and fetch sends forceRefresh', async () => {
  resetQuotaCache();
  const snap = buildQuotaSnapshot({
    nowMs: Date.parse('2026-12-17T10:00:00Z'),
    quotaSummaryRes: {
      response: {
        groups: [
          {
            displayName: 'Gemini Models',
            buckets: [
              { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.09, resetTime: '2026-12-20T08:00:00Z' },
              { bucketId: 'gemini-5h', window: '5h', resetTime: '2026-12-17T10:39:00Z' }
            ]
          }
        ]
      }
    }
  });
  assert.equal(snap.pools[0].buckets[0].remainingPercent, 9);
  assert.equal(snap.pools[0].buckets[1].remainingPercent, 0);
  assert.equal(snap.pools[0].buckets[1].isExhausted, true);

  let seenQuotaBody = null;
  await fetchQuotaSnapshot({
    nowMs: 1_800_000_000_000,
    _callRpc: async (method, body) => {
      if (method === 'RetrieveUserQuotaSummary') seenQuotaBody = body;
      return {};
    }
  });
  assert.deepEqual(seenQuotaBody, { forceRefresh: true });
});
