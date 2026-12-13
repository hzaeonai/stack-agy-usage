import React, { useMemo, useRef, useState } from 'react';
import type { TrendModelBreakdown, UsageOverview } from '../types';
import { formatCost, formatTokens } from '../utils/format';
import { useI18n } from '../i18n';
import { EfficiencySection } from '../components/EfficiencySection';

interface MonthlyTrendProps {
  overview: UsageOverview;
}

type RangeKey = '24h' | '7d' | '30d';
type MetricKey = 'tokens' | 'cost' | 'requests';

interface TrendPointData {
  key: string;
  axisLabel: string;
  tooltipTitle: string;
  tokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUSD: number;
  requests: number;
  models: TrendModelBreakdown[];
}

const MODEL_DOT_PALETTE = ['#6d28d9', '#f59e0b', '#10b981', '#3b82f6', '#ec4899', '#14b8a6'];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeNiceMax(rawMax: number, metric: MetricKey): number {
  if (!Number.isFinite(rawMax) || rawMax <= 0) {
    return metric === 'cost' ? 1 : metric === 'requests' ? 4 : 100;
  }
  const exp = Math.floor(Math.log10(rawMax));
  const pow10 = Math.pow(10, exp);
  const norm = rawMax / pow10;
  const steps = [1, 1.2, 1.6, 2, 2.4, 3.2, 4, 4.8, 6, 8, 10];
  const chosen = steps.find((s) => s >= norm) ?? 10;
  return chosen * pow10;
}

/**
 * Fritsch-Carlson 单调保形三次样条插值，防止 0 值或峰值附近出现过冲下穿。
 */
function buildMonotonePath(pts: Array<{ x: number; y: number }>, minY: number, maxY: number): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;

  const dx: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const stepX = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    dx.push(stepX);
    d.push((pts[i + 1].y - pts[i].y) / stepX);
  }

  const m = new Array<number>(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const alpha = m[i] / d[i];
      const beta = m[i + 1] / d[i];
      const hyp = Math.hypot(alpha, beta);
      if (hyp > 3) {
        const tau = 3 / hyp;
        m[i] = tau * alpha * d[i];
        m[i + 1] = tau * beta * d[i];
      }
    }
  }

  let path = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const stepX = dx[i];
    const cp1x = p0.x + stepX / 3;
    const cp1y = clamp(p0.y + (m[i] * stepX) / 3, minY, maxY);
    const cp2x = p1.x - stepX / 3;
    const cp2y = clamp(p1.y - (m[i + 1] * stepX) / 3, minY, maxY);
    path += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return path;
}

