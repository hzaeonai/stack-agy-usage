import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCallCost, getModelDisplayLabel, normalizeModelKey } from '../plugin/server/pricing.mjs';

test('normalizeModelKey resolves placeholders and custom aliases', () => {
  assert.equal(normalizeModelKey('model_placeholder_m532'), 'gemini-4-neon');
  assert.equal(normalizeModelKey('Gemini 4 Hydrogen (High)'), 'gemini-4-hydrogen');
  assert.equal(normalizeModelKey('my-custom-id', { 'my-custom-id': 'Claude Opus 5.5' }), 'claude-opus-5-5');
});

test('calculateCallCost computes cost and cache savings with custom override', () => {
  const res = calculateCallCost({
    model: 'gemini-4-neon',
    date: '2026-12-07',
    inputTokens: 1_000_000,
    cacheReadTokens: 1_000_000,
    outputTokens: 100_000
  });
  assert.equal(res.isPriced, true);
  // 3.00 + 0.15 + 1.50 = 4.65
  assert.equal(res.costUSD, 4.65);
  // cache saved = 1M * (3.00 - 0.15) = 2.85
  assert.equal(res.savedByCacheUSD, 2.85);

  const customRes = calculateCallCost(
    {
      model: 'future-model-x',
      inputTokens: 500_000,
      cacheReadTokens: 500_000,
      outputTokens: 500_000
    },
    {
      customPricing: {
        'future-model-x': {
          displayName: 'Future X',
          inputPerMillion: 2.0,
          outputPerMillion: 8.0,
          cacheReadPerMillion: 0.2
        }
      }
    }
  );
  assert.equal(customRes.isPriced, true);
  assert.equal(customRes.costUSD, 5.1);
  assert.equal(getModelDisplayLabel('future-model-x', {}, { 'future-model-x': { displayName: 'Future X' } }), 'Future X');
});
