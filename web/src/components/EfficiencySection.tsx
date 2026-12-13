import React, { useState } from 'react';
import type { EfficiencyBucket, Settings } from '../types';
import { formatCost, formatDuration, formatTokens } from '../utils/format';

interface EfficiencySectionProps {
  efficiency?: {
    today: EfficiencyBucket;
    week: EfficiencyBucket;
    month: EfficiencyBucket;
    all: EfficiencyBucket;
  };
  settings: Settings;
}

type EffPeriod = 'today' | 'week' | 'month' | 'all';

interface DonutSeg {
  label: string;
  value: number;
  pct: number;
  main: string;
  extra?: string;
  color: string;
}

const RANK_COLORS = ['#6d28d9', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#14b8a6', '#8b5cf6', '#0ea5e9', '#f97316', '#64748b'];

const NativeDonut: React.FC<{
  segments: DonutSeg[];
  centerTop: string;
  centerSub: string;
}> = ({ segments, centerTop, centerSub }) => {
  const r = 46;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const visible = segments.filter((s) => s.value > 0);

  return (
    <div className="donut-layout">
      <div className="donut-svg-wrap">
        <svg viewBox="0 0 120 120" width="124" height="124">
          <circle cx="60" cy="60" r={r} fill="none" stroke="var(--bg-subtle)" strokeWidth="12" />
          {visible.map((seg) => {
            const len = (seg.pct / 100) * circ;
            const el = (
              <circle
                key={seg.label}
                cx="60"
                cy="60"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth="12"
                strokeDasharray={`${len.toFixed(2)} ${circ.toFixed(2)}`}
                strokeDashoffset={(-offset).toFixed(2)}
                transform="rotate(-90 60 60)"
              />
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="donut-center">
          <div className="donut-center-val mono">{centerTop}</div>
          <div className="donut-center-sub">{centerSub}</div>
        </div>
      </div>

      <div className="donut-legend">
        {segments.map((seg) => (
          <div key={seg.label} className="donut-legend-row">
            <span className="row" style={{ gap: 7, minWidth: 0 }}>
              <span className="legend-dot" style={{ background: seg.color }} />
              <span className="legend-name">{seg.label}</span>
            </span>
            <span className="mono legend-vals">
              <strong>{seg.main}</strong>
              {seg.extra ? <span className="faint"> · {seg.extra}</span> : null}
              <span className="muted" style={{ minWidth: 34, textAlign: 'right', display: 'inline-block' }}>
                {Math.round(seg.pct)}%
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const EfficiencySection: React.FC<EfficiencySectionProps> = ({ efficiency, settings }) => {
  const [period, setPeriod] = useState<EffPeriod>('month');
  const [col3Mode, setCol3Mode] = useState<'skills' | 'workspaces'>('workspaces');

  if (!efficiency) return null;
  const bucket = efficiency[period] || efficiency.all;
  const periodLabels: Record<EffPeriod, string> = {
    today: '今日',
    week: '近 7 天',
    month: '近 30 天',
    all: '全部'
  };

  const totalSec = Math.max(0.01, bucket.timings.totalSec);
  const timeSegs: DonutSeg[] = [
    {
      label: '工具执行',
      value: bucket.timings.toolSec,
      pct: (bucket.timings.toolSec / totalSec) * 100,
      main: formatDuration(bucket.timings.toolSec),
      extra: `${bucket.toolCalls} 次`,
      color: '#f59e0b'
    },
    {
      label: '模型等待 (TTFT)',
      value: bucket.timings.waitSec,
      pct: (bucket.timings.waitSec / totalSec) * 100,
      main: formatDuration(bucket.timings.waitSec),
      extra: `${bucket.requests} 次`,
      color: '#3b82f6'
    },
    {
      label: '模型回复',
      value: bucket.timings.replySec,
      pct: (bucket.timings.replySec / totalSec) * 100,
      main: formatDuration(bucket.timings.replySec),
      extra: bucket.avgTps ? `${bucket.avgTps} t/s` : '',
      color: '#10b981'
    },
    {
      label: '模型思考',
      value: bucket.timings.thinkSec,
      pct: (bucket.timings.thinkSec / totalSec) * 100,
      main: formatDuration(bucket.timings.thinkSec),
      extra: formatTokens(bucket.tokenBreakdown.thinking),
      color: '#8b5cf6'
    }
  ];

  const totalTok = Math.max(1, bucket.tokenBreakdown.total);
  const tokenSegs: DonutSeg[] = [
    {
      label: '缓存读取',
      value: bucket.tokenBreakdown.cacheRead,
      pct: (bucket.tokenBreakdown.cacheRead / totalTok) * 100,
      main: formatTokens(bucket.tokenBreakdown.cacheRead),
      extra: `省 ${formatCost(bucket.savedUSD, settings, 2)}`,
      color: '#10b981'
    },
    {
      label: '未缓存输入',
      value: bucket.tokenBreakdown.input,
      pct: (bucket.tokenBreakdown.input / totalTok) * 100,
      main: formatTokens(bucket.tokenBreakdown.input),
      color: '#3b82f6'
    },
    {
      label: '思考 Token',
      value: bucket.tokenBreakdown.thinking,
      pct: (bucket.tokenBreakdown.thinking / totalTok) * 100,
      main: formatTokens(bucket.tokenBreakdown.thinking),
      color: '#8b5cf6'
    },
    {
      label: '回复输出',
      value: bucket.tokenBreakdown.reply,
      pct: (bucket.tokenBreakdown.reply / totalTok) * 100,
      main: formatTokens(bucket.tokenBreakdown.reply),
      color: '#f59e0b'
    }
  ];

  const maxTool = Math.max(1, ...bucket.topTools.map((t) => t.count));
  const maxCmd = Math.max(1, ...bucket.topCommands.map((c) => c.count));
  const maxSkill = Math.max(1, ...bucket.topSkills.map((s) => s.count));
  const maxWs = Math.max(0.0001, ...bucket.byWorkspace.map((w) => w.costUSD));

  return (
    <div className="stack-lg">
      <div className="row-between">
        <div>
          <div className="card-title">耗时分布与工具效率</div>
          <div className="card-subtitle">
            {periodLabels[period]} · 活跃 {formatDuration(bucket.timings.totalSec)} · 工具 {bucket.toolCalls} 次
            {bucket.avgTps ? ` · 纯解码均速 ${bucket.avgTps} tok/s` : ''}
            {bucket.p95TtftSec != null ? ` · P95 首字 ${bucket.p95TtftSec}s` : ''}
          </div>
        </div>
        <div className="segmented">
          {(['today', 'week', 'month', 'all'] as EffPeriod[]).map((p) => (
            <button
              key={p}
              type="button"
              className={`seg-btn ${period === p ? 'active' : ''}`}
              onClick={() => setPeriod(p)}
            >
              {periodLabels[p]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <span className="card-title">活跃耗时分布</span>
            <span className="card-subtitle mono">
              {bucket.avgTps ? `${bucket.avgTps} tok/s` : '—'}
            </span>
          </div>
          <NativeDonut
            segments={timeSegs}
            centerTop={formatDuration(bucket.timings.totalSec)}
            centerSub="活跃时长"
          />
        </section>

        <section className="card">
          <div className="card-header">
            <span className="card-title">Token 构成</span>
            <span className="card-subtitle mono">
              {formatCost(bucket.costUSD, settings, 2)}
            </span>
          </div>
          <NativeDonut
            segments={tokenSegs}
            centerTop={formatTokens(bucket.tokenBreakdown.total)}
            centerSub="总 Token"
          />
        </section>
      </div>

      <div className="grid-3">
        <section className="card">
          <div className="card-header">
            <span className="card-title">工具调用 TOP 10</span>
            <span className="card-subtitle mono">{bucket.toolCalls} 次</span>
          </div>
          {bucket.topTools.length ? (
            <div className="stack-sm">
              {bucket.topTools.map((item, idx) => (
                <div key={item.name} className="rank-item">
                  <div className="row-between" style={{ fontSize: 12 }}>
                    <span className="row" style={{ gap: 6, minWidth: 0 }}>
                      <span className="legend-dot" style={{ background: RANK_COLORS[idx % RANK_COLORS.length] }} />
                      <span className="mono truncate">{item.name}</span>
                    </span>
                    <span className="mono" style={{ whiteSpace: 'nowrap' }}>
                      {item.durationSec > 0 ? <span className="faint">{formatDuration(item.durationSec)} · </span> : null}
                      <strong>×{item.count}</strong>
                    </span>
                  </div>
                  <div className="progress-track" style={{ height: 4, marginTop: 4 }}>
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.max(4, Math.round((item.count / maxTool) * 100))}%`,
                        background: RANK_COLORS[idx % RANK_COLORS.length]
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="muted" style={{ padding: '16px 0', textAlign: 'center' }}>该时段暂无工具调用</div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <span className="card-title">终端命令 TOP 10</span>
            <span className="card-subtitle mono">
              {bucket.topCommands.reduce((s, c) => s + c.count, 0)} 次
            </span>
          </div>
          {bucket.topCommands.length ? (
            <div className="stack-sm">
              {bucket.topCommands.map((item, idx) => (
                <div key={item.name} className="rank-item">
                  <div className="row-between" style={{ fontSize: 12 }}>
                    <span className="row" style={{ gap: 6, minWidth: 0 }}>
                      <span className="legend-dot" style={{ background: RANK_COLORS[(idx + 2) % RANK_COLORS.length] }} />
                      <span className="mono truncate">{item.name}</span>
                    </span>
                    <strong className="mono">×{item.count}</strong>
                  </div>
                  <div className="progress-track" style={{ height: 4, marginTop: 4 }}>
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.max(4, Math.round((item.count / maxCmd) * 100))}%`,
                        background: RANK_COLORS[(idx + 2) % RANK_COLORS.length]
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="muted" style={{ padding: '16px 0', textAlign: 'center' }}>该时段暂无终端命令</div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <span className="card-title">{col3Mode === 'skills' ? '技能调用' : '项目分布'}</span>
            <div className="segmented">
              <button
                type="button"
                className={`seg-btn ${col3Mode === 'workspaces' ? 'active' : ''}`}
                onClick={() => setCol3Mode('workspaces')}
              >
                项目
              </button>
              <button
                type="button"
                className={`seg-btn ${col3Mode === 'skills' ? 'active' : ''}`}
                onClick={() => setCol3Mode('skills')}
              >
                技能
              </button>
            </div>
          </div>
          {col3Mode === 'skills' ? (
            bucket.topSkills.length ? (
              <div className="stack-sm">
                {bucket.topSkills.map((sk, idx) => (
                  <div key={sk.name} className="rank-item">
                    <div className="row-between" style={{ fontSize: 12 }}>
                      <span className="row" style={{ gap: 6, minWidth: 0 }}>
                        <span className="legend-dot" style={{ background: RANK_COLORS[(idx + 4) % RANK_COLORS.length] }} />
                        <span className="mono truncate">{sk.name}</span>
                      </span>
                      <strong className="mono">×{sk.count}</strong>
                    </div>
                    <div className="progress-track" style={{ height: 4, marginTop: 4 }}>
                      <div
                        className="progress-fill"
                        style={{
                          width: `${Math.max(6, Math.round((sk.count / maxSkill) * 100))}%`,
                          background: RANK_COLORS[(idx + 4) % RANK_COLORS.length]
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted" style={{ padding: '16px 0', textAlign: 'center' }}>该时段暂无技能加载</div>
            )
          ) : bucket.byWorkspace.length ? (
            <div className="stack-sm">
              {bucket.byWorkspace.slice(0, 8).map((w, idx) => (
                <div key={w.name} className="rank-item">
                  <div className="row-between" style={{ fontSize: 12 }}>
                    <span className="row" style={{ gap: 6, minWidth: 0 }}>
                      <span className="legend-dot" style={{ background: RANK_COLORS[idx % RANK_COLORS.length] }} />
                      <span className="truncate">{w.name}</span>
                    </span>
                    <span className="mono" style={{ whiteSpace: 'nowrap' }}>
                      <span className="faint">{w.sessions} 会话 · </span>
                      <strong>{formatCost(w.costUSD, settings, 2)}</strong>
                    </span>
                  </div>
                  <div className="progress-track" style={{ height: 4, marginTop: 4 }}>
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.max(4, Math.round((w.costUSD / maxWs) * 100))}%`,
                        background: RANK_COLORS[idx % RANK_COLORS.length]
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="muted" style={{ padding: '16px 0', textAlign: 'center' }}>暂无项目统计</div>
          )}
        </section>
      </div>
    </div>
  );
};
