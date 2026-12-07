import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, List, ChevronRight } from 'lucide-react';
import type { ContextComposition, ContextCompositionBlock, ContextCompositionCategory, Settings } from '../types';
import { formatCost, formatTokens } from '../utils/format';
import { localizeContextBlock, localizeContextChildLabel, useI18n } from '../i18n';

interface ContextTreemapProps {
  composition: ContextComposition;
  cacheHitRate: number;
  cacheReadTokens: number;
  savedByCacheUSD: number;
  settings?: Partial<Settings>;
  height?: number;
  compact?: boolean;
  headerRight?: React.ReactNode;
}

interface LayoutRect {
  block: ContextCompositionBlock;
  x: number;
  y: number;
  w: number;
  h: number;
}

const CAT_COLORS: Record<ContextCompositionCategory['key'], string> = {
  system: '#8b5cf6',
  tools: '#0ea5e9',
  skills: '#6366f1',
  rules: '#f59e0b',
  files: '#10b981',
  tool_results: '#f97316',
  chat: '#3b82f6',
  free: '#94a3b8'
};

const CAT_KEY_TO_MSG = {
  system: 'ctx.cat.system',
  tools: 'ctx.cat.tools',
  skills: 'ctx.cat.skills',
  rules: 'ctx.cat.rules',
  files: 'ctx.cat.files',
  tool_results: 'ctx.cat.tool_results',
  chat: 'ctx.cat.chat',
  free: 'ctx.cat.free'
} as const;

/**
 * 标准 Squarified Treemap 布局（输入 0..100 百分比坐标系，保证无重叠且纵横比尽量方正）。
 */
function layoutSquarified(
  items: Array<{ block: ContextCompositionBlock; value: number }>,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): LayoutRect[] {
  const valid = items.filter((it) => it.value > 0);
  if (!valid.length || rw <= 0 || rh <= 0) return [];
  const total = valid.reduce((s, it) => s + it.value, 0);
  if (total <= 0) return [];

  const totalArea = rw * rh;
  const scaled = valid.map((it) => ({ ...it, area: (it.value / total) * totalArea }));
  const result: LayoutRect[] = [];

  const worstAspect = (row: typeof scaled, shortSide: number) => {
    if (!row.length || shortSide <= 0) return Infinity;
    const sum = row.reduce((s, r) => s + r.area, 0);
    const maxA = Math.max(...row.map((r) => r.area));
    const minA = Math.min(...row.map((r) => r.area));
    const s2 = shortSide * shortSide;
    return Math.max((s2 * maxA) / (sum * sum), (sum * sum) / (s2 * minA));
  };

  let x = rx;
  let y = ry;
  let w = rw;
  let h = rh;
  let idx = 0;

  while (idx < scaled.length) {
    const horizontalCut = w >= h;
    const shortSide = Math.min(w, h);
    const row: typeof scaled = [scaled[idx++]];

    while (idx < scaled.length) {
      const next = scaled[idx];
      if (worstAspect([...row, next], shortSide) <= worstAspect(row, shortSide)) {
        row.push(next);
        idx++;
      } else {
        break;
      }
    }

    const rowArea = row.reduce((s, r) => s + r.area, 0);
    if (horizontalCut) {
      const colW = rowArea / Math.max(h, 0.0001);
      let cy = y;
      for (const item of row) {
        const ih = item.area / Math.max(colW, 0.0001);
        result.push({ block: item.block, x, y: cy, w: colW, h: ih });
        cy += ih;
      }
      x += colW;
      w = Math.max(0, w - colW);
    } else {
      const rowH = rowArea / Math.max(w, 0.0001);
      let cx = x;
      for (const item of row) {
        const iw = item.area / Math.max(rowH, 0.0001);
        result.push({ block: item.block, x: cx, y, w: iw, h: rowH });
        cx += iw;
      }
      y += rowH;
      h = Math.max(0, h - rowH);
    }
  }

  return result;
}

