import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { UsageOverview } from '../types';
import { formatCost, formatShortTime, formatTokens } from '../utils/format';
import { useI18n } from '../i18n';

interface ModelsCostProps {
  overview: UsageOverview;
  onOpenSession?: (conversationId: string) => void;
}

const DOT_PALETTE = ['#6d28d9', '#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#14b8a6'];
const PAGE_SIZE = 25;

export const ModelsCost: React.FC<ModelsCostProps> = ({ overview, onOpenSession }) => {
  const { t } = useI18n();
  const [subView, setSubView] = useState<'models' | 'requests' | 'cache'>('models');
  const [reqSearch, setReqSearch] = useState('');
  const [reqModelFilter, setReqModelFilter] = useState<string>('all');
  const [reqSort, setReqSort] = useState<'time' | 'cost' | 'ttft' | 'speed'>('time');
  const [reqPage, setReqPage] = useState(0);
  const { byModel, recentRequests, cacheRecords, periods, settings, efficiency } = overview;

  const promptTotal = periods.all.inputTokens + periods.all.cacheReadTokens;
  const overallHit = promptTotal > 0 ? ((periods.all.cacheReadTokens / promptTotal) * 100).toFixed(1) : '0.0';
  const grossCostUSD = periods.all.costUSD + periods.all.savedUSD;
  const saveRatio = grossCostUSD > 0 ? ((periods.all.savedUSD / grossCostUSD) * 100).toFixed(1) : '0.0';

  const reqModelChips = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of recentRequests) {
      counts.set(r.modelLabel, (counts.get(r.modelLabel) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [recentRequests]);

  const filteredRequests = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    const list = recentRequests.filter((r) => {
      if (reqModelFilter !== 'all' && r.modelLabel !== reqModelFilter) return false;
      if (!q) return true;
      return (
        r.modelLabel.toLowerCase().includes(q) ||
        r.sessionTitle.toLowerCase().includes(q) ||
        String(r.workspace || '').toLowerCase().includes(q)
      );
    });
    const sorted = [...list];
    if (reqSort === 'cost') sorted.sort((a, b) => b.costUSD - a.costUSD);
    else if (reqSort === 'ttft') sorted.sort((a, b) => (b.ttftSec ?? -1) - (a.ttftSec ?? -1));
    else if (reqSort === 'speed') sorted.sort((a, b) => (b.tps ?? -1) - (a.tps ?? -1));
    return sorted;
  }, [recentRequests, reqModelFilter, reqSearch, reqSort]);

  const totalReqPages = Math.max(1, Math.ceil(filteredRequests.length / PAGE_SIZE));
  const safeReqPage = Math.min(reqPage, totalReqPages - 1);
  const pagedRequests = filteredRequests.slice(safeReqPage * PAGE_SIZE, (safeReqPage + 1) * PAGE_SIZE);
  const effAll = efficiency?.all;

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
          <div>
            <div className="explorer-toolbar">
              <div className="explorer-search-wrap">
                <span className="explorer-search-icon"><Search size={13} /></span>
                <input
                  type="text"
                  className="explorer-search"
                  placeholder="搜索模型、会话标题或项目..."
                  value={reqSearch}
                  onChange={(e) => {
                    setReqSearch(e.target.value);
                    setReqPage(0);
                  }}
                />
              </div>

              <div className="chip-row">
                <button
                  type="button"
                  className={`filter-chip ${reqModelFilter === 'all' ? 'active' : ''}`}
                  onClick={() => {
                    setReqModelFilter('all');
                    setReqPage(0);
                  }}
                >
                  全部 {recentRequests.length}
                </button>
                {reqModelChips.map(([label, cnt]) => (
                  <button
                    key={label}
                    type="button"
                    className={`filter-chip ${reqModelFilter === label ? 'active' : ''}`}
                    onClick={() => {
                      setReqModelFilter(label);
                      setReqPage(0);
                    }}
                  >
                    {label} <span className="faint">{cnt}</span>
                  </button>
                ))}
              </div>

              <div className="segmented" style={{ marginLeft: 'auto' }}>
                <button className={`seg-btn ${reqSort === 'time' ? 'active' : ''}`} onClick={() => { setReqSort('time'); setReqPage(0); }}>最新</button>
                <button className={`seg-btn ${reqSort === 'cost' ? 'active' : ''}`} onClick={() => { setReqSort('cost'); setReqPage(0); }}>成本</button>
                <button className={`seg-btn ${reqSort === 'ttft' ? 'active' : ''}`} onClick={() => { setReqSort('ttft'); setReqPage(0); }}>首字</button>
                <button className={`seg-btn ${reqSort === 'speed' ? 'active' : ''}`} onClick={() => { setReqSort('speed'); setReqPage(0); }}>速度</button>
              </div>
            </div>

            {effAll && (
              <div className="explorer-meta-bar mono">
                <span>纯解码均速 <strong>{effAll.avgTps != null ? `${effAll.avgTps} tok/s` : '-'}</strong></span>
                <span className="faint">·</span>
                <span>平均首字 <strong>{effAll.avgTtftSec != null ? `${effAll.avgTtftSec}s` : '-'}</strong></span>
                <span className="faint">·</span>
                <span>P95 首字 <strong>{effAll.p95TtftSec != null ? `${effAll.p95TtftSec}s` : '-'}</strong></span>
                <span className="faint" style={{ marginLeft: 'auto' }}>
                  匹配 {filteredRequests.length} 条记录
                </span>
              </div>
            )}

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
                  {pagedRequests.map((r) => (
                    <tr key={r.eventId}>
                      <td>{formatShortTime(r.createdAt)}</td>
                      <td>
                        <span className="badge">{r.source === 'cli' ? t('app.source.cli') : t('app.source.desktop')}</span>
                      </td>
                      <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }} title={`${r.sessionTitle}${r.workspace ? ` · ${r.workspace}` : ''}`}>
                        {onOpenSession ? (
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => onOpenSession(r.conversationId)}
                          >
                            {r.sessionTitle}
                          </button>
                        ) : (
                          r.sessionTitle
                        )}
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
                  {!pagedRequests.length && (
                    <tr>
                      <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 28 }}>
                        {t('models.empty.requests')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {totalReqPages > 1 && (
              <div className="row-between" style={{ padding: '10px 18px', borderTop: '1px solid var(--border-color)' }}>
                <span className="muted" style={{ fontSize: 12 }}>
                  第 {safeReqPage + 1} / {totalReqPages} 页（共 {filteredRequests.length} 条）
                </span>
                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="btn subtle"
                    disabled={safeReqPage <= 0}
                    onClick={() => setReqPage((p) => Math.max(0, p - 1))}
                  >
                    上一页
                  </button>
                  <button
                    type="button"
                    className="btn subtle"
                    disabled={safeReqPage >= totalReqPages - 1}
                    onClick={() => setReqPage((p) => Math.min(totalReqPages - 1, p + 1))}
                  >
                    下一页
                  </button>
                </div>
              </div>
            )}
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
