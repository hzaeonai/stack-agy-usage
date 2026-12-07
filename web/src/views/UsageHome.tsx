import React, { useMemo, useRef, useState } from 'react';
import { Palette } from 'lucide-react';
import type { HeatmapDay, Settings, UsageOverview } from '../types';
import { formatCost, formatDuration, formatTokens } from '../utils/format';
import { formatDateWithWeekday, formatMonthShort, useI18n } from '../i18n';
import { CustomSelect } from '../components/CustomSelect';

interface UsageHomeProps {
  overview: UsageOverview;
  source: 'all' | 'desktop' | 'cli';
  account: string;
  onSourceChange: (s: 'all' | 'desktop' | 'cli') => void;
  onAccountChange: (a: string) => void;
  onSaveSettings: (patch: Partial<Settings>) => Promise<void>;
}

const DEFAULT_EMPTY_COLOR = '#ebedf0';
const DEFAULT_HEATMAP_COLORS = [DEFAULT_EMPTY_COLOR, '#e9d5ff', '#c084fc', '#9333ea', '#581c87'];

export const UsageHome: React.FC<UsageHomeProps> = ({
  overview,
  source,
  account,
  onSourceChange,
  onAccountChange,
  onSaveSettings
}) => {
  const { locale, t } = useI18n();
  const { summaryCards, periods, heatmap, quota, settings, planCatalog } = overview;
  const [heatMetric, setHeatMetric] = useState<'tokens' | 'requests' | 'cost'>('tokens');
  const [selectedDay, setSelectedDay] = useState<HeatmapDay | null>(null);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [editingPlanPrice, setEditingPlanPrice] = useState(false);
  const [planPriceInput, setPlanPriceInput] = useState(
    settings.plan.customMonthlyPriceUSD != null ? String(settings.plan.customMonthlyPriceUSD) : '19.99'
  );
  const [savingPlan, setSavingPlan] = useState(false);

  const [hoverCell, setHoverCell] = useState<{
    date: string;
    data: HeatmapDay | null;
    left: number;
    top: number;
    flipX: boolean;
  } | null>(null);
  const heatCardRef = useRef<HTMLElement | null>(null);

  const colors = settings?.heatmapColors?.length === 5 ? settings.heatmapColors : DEFAULT_HEATMAP_COLORS;
  const emptyColor = colors[0].toLowerCase() === DEFAULT_EMPTY_COLOR
    ? 'var(--heatmap-empty)'
    : colors[0];

  const heatmapPresets = useMemo(
    () => [
      { name: t('home.heatmap.presetDefault'), colors: DEFAULT_HEATMAP_COLORS },
      { name: t('home.heatmap.presetGreen'), colors: [DEFAULT_EMPTY_COLOR, '#bbf7d0', '#4ade80', '#16a34a', '#14532d'] },
      { name: t('home.heatmap.presetBlue'), colors: [DEFAULT_EMPTY_COLOR, '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'] },
      { name: t('home.heatmap.presetAmber'), colors: [DEFAULT_EMPTY_COLOR, '#fde68a', '#fbbf24', '#d97706', '#78350f'] }
    ],
    [t]
  );

  const { cells, weekColumns, monthMarkers, rangeTotals } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() - 364);
    start.setDate(start.getDate() - start.getDay());

    const list: Array<{ date: string; month: number; data: HeatmapDay | null }> = [];
    let totalTok = 0;
    let totalCost = 0;
    let totalReq = 0;
    let activeDays = 0;

    const cursor = new Date(start);
    while (cursor <= today) {
      const y = cursor.getFullYear();
      const m = cursor.getMonth() + 1;
      const d = cursor.getDate();
      const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const hit = heatmap[key] || null;
      if (hit && hit.tokens > 0) {
        totalTok += hit.tokens;
        totalCost += hit.costUSD;
        totalReq += hit.requests;
        activeDays += 1;
      }
      list.push({ date: key, month: m, data: hit });
      cursor.setDate(cursor.getDate() + 1);
    }

    const totalCols = Math.ceil(list.length / 7);
    const markers: Array<{ col: number; label: string }> = [];
    let lastMonth = -1;
    for (let col = 0; col < totalCols; col++) {
      const topCell = list[col * 7];
      if (!topCell) continue;
      if (topCell.month !== lastMonth) {
        markers.push({ col, label: formatMonthShort(topCell.month, locale) });
        lastMonth = topCell.month;
      }
    }

    return {
      cells: list,
      weekColumns: totalCols,
      monthMarkers: markers,
      rangeTotals: {
        tokens: totalTok,
        costUSD: totalCost,
        requests: totalReq,
        activeDays,
        activeDailyAvgUSD: totalCost / Math.max(1, activeDays)
      }
    };
  }, [heatmap, locale]);

  const getMetricValue = (d: HeatmapDay | null) => {
    if (!d) return 0;
    if (heatMetric === 'requests') return d.requests;
    if (heatMetric === 'cost') return d.costUSD;
    return d.tokens;
  };

  const maxMetricVal = useMemo(() => {
    let max = 0;
    for (const c of cells) {
      const v = getMetricValue(c.data);
      if (v > max) max = v;
    }
    return max;
  }, [cells, heatMetric]);

  const getCellColor = (d: HeatmapDay | null) => {
    const val = getMetricValue(d);
    if (!val || val <= 0 || maxMetricVal <= 0) return emptyColor;
    const ratio = val / maxMetricVal;
    if (ratio < 0.25) return colors[1];
    if (ratio < 0.5) return colors[2];
    if (ratio < 0.75) return colors[3];
    return colors[4];
  };

  const planDisplay = useMemo(() => {
    if (settings.plan.mode === 'custom' && settings.plan.customMonthlyPriceUSD !== null) {
      return {
        tierName: planCatalog[settings.plan.tierKey]?.name || quota?.plan?.tierName || t('home.plan.custom'),
        priceText: formatCost(settings.plan.customMonthlyPriceUSD, settings, 2),
        note: t('home.plan.customNote', { price: settings.plan.customMonthlyPriceUSD })
      };
    }
    const tier = quota?.plan;
    if (tier && tier.status === 'identified') {
      return {
        tierName: tier.tierName,
        priceText: tier.officialPriceUSD !== null ? formatCost(tier.officialPriceUSD, settings, 2) : '$99.99–$199.99',
        note:
          tier.officialPriceUSD !== null
            ? t('home.plan.perMonth', { price: tier.officialPriceUSD })
            : tier.priceNote
      };
    }
    return {
      tierName: t('home.plan.unidentified'),
      priceText: '-',
      note: t('home.plan.unidentifiedNote')
    };
  }, [settings, quota, planCatalog, t]);

  const periodItems = [
    { label: t('home.period.all'), bucket: periods.all },
    { label: t('home.period.today'), bucket: periods.today },
    { label: t('home.period.month'), bucket: periods.month },
    { label: t('home.period.year'), bucket: periods.year }
  ];

  const monthLabelByCol = useMemo(() => {
    const map = new Map<number, string>();
    for (const m of monthMarkers) map.set(m.col, m.label);
    return map;
  }, [monthMarkers]);

  const accountOptions = useMemo(
    () => [
      { value: 'all', label: t('home.filter.allAccounts') },
      ...overview.accounts.map((a) => ({ value: a, label: a }))
    ],
    [overview.accounts, t]
  );

  const scopeDesc =
    source === 'all'
      ? t('home.scope.all')
      : source === 'desktop'
      ? t('home.scope.desktop')
      : t('home.scope.cli');

  const weekdayLabels = useMemo(
    () =>
      locale === 'en'
        ? ['Mon', 'Wed', 'Fri', 'Sun']
        : locale === 'zh-TW'
        ? ['週一', '週三', '週五', '週日']
        : ['周一', '周三', '周五', '周日'],
    [locale]
  );

  const handleCellEnter = (e: React.MouseEvent<HTMLDivElement>, date: string, data: HeatmapDay | null) => {
    const cardEl = heatCardRef.current;
    if (!cardEl) return;
    const cardRect = cardEl.getBoundingClientRect();
    const cellRect = e.currentTarget.getBoundingClientRect();
    const relX = cellRect.left - cardRect.left + cellRect.width / 2;
    const relY = cellRect.top - cardRect.top;
    setHoverCell({
      date,
      data,
      left: relX,
      top: relY,
      flipX: relX > cardRect.width * 0.65
    });
  };

  const handleSaveCustomPlanPrice = async () => {
    const num = Number(planPriceInput);
    if (!Number.isFinite(num) || num < 0) return;
    setSavingPlan(true);
    try {
      await onSaveSettings({
        plan: { ...settings.plan, mode: 'custom', customMonthlyPriceUSD: Number(num.toFixed(2)) }
      });
      setEditingPlanPrice(false);
    } finally {
      setSavingPlan(false);
    }
  };

  return (
    <div className="stack-lg">
      {/* 1. 一体化五等分通栏 KPI 大卡 */}
      <section className="kpi-strip" aria-label={t('home.kpi.aria')}>
        <div className="kpi-cell">
          <div className="kpi-value mono">{formatTokens(summaryCards.totalTokens)}</div>
          <div className="kpi-label">{t('home.kpi.totalTokens')}</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-value mono">{formatTokens(summaryCards.peakDayTokens)}</div>
          <div className="kpi-label">{t('home.kpi.peakDay')}</div>
          {summaryCards.peakDayDate && <div className="kpi-sub mono">{summaryCards.peakDayDate}</div>}
        </div>
        <div className="kpi-cell">
          <div className="kpi-value mono">{formatDuration(summaryCards.longestTaskSec)}</div>
          <div className="kpi-label">{t('home.kpi.longestTask')}</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-value mono">{t('home.daysUnit', { n: summaryCards.longestStreakDays })}</div>
          <div className="kpi-label">{t('home.kpi.longestStreak')}</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-value mono">{t('home.daysUnit', { n: summaryCards.currentStreakDays })}</div>
          <div className="kpi-label">{t('home.kpi.currentStreak')}</div>
        </div>
      </section>

      {/* 2. 统计筛选栏 */}
      <div className="row-between">
        <span className="muted" style={{ fontSize: 12 }}>
          {scopeDesc}
          {account !== 'all' ? ` · ${account}` : ''}
        </span>

        <div className="row" style={{ flexWrap: 'wrap' }}>
          <div className="segmented">
            <button className={`seg-btn ${source === 'all' ? 'active' : ''}`} onClick={() => onSourceChange('all')}>
              {t('home.filter.allSources')}
            </button>
            <button className={`seg-btn ${source === 'desktop' ? 'active' : ''}`} onClick={() => onSourceChange('desktop')}>
              {t('home.filter.desktop')}
            </button>
            <button className={`seg-btn ${source === 'cli' ? 'active' : ''}`} onClick={() => onSourceChange('cli')}>
              {t('home.filter.cli')}
            </button>
          </div>
          <div style={{ minWidth: 155 }}>
            <CustomSelect
              value={account}
              options={accountOptions}
              onChange={onAccountChange}
              ariaLabel={t('home.filter.accountAria')}
              searchable={false}
              align="right"
            />
          </div>
        </div>
      </div>

      {/* 3. 四周期汇总卡 */}
      <div className="grid-4">
        {periodItems.map((item) => (
          <div key={item.label} className="card card-compact">
            <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>{item.label}</div>
            <div className="mono" style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', marginBottom: 6 }}>
              {formatTokens(item.bucket.tokens)}
              <span className="faint" style={{ fontSize: 12, fontWeight: 500, marginLeft: 5 }}>tok</span>
            </div>
            <div className="muted mono" style={{ fontSize: 11, lineHeight: 1.5 }}>
              {formatCost(item.bucket.costUSD, settings, 2)} ·{' '}
              {t('home.period.dailyAvg', { cost: formatCost(item.bucket.dailyAvgCostUSD, settings, 2) })}
            </div>
            <div className="faint mono" style={{ fontSize: 11 }}>
              {t('home.period.cacheSaved', { cost: formatCost(item.bucket.savedUSD, settings, 2) })}
            </div>
          </div>
        ))}
      </div>

      {/* 4. 套餐价格参考卡 */}
      <section className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div className="row">
            <span className="card-title">{t('home.plan.title')}</span>
            <span className="badge accent">{planDisplay.tierName}</span>
          </div>

          <div className="segmented">
            <button
              className={`seg-btn ${settings.plan.mode === 'auto' && !editingPlanPrice ? 'active' : ''}`}
              onClick={() => {
                setEditingPlanPrice(false);
                onSaveSettings({ plan: { ...settings.plan, mode: 'auto' } });
              }}
            >
              {t('home.plan.auto')}
            </button>
            <button
              className={`seg-btn ${settings.plan.mode === 'custom' || editingPlanPrice ? 'active' : ''}`}
              onClick={() => setEditingPlanPrice((v) => !v)}
            >
              {t('home.plan.custom')}
            </button>
          </div>
        </div>

        <div className="row-between">
          <div>
            <div className="mono" style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.2 }}>
              {planDisplay.priceText}
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              {t('home.plan.monthCompare', {
                note: planDisplay.note,
                cost: formatCost(periods.month.costUSD, settings, 2),
                saved: formatCost(periods.month.savedUSD, settings, 2)
              })}
            </div>
          </div>

          {editingPlanPrice && (
            <div className="row" style={{ gap: 6 }}>
              <span className="muted" style={{ fontSize: 12 }}>{t('home.plan.customInputLabel')}</span>
              <input
                type="number"
                step="0.01"
                min={0}
                value={planPriceInput}
                onChange={(e) => setPlanPriceInput(e.target.value)}
                style={{ width: 88 }}
              />
              <button className="btn primary" onClick={handleSaveCustomPlanPrice} disabled={savingPlan}>
                {savingPlan ? t('home.plan.saving') : t('home.plan.apply')}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 5. 用量热力图 */}
      <section className="card" ref={heatCardRef} style={{ position: 'relative' }}>
        <div className="card-header">
          <div>
            <div className="card-title">{t('home.heatmap.title')}</div>
            <div className="card-subtitle">
              {t('home.heatmap.subtitle')}
              {overview.firstUseDate ? t('home.heatmap.firstUse', { date: overview.firstUseDate }) : ''}
            </div>
          </div>

          <div className="segmented">
            <button className={`seg-btn ${heatMetric === 'tokens' ? 'active' : ''}`} onClick={() => setHeatMetric('tokens')}>
              {t('home.heatmap.metricTokens')}
            </button>
            <button className={`seg-btn ${heatMetric === 'requests' ? 'active' : ''}`} onClick={() => setHeatMetric('requests')}>
              {t('home.heatmap.metricRequests')}
            </button>
            <button className={`seg-btn ${heatMetric === 'cost' ? 'active' : ''}`} onClick={() => setHeatMetric('cost')}>
              {t('home.heatmap.metricCost')}
            </button>
          </div>
        </div>

        <div className="heatmap-wrap" onMouseLeave={() => setHoverCell(null)}>
          <div className="heatmap-inner" style={{ '--hm-cols': weekColumns } as React.CSSProperties}>
            <div className="heatmap-months">
              {Array.from({ length: weekColumns }).map((_, col) => (
                <span key={col} style={{ whiteSpace: 'nowrap' }}>
                  {monthLabelByCol.get(col) || ''}
                </span>
              ))}
            </div>
            <div className="heatmap-body">
              <div className="heatmap-weekdays">
                <span />
                <span>{weekdayLabels[0]}</span>
                <span />
                <span>{weekdayLabels[1]}</span>
                <span />
                <span>{weekdayLabels[2]}</span>
                <span>{weekdayLabels[3]}</span>
              </div>
              <div className="heatmap-grid">
                {cells.map((cell) => {
                  const isSelected = selectedDay?.date === cell.date;
                  const isHovered = hoverCell?.date === cell.date;
                  return (
                    <div
                      key={cell.date}
                      className={`heatmap-cell ${isSelected ? 'selected' : ''} ${isHovered ? 'hovered' : ''}`}
                      style={{ background: getCellColor(cell.data) }}
                      onMouseEnter={(e) => handleCellEnter(e, cell.date, cell.data)}
                      onClick={() => {
                        if (!cell.data) {
                          setSelectedDay(null);
                          return;
                        }
                        setSelectedDay((prev) => (prev?.date === cell.date ? null : cell.data));
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {hoverCell && (
          <div
            className="floating-tooltip"
            style={{
              left: hoverCell.flipX ? undefined : Math.max(12, hoverCell.left + 12),
              right: hoverCell.flipX
                ? Math.max(12, (heatCardRef.current?.clientWidth || 600) - hoverCell.left + 12)
                : undefined,
              top: Math.max(12, hoverCell.top - 58)
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 3 }}>
              {formatDateWithWeekday(hoverCell.date, locale)}
            </div>
            <div className="muted mono" style={{ fontSize: 12 }}>
              {hoverCell.data
                ? t('home.heatmap.tooltipDay', {
                    tokens: formatTokens(hoverCell.data.tokens),
                    requests: hoverCell.data.requests,
                    cost: formatCost(hoverCell.data.costUSD, settings, 2)
                  })
                : t('home.heatmap.tooltipEmpty')}
            </div>
          </div>
        )}

        <div className="row-between" style={{ marginTop: 14 }}>
          <span className="faint mono" style={{ fontSize: 11 }}>
            {t('home.heatmap.summary', {
              requests: rangeTotals.requests,
              input: formatTokens(periods.all.inputTokens),
              output: formatTokens(periods.all.outputTokens),
              cache: formatTokens(periods.all.cacheReadTokens)
            })}
          </span>
          <div className="row" style={{ gap: 6 }}>
            <span className="faint" style={{ fontSize: 11 }}>{t('home.heatmap.less')}</span>
            {colors.map((c, idx) => (
              <span
                key={idx}
                style={{
                  width: 11,
                  height: 11,
                  borderRadius: 3,
                  background: idx === 0 ? emptyColor : c,
                  display: 'inline-block',
                  border: '1px solid var(--border-color)'
                }}
              />
            ))}
            <span className="faint" style={{ fontSize: 11 }}>{t('home.heatmap.more')}</span>
            <button className="btn subtle" onClick={() => setShowColorPicker((v) => !v)} style={{ marginLeft: 4 }}>
              <Palette size={12} />
              {t('home.heatmap.palette')}
            </button>
          </div>
        </div>

        {showColorPicker && (
          <div
            className="row"
            style={{
              marginTop: 12,
              paddingTop: 12,
              borderTop: '1px solid var(--border-color)',
              flexWrap: 'wrap'
            }}
          >
            <span className="muted" style={{ fontSize: 12 }}>{t('home.heatmap.presetLabel')}</span>
            {heatmapPresets.map((p) => (
              <button key={p.name} className="btn" onClick={() => onSaveSettings({ heatmapColors: p.colors })}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: p.colors[3], display: 'inline-block' }} />
                {p.name}
              </button>
            ))}
          </div>
        )}

        {selectedDay && (
          <div
            style={{
              marginTop: 14,
              padding: '14px 16px',
              background: 'var(--bg-subtle)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-color)'
            }}
          >
            <div className="row-between mono" style={{ marginBottom: 10 }}>
              <strong style={{ fontSize: 13 }}>
                {t('home.heatmap.detailTitle', { date: formatDateWithWeekday(selectedDay.date, locale) })}
              </strong>
              <span>
                {t('home.heatmap.detailStats', {
                  tokens: formatTokens(selectedDay.tokens),
                  requests: selectedDay.requests,
                  cost: formatCost(selectedDay.costUSD, settings, 3),
                  saved: formatCost(selectedDay.savedUSD, settings, 3)
                })}
              </span>
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              {Object.entries(selectedDay.byModel).map(([m, tok]) => (
                <span key={m} className="badge mono">
                  {m} · {formatTokens(tok)}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