export const ContextTreemap: React.FC<ContextTreemapProps> = ({
  composition,
  cacheHitRate,
  cacheReadTokens,
  savedByCacheUSD,
  settings,
  height = 228,
  compact = false,
  headerRight
}) => {
  const { t } = useI18n();
  const [viewMode, setViewMode] = useState<'treemap' | 'list'>('treemap');
  const [selectedBlock, setSelectedBlock] = useState<ContextCompositionBlock | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    block: ContextCompositionBlock;
    left: number;
    top: number;
    flipX: boolean;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [canvasWidth, setCanvasWidth] = useState<number>(compact ? 340 : 920);

  useEffect(() => {
    const el = canvasRef.current || containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = canvasRef.current?.clientWidth || containerRef.current?.clientWidth;
      if (w && w > 0) setCanvasWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode, compact]);

  const rects = useMemo(() => {
    const usedBlocks = composition.blocks
      .filter((b) => b.category !== 'free' && b.tokens > 0)
      .sort((a, b) => b.tokens - a.tokens);
    const freeBlock = composition.blocks.find((b) => b.category === 'free' && b.tokens > 0);
    const usedItems = usedBlocks.map((b) => ({ block: b, value: b.tokens }));

    if (!usedItems.length && freeBlock) {
      return [{ block: freeBlock, x: 0, y: 0, w: 100, h: 100 }];
    }
    if (!freeBlock) {
      return layoutSquarified(usedItems, 0, 0, 100, 100);
    }

    const usedSum = usedBlocks.reduce((acc, b) => acc + b.tokens, 0);
    const totalSum = usedSum + freeBlock.tokens;
    const realUsedPct = totalSum > 0 ? (usedSum / totalSum) * 100 : 0;
    const usedW = Math.max(compact ? 44 : 38, Math.min(88, realUsedPct));

    const leftRects = layoutSquarified(usedItems, 0, 0, usedW, 100);
    return [...leftRects, { block: freeBlock, x: usedW, y: 0, w: 100 - usedW, h: 100 }];
  }, [composition.blocks, compact]);

  const pct = composition.usedPercent;
  const healthBadge =
    pct >= 88
      ? { label: t('ctx.health.tight'), cls: 'danger' }
      : pct >= 70
      ? { label: t('ctx.health.high'), cls: 'warn' }
      : { label: t('ctx.health.healthy'), cls: 'ok' };

  const handleMouseMove = (e: React.MouseEvent, block: ContextCompositionBlock) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const relY = e.clientY - rect.top;
    setHoverInfo({
      block,
      left: relX,
      top: relY,
      flipX: relX > rect.width * 0.62
    });
  };

  const selectedLoc = selectedBlock ? localizeContextBlock(selectedBlock, t) : null;
  const hoverLoc = hoverInfo ? localizeContextBlock(hoverInfo.block, t) : null;

  return (
    <section className={`card ${compact ? 'card-compact' : ''} treemap-card`} ref={containerRef}>
      {/* 头部标题行 */}
      <div className="row-between" style={{ marginBottom: compact ? 10 : 14 }}>
        <div className="row" style={{ gap: 8 }}>
          <span className="card-title">{t('ctx.title')}</span>
          <span className="badge" style={{ fontSize: 10 }}>
            {composition.source === 'official' ? t('ctx.sourceOfficial') : t('ctx.sourceEstimated')}
          </span>
        </div>
        {headerRight}
      </div>

      {/* 顶部双栏核心读数 */}
      <div className="treemap-summary">
        <div className="treemap-summary-left">
          <div className="row" style={{ gap: 6, marginBottom: 4 }}>
            <span className="muted" style={{ fontSize: 12 }}>{t('ctx.usedLabel')}</span>
            <span className={`badge ${healthBadge.cls}`}>{healthBadge.label}</span>
          </div>
          <div className="mono" style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: compact ? 22 : 28, fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.1 }}>
              {formatTokens(composition.usedTokens)}
            </span>
            <span className="muted" style={{ fontSize: compact ? 12 : 13 }}>
              / {formatTokens(composition.maxTokens)} token
            </span>
          </div>
          <div className="faint mono" style={{ fontSize: 11, marginTop: 4 }}>
            {t('ctx.usedSummary', {
              pct: composition.usedPercent,
              reqs: composition.estimatedRemainingRequests
            })}
          </div>
        </div>

        <div className="treemap-summary-right">
          <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{t('ctx.cacheLabel')}</div>
          <div className="mono" style={{ display: 'flex', alignItems: 'baseline', gap: 6, justifyContent: compact ? 'flex-start' : 'flex-end' }}>
            <span style={{ fontSize: compact ? 20 : 26, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.1, color: 'var(--text-main)' }}>
              {cacheHitRate.toFixed(2)}%
            </span>
            <span className="muted" style={{ fontSize: 12 }}>{t('ctx.cacheHit')}</span>
          </div>
          <div className="progress-track" style={{ height: 5, marginTop: 8, marginBottom: 6 }}>
            <div className="progress-fill ok" style={{ width: `${Math.min(100, cacheHitRate)}%` }} />
          </div>
          <div className="faint mono" style={{ fontSize: 11 }}>
            {t('ctx.cacheSub', {
              tokens: formatTokens(cacheReadTokens),
              saved: formatCost(savedByCacheUSD, settings, 2)
            })}
          </div>
        </div>
      </div>

      {/* 树图 / 列表 主体 */}
      {viewMode === 'treemap' ? (
        <div
          ref={canvasRef}
          className="treemap-canvas"
          style={{ height }}
          onMouseLeave={() => setHoverInfo(null)}
        >
          {rects.map((r) => {
            const b = r.block;
            const loc = localizeContextBlock(b, t);
            const pxW = (r.w / 100) * canvasWidth - 5;
            const pxH = (r.h / 100) * height - 5;
            const showFull = pxH >= 48 && pxW >= 78;
            const showCompact = !showFull && pxH >= 19 && pxW >= 44;
            const isMicro = !showFull && !showCompact;
            const isSelected = selectedBlock?.id === b.id;
            return (
              <div
                key={b.id}
                className="treemap-cell-wrap"
                style={{
                  left: `${r.x}%`,
                  top: `${r.y}%`,
                  width: `${r.w}%`,
                  height: `${r.h}%`
                }}
              >
                <button
                  type="button"
                  className={`treemap-tile cat-${b.category} ${showCompact ? 'is-compact' : ''} ${isMicro ? 'is-micro' : ''} ${isSelected ? 'is-selected' : ''}`}
                  onMouseMove={(e) => handleMouseMove(e, b)}
                  onClick={() => {
                    if (b.children?.length) {
                      setSelectedBlock((prev) => (prev?.id === b.id ? null : b));
                    }
                  }}
                >
                  {showFull && (
                    <div className="treemap-tile-inner">
                      <div className="treemap-tile-title">{loc.title}</div>
                      <div className="treemap-tile-sub mono">
                        {formatTokens(b.tokens)} · {loc.subtitle}
                      </div>
                    </div>
                  )}
                  {showCompact && (
                    <div className="treemap-tile-inline">
                      <span className="treemap-tile-title">{loc.title}</span>
                      {pxW >= 108 && (
                        <span className="treemap-tile-inline-val mono">{formatTokens(b.tokens)}</span>
                      )}
                    </div>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="stack-sm" style={{ marginTop: 4 }}>
          {composition.categories
            .filter((c) => c.tokens > 0)
            .map((cat) => (
              <div key={cat.key} className="treemap-list-row">
                <div className="row-between mono" style={{ marginBottom: 4, fontSize: 12 }}>
                  <span className="row" style={{ gap: 7 }}>
                    <span className="treemap-dot" style={{ background: CAT_COLORS[cat.key] }} />
                    <strong style={{ fontWeight: 600 }}>{t(CAT_KEY_TO_MSG[cat.key])}</strong>
                  </span>
                  <span>
                    <strong>{formatTokens(cat.tokens)}</strong>
                    <span className="muted" style={{ marginLeft: 8 }}>{cat.percent}%</span>
                  </span>
                </div>
                <div className="progress-track" style={{ height: 6 }}>
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.min(100, cat.percent)}%`,
                      background: CAT_COLORS[cat.key]
                    }}
                  />
                </div>
              </div>
            ))}
        </div>
      )}

      {/* 点击下钻子明细 */}
      {selectedBlock && selectedLoc && selectedBlock.children.length > 0 && (
        <div className="treemap-drill">
          <div className="row-between" style={{ marginBottom: 8 }}>
            <div className="row" style={{ gap: 6 }}>
              <span className="treemap-dot" style={{ background: CAT_COLORS[selectedBlock.category] }} />
              <strong style={{ fontSize: 12 }}>{t('ctx.drillTitle', { title: selectedLoc.title })}</strong>
              <span className="faint mono" style={{ fontSize: 11 }}>
                {formatTokens(selectedBlock.tokens)} ({selectedBlock.percent}%)
              </span>
            </div>
            <button className="btn subtle" style={{ padding: '3px 9px', fontSize: 11 }} onClick={() => setSelectedBlock(null)}>
              {t('ctx.collapse')}
            </button>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {selectedBlock.children.map((ch, idx) => (
              <span key={idx} className="badge mono">
                {localizeContextChildLabel(ch.label, t)} · {formatTokens(ch.tokens)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 底部图例 + 视图切换 */}
      <div className="treemap-footer">
        <div className="treemap-legend mono">
          {composition.categories.map((cat) => (
            <span key={cat.key} className="treemap-legend-item">
              <span className="treemap-dot" style={{ background: CAT_COLORS[cat.key] }} />
              <span className="muted">{t(CAT_KEY_TO_MSG[cat.key])}</span>
              <strong>{formatTokens(cat.tokens)}</strong>
            </span>
          ))}
        </div>

        <div className="segmented" style={{ flexShrink: 0 }}>
          <button
            type="button"
            className={`seg-btn ${viewMode === 'treemap' ? 'active' : ''}`}
            style={{ padding: '4px 8px' }}
            onClick={() => setViewMode('treemap')}
            title={t('ctx.viewTreemap')}
          >
            <LayoutGrid size={13} />
          </button>
          <button
            type="button"
            className={`seg-btn ${viewMode === 'list' ? 'active' : ''}`}
            style={{ padding: '4px 8px' }}
            onClick={() => setViewMode('list')}
            title={t('ctx.viewList')}
          >
            <List size={13} />
          </button>
        </div>
      </div>

      {/* 悬浮 Tooltip */}
      {hoverInfo && hoverLoc && (
        <div
          className="floating-tooltip"
          style={{
            left: hoverInfo.flipX ? undefined : Math.max(8, hoverInfo.left + 12),
            right: hoverInfo.flipX ? Math.max(8, (containerRef.current?.clientWidth || 300) - hoverInfo.left + 12) : undefined,
            top: Math.max(8, hoverInfo.top - 12)
          }}
        >
          <div className="row-between" style={{ gap: 12, marginBottom: 4 }}>
            <span className="row" style={{ gap: 6 }}>
              <span className="treemap-dot" style={{ background: CAT_COLORS[hoverInfo.block.category] }} />
              <strong>{hoverLoc.title}</strong>
            </span>
            <span className="badge mono">{hoverInfo.block.percent}%</span>
          </div>
          <div className="muted mono" style={{ fontSize: 11 }}>
            {t(CAT_KEY_TO_MSG[hoverInfo.block.category])} · {formatTokens(hoverInfo.block.tokens)} tokens
          </div>
          {hoverInfo.block.children.length > 0 && (
            <div className="stack-sm" style={{ gap: 3, marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--border-color)' }}>
              {hoverInfo.block.children.slice(0, 4).map((ch, idx) => (
                <div key={idx} className="row-between mono" style={{ fontSize: 11, gap: 10 }}>
                  <span className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 150 }}>
                    {localizeContextChildLabel(ch.label, t)}
                  </span>
                  <span>{formatTokens(ch.tokens)}</span>
                </div>
              ))}
              {hoverInfo.block.children.length > 4 && (
                <div className="faint row" style={{ fontSize: 10, gap: 2 }}>
                  <ChevronRight size={10} /> {t('ctx.tooltipClickMore', { n: hoverInfo.block.children.length })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
