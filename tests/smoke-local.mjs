import os from 'node:os';
import path from 'node:path';
import { createStore } from '../plugin/server/store.mjs';
import { scanUsageHistory } from '../plugin/server/history-scanner.mjs';
import { getSessionSnapshot } from '../plugin/server/session-collector.mjs';
import { fetchQuotaSnapshot } from '../plugin/server/quota-collector.mjs';

async function main() {
  const tmpData = path.join(os.tmpdir(), `agy-usage-smoke-${Date.now()}`);
  const store = createStore(tmpData);
  const settings = store.loadSettings();

  const quota = await fetchQuotaSnapshot({ settings }).catch((err) => ({ ok: false, error: err.message }));
  const overview = scanUsageHistory({
    settings,
    currentAccountEmail: quota?.plan?.email || ''
  });
  const session = await getSessionSnapshot({ store, settings });

  console.log('=== 真实本机数据冒烟检查 ===');
  console.log('累计 Tokens:', overview.summaryCards.totalTokens);
  console.log('单日峰值 Tokens:', overview.summaryCards.peakDayTokens, overview.summaryCards.peakDayDate);
  console.log('连续使用天数:', overview.summaryCards.currentStreakDays, '(最长:', overview.summaryCards.longestStreakDays, ')');
  console.log('已识别模型数:', overview.byModel.length);
  console.log('当前会话状态:', session.ok ? `${session.modelLabel} · ${session.context.usedTokens}/${session.context.hostMaxTokens}` : session.message);
  console.log('套餐/额度状态:', quota.ok ? `${quota.plan?.tierName} · ${quota.pools?.length || 0} 个额度池` : (quota.error || '不可用'));
}

main();