export const MonthlyTrend: React.FC<MonthlyTrendProps> = ({ overview }) => {
  const { t } = useI18n();
  const { hourlyPulse = [], dailyPulse, weeklyBuckets, topDays } = overview.monthlyTrend;
  const { settings, byModel } = overview;

  const [selectedRange, setRange] = useState<RangeKey>('24h');
  const range = selectedRange === '24h' && hourlyPulse.length === 0 ? '7d' : selectedRange;
  const [metric, setMetric] = useState<MetricKey>('tokens');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);

  const modelColorMap = useMemo(() => {
    const map = new Map<string, string>();
    byModel.forEach((m, idx) => {
      map.set(m.modelLabel, MODEL_DOT_PALETTE[idx % MODEL_DOT_PALETTE.length]);
    });
    return map;
  }, [byModel]);

  const series = useMemo<TrendPointData[]>(() => {
    if (range === '24h' && hourlyPulse.length > 0) {
      return hourlyPulse.map((h) => ({
        key: `${h.date}-${h.label}`,
        axisLabel: h.label,
        tooltipTitle: `${h.date.replace(/-/g, '/')} ${h.label}`,
        tokens: h.tokens,
        inputTokens: h.inputTokens,
        cacheReadTokens: h.cacheReadTokens,
        outputTokens: h.outputTokens,
        costUSD: h.costUSD,
        requests: h.requests,
        models: h.models || []
      }));
    }
    const sliceDays = range === '7d' ? dailyPulse.slice(-7) : dailyPulse;
    return sliceDays.map((d) => ({
      key: d.date,
      axisLabel: d.date.slice(5),
      tooltipTitle: d.date.replace(/-/g, '/'),
      tokens: d.tokens,
      inputTokens: d.inputTokens,
      cacheReadTokens: d.cacheReadTokens,
      outputTokens: d.outputTokens,
      costUSD: d.costUSD,
      requests: d.requests,
      models: d.models || []
    }));
  }, [range, hourlyPulse, dailyPulse]);

  const getMetricValue = (item: TrendPointData): number => {
    if (metric === 'cost') return item.costUSD;
    if (metric === 'requests') return item.requests;
    return item.tokens;
  };

  const formatMetricValue = (val: number): string => {
    if (metric === 'cost') return formatCost(val, settings, 2);
    if (metric === 'requests') return t('trend.countSuffix', { n: Math.round(val) });
    return `${formatTokens(val)} tok`;
  };

  const formatAxisTick = (val: number): string => {
    if (val === 0) return metric === 'cost' ? formatCost(0, settings, 0) : '0';
    if (metric === 'cost') return formatCost(val, settings, val >= 10 ? 0 : 1);
    if (metric === 'requests') return `${Math.round(val)}`;
    return formatTokens(val);
  };

  const rawMax = useMemo(() => series.reduce((m, d) => Math.max(m, getMetricValue(d)), 0), [series, metric]);
  const niceMax = useMemo(() => computeNiceMax(rawMax, metric), [rawMax, metric]);
  const maxWeekly = weeklyBuckets.reduce((m, w) => Math.max(m, w.tokens), 1);

  const svgW = 820;
  const svgH = 246;
  const padL = 54;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const baseY = padT + plotH;

  const points = useMemo(
    () =>
      series.map((d, idx) => {
        const val = getMetricValue(d);
        const x = padL + (idx / Math.max(1, series.length - 1)) * plotW;
        const y = padT + plotH - (val / Math.max(1e-9, niceMax)) * plotH;
        return { x, y, val, data: d };
      }),
    [series, metric, niceMax, plotW, plotH]
  );

  const linePath = useMemo(() => buildMonotonePath(points, padT, baseY), [points, padT, baseY]);
  const areaPath = useMemo(() => {
    if (!points.length) return '';
    const last = points[points.length - 1];
    const first = points[0];
    return `${linePath} L ${last.x.toFixed(1)} ${baseY.toFixed(1)} L ${first.x.toFixed(1)} ${baseY.toFixed(1)} Z`;
  }, [linePath, points, baseY]);

  const hovered = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const bandWidth = useMemo(() => {
    const step = plotW / Math.max(1, points.length - 1);
    return clamp(step * 0.72, 18, 44);
  }, [plotW, points.length]);

  const handleChartMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!chartWrapRef.current || !points.length) return;
    const rect = chartWrapRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = e.clientX - rect.left;
    const svgX = (relX / rect.width) * svgW;
    if (svgX < padL - 12 || svgX > svgW - padR + 12) {
      setHoverIdx(null);
      return;
    }
    const ratio = clamp((svgX - padL) / plotW, 0, 1);
    const idx = Math.round(ratio * (points.length - 1));
    setHoverIdx(clamp(idx, 0, points.length - 1));
  };

  const shouldRenderXLabel = (idx: number): boolean => {
    const total = points.length;
    if (total <= 8) return true;
    if (range === '24h') return idx % 2 === 0;
    const step = Math.max(1, Math.ceil((total - 1) / 6));
    return idx % step === 0 || idx === total - 1;
  };

  const tooltipModelItems = useMemo(() => {
    if (!hovered) return [];
    const list = hovered.data.models || [];
    if (list.length <= 5) return list;
    const top = list.slice(0, 5);
    const rest = list.slice(5).reduce(
      (acc, m) => ({
        label: t('trend.otherModels', { n: list.length - 5 }),
        tokens: acc.tokens + m.tokens,
        costUSD: acc.costUSD + m.costUSD,
        requests: acc.requests + m.requests
      }),
      { label: '', tokens: 0, costUSD: 0, requests: 0 }
    );
    return [...top, rest];
  }, [hovered, t]);

  const tooltipPosStyle = useMemo<React.CSSProperties>(() => {
    if (!hovered || !chartWrapRef.current) return {};
    const rect = chartWrapRef.current.getBoundingClientRect();
    const pxX = (hovered.x / svgW) * rect.width;
    const pxY = (hovered.y / svgH) * rect.height;
    const onLeftSide = hovered.x / svgW > 0.56;
    const top = clamp(pxY - 26, 6, Math.max(6, rect.height - 156));
    return onLeftSide
      ? { top, right: Math.max(8, rect.width - pxX + 16) }
      : { top, left: Math.max(8, pxX + 16) };
  }, [hovered, svgW, svgH]);

  const rangeSubtitle =
    range === '24h' ? t('trend.sub.24h') : range === '7d' ? t('trend.sub.7d') : t('trend.sub.30d');

  return (
    <div className="stack-lg">
      {/* 现代流线趋势面积图 */}
      <section className="card">
        <div className="card-header">
          <div>
            <div className="card-title">{t('trend.title')}</div>
            <div className="card-subtitle">{rangeSubtitle}</div>
          </div>

          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <div className="segmented" role="group" aria-label={t('trend.rangeAria')}>
              {hourlyPulse.length > 0 && (
                <button
                  type="button"
                  className={`seg-btn ${range === '24h' ? 'active' : ''}`}
                  aria-pressed={range === '24h'}
                  onClick={() => {
                    setRange('24h');
                    setHoverIdx(null);
                  }}
                >
                  {t('trend.range.24h')}
                </button>
              )}
              <button
                type="button"
                className={`seg-btn ${range === '7d' ? 'active' : ''}`}
                aria-pressed={range === '7d'}
                onClick={() => {
                  setRange('7d');
                  setHoverIdx(null);
                }}
              >
                {t('trend.range.7d')}
              </button>
              <button
                type="button"
                className={`seg-btn ${range === '30d' ? 'active' : ''}`}
                aria-pressed={range === '30d'}
                onClick={() => {
                  setRange('30d');
                  setHoverIdx(null);
                }}
              >
                {t('trend.range.30d')}
              </button>
            </div>

            <div className="segmented" role="tablist" aria-label={t('trend.metricAria')}>
              <button
                type="button"
                className={`seg-btn ${metric === 'tokens' ? 'active' : ''}`}
                onClick={() => setMetric('tokens')}
              >
                {t('trend.metric.tokens')}
              </button>
              <button
                type="button"
                className={`seg-btn ${metric === 'cost' ? 'active' : ''}`}
                onClick={() => setMetric('cost')}
              >
                {t('trend.metric.cost')}
              </button>
              <button
                type="button"
                className={`seg-btn ${metric === 'requests' ? 'active' : ''}`}
                onClick={() => setMetric('requests')}
              >
                {t('trend.metric.requests')}
              </button>
            </div>
          </div>
        </div>

        <div
          ref={chartWrapRef}
          className="trend-chart-wrap"
          onMouseMove={handleChartMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <svg viewBox={`0 0 ${svgW} ${svgH}`} style={{ width: '100%', height: 246, display: 'block' }}>
            <defs>
              <linearGradient id="trendAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.18" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* 极淡水平点状参考线 + Y 轴刻度 */}
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padT + plotH * (1 - ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={svgW - padR}
                    y2={y}
                    stroke="var(--border-color)"
                    strokeDasharray={ratio === 0 ? undefined : '1.5 4.5'}
                  />
                  <text
                    x={padL - 10}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="var(--text-faint)"
                    fontSize="10.5"
                    className="mono"
                  >
                    {formatAxisTick(niceMax * ratio)}
                  </text>
                </g>
              );
            })}

            {/* 悬停竖向高亮光柱 */}
            {hovered && (
              <rect
                x={clamp(hovered.x - bandWidth / 2, padL, svgW - padR - bandWidth)}
                y={padT}
                width={bandWidth}
                height={plotH}
                rx={6}
                className="trend-hover-band"
              />
            )}

            {/* 渐变面积与平滑主曲线 */}
            {areaPath && <path d={areaPath} fill="url(#trendAreaFill)" />}
            {linePath && (
              <path
                d={linePath}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* X 轴稀疏刻度 */}
            {points.map((p, idx) =>
              shouldRenderXLabel(idx) ? (
                <text
                  key={p.data.key}
                  x={p.x}
                  y={svgH - 7}
                  textAnchor="middle"
                  fill={hoverIdx === idx ? 'var(--text-main)' : 'var(--text-faint)'}
                  fontWeight={hoverIdx === idx ? 600 : 400}
                  fontSize="10.5"
                  className="mono"
                >
                  {p.data.axisLabel}
                </text>
              ) : null
            )}

            {/* 仅在当前激活节点显示发光焦点圆点 */}
            {hovered && (
              <g pointerEvents="none">
                <circle cx={hovered.x} cy={hovered.y} r={8.5} fill="var(--accent)" fillOpacity="0.16" />
                <circle
                  cx={hovered.x}
                  cy={hovered.y}
                  r={4.2}
                  fill="var(--accent)"
                  stroke="var(--bg-card)"
                  strokeWidth="2"
                />
              </g>
            )}
          </svg>

          {/* 跟随浮动明细卡片 */}
          {hovered && (
            <div className="floating-tooltip trend-tooltip" style={tooltipPosStyle}>
              <div className="trend-tooltip-header mono">{hovered.data.tooltipTitle}</div>

              <div className="trend-tooltip-models">
                {tooltipModelItems.length > 0 ? (
                  tooltipModelItems.map((m, i) => {
                    const color =
                      modelColorMap.get(m.label) || MODEL_DOT_PALETTE[(i + 1) % MODEL_DOT_PALETTE.length];
                    const itemVal =
                      metric === 'cost'
                        ? formatCost(m.costUSD, settings, 2)
                        : metric === 'requests'
                          ? t('trend.countSuffix', { n: m.requests })
                          : formatTokens(m.tokens);
                    return (
                      <div key={m.label} className="trend-model-row">
                        <span className="trend-model-name">
                          <span className="trend-model-dot" style={{ background: color }} />
                          <span>{m.label}</span>
                        </span>
                        <span className="mono" style={{ fontWeight: 600 }}>
                          {itemVal}
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <div className="faint" style={{ fontSize: 11 }}>
                    {t('trend.noCalls')}
                  </div>
                )}
              </div>

              <div className="trend-tooltip-divider" />

              <div className="trend-tooltip-summary">
                <span className="muted">{t('trend.total')}</span>
                <span className="mono" style={{ fontWeight: 600, textAlign: 'right' }}>
                  {formatMetricValue(hovered.val)} · {t('trend.reqCount', { n: hovered.data.requests })}
                  {metric !== 'cost' && hovered.data.costUSD > 0
                    ? ` · ${formatCost(hovered.data.costUSD, settings, 2)}`
                    : ''}
                </span>
              </div>

              {hovered.data.tokens > 0 && (
                <div className="trend-tooltip-io mono">
                  {t('trend.ioSplit', {
                    input: formatTokens(hovered.data.inputTokens),
                    cache: formatTokens(hovered.data.cacheReadTokens),
                    output: formatTokens(hovered.data.outputTokens)
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 周际分布 + 高消耗 Top 5 */}
      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <span className="card-title">{t('trend.weeklyTitle')}</span>
            <span className="card-subtitle">{t('trend.weeklySub')}</span>
          </div>
          <div className="clean-list">
            {weeklyBuckets.map((w) => {
              const pct = Math.min(100, Math.round((w.tokens / maxWeekly) * 100));
              return (
                <div key={w.week} className="clean-list-row">
                  <div className="row-between mono" style={{ fontSize: 12, marginBottom: 7 }}>
                    <span>
                      <strong>{w.week}</strong>
                      <span className="muted" style={{ marginLeft: 8 }}>
                        {t('trend.activeDays', { n: w.activeDays })}
                      </span>
                    </span>
                    <span>
                      <strong>{formatTokens(w.tokens)}</strong>
                      <span className="muted" style={{ marginLeft: 8 }}>
                        {formatCost(w.costUSD, settings, 2)}
                      </span>
                    </span>
                  </div>
                  <div className="progress-track" style={{ height: 6 }}>
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <span className="card-title">{t('trend.topDaysTitle')}</span>
            <span className="card-subtitle">{t('trend.topDaysSub')}</span>
          </div>
          <div className="clean-list">
            {topDays.map((d, idx) => (
              <div key={d.date} className="clean-list-row row-between mono" style={{ fontSize: 12 }}>
                <span className="row" style={{ gap: 10 }}>
                  <span
                    style={{
                      width: 18,
                      fontWeight: 700,
                      color: idx === 0 ? 'var(--accent)' : 'var(--text-faint)'
                    }}
                  >
                    #{idx + 1}
                  </span>
                  <strong>{d.date}</strong>
                </span>
                <span>
                  <strong>{formatTokens(d.tokens)}</strong>
                  <span className="muted" style={{ marginLeft: 10 }}>
                    {formatCost(d.costUSD, settings, 2)}
                  </span>
                  <span className="faint" style={{ marginLeft: 10 }}>
                    {t('trend.reqCount', { n: d.requests })}
                  </span>
                </span>
              </div>
            ))}
            {!topDays.length && <div className="muted">{t('trend.topDaysEmpty')}</div>}
          </div>
        </section>
      </div>

      <EfficiencySection efficiency={overview.efficiency} settings={settings} />
    </div>
  );
};
