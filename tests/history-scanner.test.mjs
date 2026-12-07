import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearScannerCaches, scanUsageHistory } from '../plugin/server/history-scanner.mjs';

test('scanUsageHistory aggregates desktop and cli transcripts with deduplication and filters', () => {
  clearScannerCaches();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-usage-scan-'));
  try {
    const desktopRoot = path.join(tmpRoot, 'desktop');
    const cliRoot = path.join(tmpRoot, 'cli');
    const dConvDir = path.join(desktopRoot, 'brain', '11111111-1111-1111-1111-111111111111', '.system_generated', 'logs');
    const cConvDir = path.join(cliRoot, 'brain', '22222222-2222-2222-2222-222222222222');
    fs.mkdirSync(dConvDir, { recursive: true });
    fs.mkdirSync(cConvDir, { recursive: true });

    const now = new Date('2026-12-07T08:00:00Z');
    const yesterday = new Date('2026-12-06T08:00:00Z');

    fs.writeFileSync(
      path.join(dConvDir, 'transcript.jsonl'),
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: yesterday.toISOString() }),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: new Date(yesterday.getTime() + 10_000).toISOString(),
          model: 'gemini-4-neon-high',
          input_tokens: 1000,
          cache_read_tokens: 9000,
          output_tokens: 500,
          response_id: 'resp_shared_1'
        }),
        // 相同 response_id 重复行，只保留不翻倍
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: new Date(yesterday.getTime() + 10_000).toISOString(),
          model: 'gemini-4-neon-high',
          input_tokens: 1000,
          cache_read_tokens: 9000,
          output_tokens: 500,
          response_id: 'resp_shared_1'
        })
      ].join('\n'),
      'utf8'
    );

    fs.writeFileSync(
      path.join(cConvDir, 'transcript.jsonl'),
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: now.toISOString() }),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: new Date(now.getTime() + 5_000).toISOString(),
          model: 'gemini-3.8-flash-tiered',
          input_tokens: 2000,
          cache_read_tokens: 3000,
          output_tokens: 1000
        })
      ].join('\n'),
      'utf8'
    );

    const allRes = scanUsageHistory({
      desktopRoot,
      cliRoot,
      nowMs: now.getTime(),
      settings: { includeCli: true }
    });

    assert.equal(allRes.summaryCards.totalTokens, 10500 + 6000);
    assert.equal(allRes.summaryCards.longestStreakDays, 2);
    assert.equal(allRes.summaryCards.currentStreakDays, 2);
    assert.equal(allRes.byModel.length, 2);
    assert.equal(allRes.periods.today.tokens, 6000);
    assert.equal(allRes.monthlyTrend.hourlyPulse.length, 24);
    const todayHour = new Date(now.getTime() + 5_000).getHours();
    assert.equal(allRes.monthlyTrend.hourlyPulse[todayHour].tokens, 6000);
    assert.equal(allRes.monthlyTrend.hourlyPulse[todayHour].requests, 1);
    assert.equal(allRes.monthlyTrend.hourlyPulse[todayHour].models.length, 1);
    const lastDaily = allRes.monthlyTrend.dailyPulse[allRes.monthlyTrend.dailyPulse.length - 1];
    assert.equal(lastDaily.models.length, 1);
    assert.equal(lastDaily.models[0].tokens, 6000);
    assert.equal(allRes.heatmap[lastDaily.date]._modelStats, undefined);

    const desktopOnly = scanUsageHistory({
      desktopRoot,
      cliRoot,
      source: 'desktop',
      nowMs: now.getTime(),
      settings: { includeCli: true }
    });
    assert.equal(desktopOnly.summaryCards.totalTokens, 10500);

    // 验证磁盘增量账本缓存落盘与冷启动复用
    let savedLedger = null;
    const mockStore = {
      loadLedgerCache: () => savedLedger,
      saveLedgerCache: (obj) => { savedLedger = obj; }
    };
    clearScannerCaches();
    scanUsageHistory({ desktopRoot, cliRoot, nowMs: now.getTime(), settings: { includeCli: true }, store: mockStore });
    assert.equal(savedLedger?.version, 2);
    assert.equal(Object.keys(savedLedger.files).length, 2);

    // 清空内存后从磁盘账本预热，且无变更时不重复写盘
    let writeCount = 0;
    const warmStore = {
      loadLedgerCache: () => savedLedger,
      saveLedgerCache: () => { writeCount += 1; }
    };
    clearScannerCaches();
    const resFromLedger = scanUsageHistory({ desktopRoot, cliRoot, nowMs: now.getTime(), settings: { includeCli: true }, store: warmStore });
    assert.equal(writeCount, 0);
    assert.equal(resFromLedger.summaryCards.totalTokens, 10500 + 6000);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
