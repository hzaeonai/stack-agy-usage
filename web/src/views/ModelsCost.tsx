import React, { useState } from 'react';
import type { UsageOverview } from '../types';
import { formatCost, formatShortTime, formatTokens } from '../utils/format';
import { useI18n } from '../i18n';

interface ModelsCostProps {
  overview: UsageOverview;
}

const DOT_PALETTE = ['#6d28d9', '#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#14b8a6'];

export const ModelsCost: React.FC<ModelsCostProps> = ({ overview }) => {
  const { t } = useI18n();
  const [subView, setSubView] = useState<'models' | 'requests' | 'cache'>('models');
  const { byModel, recentRequests, cacheRecords, periods, settings } = overview;

  const promptTotal = periods.all.inputTokens + periods.all.cacheReadTokens;
  const overallHit = promptTotal > 0 ? ((periods.all.cacheReadTokens / promptTotal) * 100).toFixed(1) : '0.0';
  const grossCostUSD = periods.all.costUSD + periods.all.savedUSD;
  const saveRatio = grossCostUSD > 0 ? ((periods.all.savedUSD / grossCostUSD) * 100).toFixed(1) : '0.0';

  return (
    <div className="stack-lg">
      {/* 一体化四等分 KPI 通栏 */}
      <section className="kpi-strip cols-4">
        <div className="kpi-cell">
          <div className="kpi-value mono">{formatCost(periods.all.costUSD, settings, 2)}</div>
          <div className="kpi-label">{t('models.kpi.cost')}</div>
          <div className="kpi-sub">{t('models.kpi.costSub')}</div>
        </div>

        <div className="kpi-cell">
          <div className="kpi-value mono">{formatCost(periods.all.savedUSD, settings, 2)}</div>
          <div className="kpi-label">{t('models.kpi.saved')}</div>
          <div className="kpi-sub" style={{ color: 'var(--ok-text)' }}>
            {t('models.kpi.savedSub', { pct: saveRatio })}
          </div>
        </div>

        <div className="kpi-cell">
          <div className="kpi-value mono">{overallHit}%</div>
          <div className="kpi-label">{t('models.kpi.hit')}</div>
          <div className="kpi-sub mono">{t('models.kpi.hitSub', { tokens: formatTokens(periods.all.cacheReadTokens) })}</div>
        </div>

        <div className="kpi-cell">
          <div className="kpi-value mono">{periods.all.requests}</div>
          <div className="kpi-label">{t('models.kpi.requests')}</div>
          <div className="kpi-sub">{t('models.kpi.requestsSub')}</div>
        </div>
      </section>

      {/* 子视图卡片 */}
      <section className="card card-flush">
        <div className="row-between" style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-color)' }}>
          <div className="segmented">
            <button className={`seg-btn ${subView === 'models' ? 'active' : ''}`} onClick={() => setSubView('models')}>
              {t('models.tab.models', { n: byModel.length })}
            </button>
            <button className={`seg-btn ${subView === 'requests' ? 'active' : ''}`} onClick={() => setSubView('requests')}>
              {t('models.tab.requests', { n: recentRequests.length })}
            </button>
            <button className={`seg-btn ${subView === 'cache' ? 'active' : ''}`} onClick={() => setSubView('cache')}>
              {t('models.tab.cache', { n: cacheRecords.length })}
            </button>
          </div>
        </div>

        {subView === 'models' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('models.col.model')}</th>
                  <th className="num-col">{t('models.col.input')}</th>
                  <th className="num-col">{t('models.col.cacheRead')}</th>
                  <th className="num-col">{t('models.col.output')}</th>
                  <th className="num-col">{t('models.col.thinking')}</th>
                  <th className="num-col">{t('models.col.total')}</th>
                  <th className="num-col">{t('models.col.hitRate')}</th>
                  <th className="num-col">{t('models.col.cost')}</th>
                  <th className="num-col">{t('models.col.saved')}</th>
                  <th className="num-col">{t('models.col.requests')}</th>
                </tr>
              </thead>
              <tbody className="mono">
                {byModel.map((m, idx) => (
                  <tr key={m.modelKey}>
                    <td style={{ fontWeight: 600 }}>
                      <span className="row" style={{ gap: 8 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 999,
                            background: DOT_PALETTE[idx % DOT_PALETTE.length],
                            flexShrink: 0
                          }}
                        />
                        {m.modelLabel}
                      </span>
                    </td>
                    <td className="num-col">{formatTokens(m.inputTokens)}</td>
                    <td className="num-col">{formatTokens(m.cacheReadTokens)}</td>
                    <td className="num-col">{formatTokens(m.outputTokens)}</td>
                    <td className="num-col">{formatTokens(m.thinkingTokens)}</td>
                    <td className="num-col" style={{ fontWeight: 700 }}>{formatTokens(m.totalTokens)}</td>
                    <td className="num-col">{m.cacheHitRate}%</td>
                    <td className="num-col">{formatCost(m.costUSD, settings, 2)}</td>
                    <td className="num-col" style={{ color: 'var(--ok-text)', fontWeight: 600 }}>
                      {formatCost(m.savedUSD, settings, 2)}
                    </td>
                    <td className="num-col">{m.requests}</td>
                  </tr>
                ))}
                {!byModel.length && (
                  <tr>
                    <td colSpan={10} className="muted" style={{ textAlign: 'center', padding: 28 }}>
                      {t('models.empty.models')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {subView === 'requests' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('models.col.time')}</th>
                  <th>{t('models.col.source')}</th>
                  <th>{t('models.col.session')}</th>
                  <th>{t('models.col.model')}</th>
                  <th className="num-col">{t('models.col.ioCombo')}</th>
                  <th className="num-col">{t('models.col.speedTtft')}</th>
                  <th className="num-col">{t('models.col.refCost')}</th>
                </tr>
              </thead>
              <tbody className="mono">
                {recentRequests.map((r) => (
                  <tr key={r.eventId}>
                    <td>{formatShortTime(r.createdAt)}</td>
                    <td>
                      <span className="badge">{r.source === 'cli' ? t('app.source.cli') : t('app.source.desktop')}</span>
                    </td>
                    <td style={{ maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis' }} title={r.sessionTitle}>
                      {r.sessionTitle}
                    </td>
                    <td style={{ fontWeight: 500 }}>{r.modelLabel}</td>
                    <td className="num-col">
                      {formatTokens(r.inputTokens)} / {formatTokens(r.cacheReadTokens)} / {formatTokens(r.outputTokens)}
                    </td>
                    <td className="num-col">
                      {r.tps !== null ? `${r.tps} tok/s` : '-'}
                      {r.ttftSec !== null ? ` · ${r.ttftSec}s` : ''}
                    </td>
                    <td className="num-col">{formatCost(r.costUSD, settings, 4)}</td>
                  </tr>
                ))}
                {!recentRequests.length && (
                  <tr>
                    <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 28 }}>
                      {t('models.empty.requests')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {subView === 'cache' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('models.col.time')}</th>
                  <th>{t('models.col.session')}</th>
                  <th>{t('models.col.model')}</th>
                  <th className="num-col">{t('models.col.input')}</th>
                  <th className="num-col">{t('models.col.cacheRead')}</th>
                  <th className="num-col">{t('models.col.hitRate')}</th>
                  <th className="num-col">{t('models.col.thisSaved')}</th>
                </tr>
              </thead>
              <tbody className="mono">
                {cacheRecords.map((r) => (
                  <tr key={r.eventId}>
                    <td>{formatShortTime(r.createdAt)}</td>
                    <td style={{ maxWidth: 210, overflow: 'hidden', textOverflow: 'ellipsis' }} title={r.sessionTitle}>
                      {r.sessionTitle}
                    </td>
                    <td style={{ fontWeight: 500 }}>{r.modelLabel}</td>
                    <td className="num-col">{formatTokens(r.inputTokens)}</td>
                    <td className="num-col">{formatTokens(r.cacheReadTokens)}</td>
                    <td className="num-col">{r.hitRate}%</td>
                    <td className="num-col" style={{ color: 'var(--ok-text)', fontWeight: 600 }}>
                      {formatCost(r.savedByCacheUSD, settings, 4)}
                    </td>
                  </tr>
                ))}
                {!cacheRecords.length && (
                  <tr>
                    <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 28 }}>
                      {t('models.empty.cache')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
