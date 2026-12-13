import React from 'react';
import { RefreshCw, Zap, ShieldCheck } from 'lucide-react';
import type { QuotaBucket, QuotaSnapshot, SpeedModelRow } from '../types';
import { formatTokens } from '../utils/format';
import { formatResetCountdown, useI18n } from '../i18n';

interface QuotaSpeedProps {
  quota: QuotaSnapshot | null;
  speedByModel: SpeedModelRow[];
  onRefreshQuota: () => Promise<void>;
  refreshing: boolean;
}

function extractPoolModels(description: string, modelIds: string[]): string[] {
  const cleaned = (description || '').replace(/^models\s+within\s+this\s+group\s*:\s*/i, '').trim();
  const parsed = cleaned
    ? cleaned
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  if (parsed.length > 0) return parsed;
  return modelIds || [];
}

export const QuotaSpeed: React.FC<QuotaSpeedProps> = ({
  quota,
  speedByModel,
  onRefreshQuota,
  refreshing
}) => {
  const { locale, t } = useI18n();
  const maxTps = speedByModel.reduce((acc, row) => Math.max(acc, row.avgTps || 0), 1);

  const getPoolTitle = (title: string): string => {
    const lower = title.trim().toLowerCase();
    if (lower === 'gemini models') return t('quota.pool.gemini');
    if (lower === 'claude and gpt models') return t('quota.pool.3p');
    return title;
  };

  const getWindowLabel = (bucket: QuotaBucket, idx: number): string => {
    if (bucket.windowKey === '7d') return t('quota.window.7d');
    if (bucket.windowKey === '5h') return t('quota.window.5h');
    return bucket.label || t('quota.window.other', { n: idx + 1 });
  };

  return (
    <div className="stack-lg">
      {/* 共享额度池看板 */}
      <section className="card">
        <div className="card-header">
          <div>
            <div className="row" style={{ gap: 8 }}>
              <ShieldCheck size={16} color="var(--accent)" />
              <span className="card-title">{t('quota.title')}</span>
              {quota?.plan?.tierName && <span className="badge accent">{quota.plan.tierName}</span>}
            </div>
            {quota?.plan?.email && (
              <div className="card-subtitle" style={{ marginTop: 2 }}>{quota.plan.email}</div>
            )}
          </div>
          <button className="btn" onClick={onRefreshQuota} disabled={refreshing}>
            <RefreshCw size={12} />
            {refreshing ? t('quota.refreshing') : t('quota.refresh')}
          </button>
        </div>

        {!quota || !quota.pools.length ? (
          <div className="muted" style={{ padding: '12px 0' }}>
            {quota?.error || t('quota.empty')}
          </div>
        ) : (
          <div className="grid-2" style={{ alignItems: 'stretch' }}>
            {quota.pools.map((pool) => {
              const poolModels = extractPoolModels(pool.description, pool.modelIds);
              return (
                <div key={pool.poolKey} className="quota-pool-card">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{getPoolTitle(pool.title)}</div>
                    {poolModels.length > 0 && (
                      <div className="model-chip-list">
                        {poolModels.map((m) => (
                          <span key={m} className="model-chip">
                            {m}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="stack-sm" style={{ gap: 12, marginTop: 'auto' }}>
                    {pool.buckets.map((b, bIdx) => {
                      const pct = b.remainingPercent ?? 0;
                      const tone = pct <= 10 ? 'danger' : pct <= 30 ? 'warn' : 'ok';
                      const reset = formatResetCountdown(b.resetTimeIso, b.countdownText, b.resetTimeText, locale);
                      return (
                        <div key={b.bucketId}>
                          <div className="row-between" style={{ marginBottom: 6, gap: 8 }}>
                            <span className="muted" style={{ fontSize: 12 }}>{getWindowLabel(b, bIdx)}</span>
                            <div className="row" style={{ gap: 10 }}>
                              {(reset.countdown || reset.resetTime) && (
                                <span className="faint mono" style={{ fontSize: 11 }}>
                                  {t('quota.resetText', { countdown: reset.countdown, time: reset.resetTime })}
                                </span>
                              )}
                              <span className="mono" style={{ fontSize: 16, fontWeight: 700 }}>
                                {b.remainingPercent !== null ? `${b.remainingPercent}%` : t('quota.unknown')}
                              </span>
                            </div>
                          </div>
                          <div className="progress-track" style={{ height: 6 }}>
                            <div className={`progress-fill ${tone}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 各模型输出速度对比 */}
      <section className="card">
        <div className="card-header">
          <div className="row">
            <Zap size={16} color="var(--accent)" />
            <span className="card-title">{t('quota.speed.title')}</span>
          </div>
          <span className="card-subtitle">{t('quota.speed.sub')}</span>
        </div>

        {!speedByModel.length ? (
          <div className="muted" style={{ padding: '12px 0' }}>
            {t('quota.speed.empty')}
          </div>
        ) : (
          <div className="clean-list">
            {speedByModel.map((row, idx) => {
              const barPct = row.avgTps ? Math.min(100, Math.round((row.avgTps / maxTps) * 100)) : 0;
              return (
                <div key={row.modelKey} className="clean-list-row">
                  <div className="row-between" style={{ marginBottom: 8 }}>
                    <div className="row" style={{ gap: 10 }}>
                      <span
                        className="mono"
                        style={{
                          width: 18,
                          fontSize: 12,
                          fontWeight: 700,
                          color: idx === 0 ? 'var(--accent)' : 'var(--text-faint)'
                        }}
                      >
                        #{idx + 1}
                      </span>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{row.modelLabel}</span>
                      <span className="faint mono" style={{ fontSize: 11 }}>
                        {t('quota.speed.samples', {
                          count: row.sampleCount,
                          tokens: formatTokens(row.totalOutputTokens)
                        })}
                      </span>
                    </div>

                    <div className="row mono" style={{ gap: 14, fontSize: 12 }}>
                      <span>
                        {t('quota.speed.avg')} <strong style={{ fontSize: 14 }}>{row.avgTps ?? '-'}</strong> tok/s
                      </span>
                      <span className="muted">{t('quota.speed.median', { tps: row.p50Tps ?? '-' })}</span>
                      <span className="muted">
                        {t('quota.speed.ttft')}{' '}
                        <strong style={{ color: 'var(--text-main)' }}>
                          {row.avgTtftSec !== null ? `${row.avgTtftSec}s` : '-'}
                        </strong>
                        {row.p95TtftSec != null ? ` (P95 ${row.p95TtftSec}s)` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="progress-track" style={{ height: 6 }}>
                    <div className="progress-fill" style={{ width: `${barPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
