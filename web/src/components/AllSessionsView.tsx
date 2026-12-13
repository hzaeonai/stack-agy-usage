import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { Settings, UsageSessionSummary } from '../types';
import { formatCost, formatDuration, formatTokens } from '../utils/format';

interface AllSessionsViewProps {
  sessions: UsageSessionSummary[];
  settings?: Settings;
  onSelectSession: (conversationId: string) => void;
}

export const AllSessionsView: React.FC<AllSessionsViewProps> = ({
  sessions,
  settings,
  onSelectSession
}) => {
  const [query, setQuery] = useState('');
  const [workspace, setWorkspace] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'cost' | 'tokens' | 'context'>('recent');

  const workspaces = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      map.set(s.workspace, (map.get(s.workspace) || 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [sessions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = sessions.filter((s) => {
      if (workspace !== 'all' && s.workspace !== workspace) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.workspace.toLowerCase().includes(q) ||
        s.modelLabel.toLowerCase().includes(q)
      );
    });
    const sorted = [...list];
    if (sortBy === 'cost') sorted.sort((a, b) => b.costUSD - a.costUSD);
    else if (sortBy === 'tokens') sorted.sort((a, b) => b.tokens - a.tokens);
    else if (sortBy === 'context') sorted.sort((a, b) => b.contextPercent - a.contextPercent);
    else sorted.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return sorted;
  }, [sessions, query, workspace, sortBy]);

  return (
    <section className="card card-flush">
      <div className="explorer-toolbar">
        <div className="explorer-search-wrap">
          <span className="explorer-search-icon"><Search size={13} /></span>
          <input
            type="text"
            className="explorer-search"
            placeholder="搜索会话标题、项目或模型..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="chip-row">
          <button
            type="button"
            className={`filter-chip ${workspace === 'all' ? 'active' : ''}`}
            onClick={() => setWorkspace('all')}
          >
            全部 {sessions.length}
          </button>
          {workspaces.map(([ws, cnt]) => (
            <button
              key={ws}
              type="button"
              className={`filter-chip ${workspace === ws ? 'active' : ''}`}
              onClick={() => setWorkspace(ws)}
            >
              {ws} <span className="faint">{cnt}</span>
            </button>
          ))}
        </div>

        <div className="segmented" style={{ marginLeft: 'auto' }}>
          <button className={`seg-btn ${sortBy === 'recent' ? 'active' : ''}`} onClick={() => setSortBy('recent')}>最近</button>
          <button className={`seg-btn ${sortBy === 'cost' ? 'active' : ''}`} onClick={() => setSortBy('cost')}>费用</button>
          <button className={`seg-btn ${sortBy === 'tokens' ? 'active' : ''}`} onClick={() => setSortBy('tokens')}>Token</button>
          <button className={`seg-btn ${sortBy === 'context' ? 'active' : ''}`} onClick={() => setSortBy('context')}>上下文</button>
        </div>
      </div>

      <div className="session-list-flat">
        {filtered.map((s) => {
          const tone = s.contextPercent >= 85 ? 'danger' : s.contextPercent >= 65 ? 'warn' : 'ok';
          return (
            <button
              key={s.conversationId}
              type="button"
              className="session-list-row"
              onClick={() => onSelectSession(s.conversationId)}
            >
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 8 }}>
                  <span className="session-row-title truncate" title={s.title}>{s.title}</span>
                  <span className="badge">{s.workspace}</span>
                  {s.compacted && <span className="badge accent">已压缩</span>}
                </div>
                <div className="muted mono truncate" style={{ fontSize: 11.5, marginTop: 3 }}>
                  {s.modelLabel} · {s.toolCalls} 工具 · {formatDuration(s.activeSec)}
                </div>
              </div>

              <div className="mono" style={{ fontSize: 11.5 }}>
                <div style={{ fontWeight: 600 }}>{formatTokens(s.tokens)} tok</div>
                <div className="faint">缓存命中 {s.cacheHitRate}%</div>
              </div>

              <div>
                <div className="row-between mono" style={{ fontSize: 11, marginBottom: 4 }}>
                  <span className="muted">{formatTokens(s.contextUsed)} / {formatTokens(s.contextMax)}</span>
                  <strong>{s.contextPercent}%</strong>
                </div>
                <div className="progress-track" style={{ height: 4 }}>
                  <div className={`progress-fill ${tone}`} style={{ width: `${Math.min(100, s.contextPercent)}%` }} />
                </div>
              </div>

              <div className="mono" style={{ textAlign: 'right', minWidth: 68, fontWeight: 600 }}>
                {settings ? formatCost(s.costUSD, settings, 2) : `$${s.costUSD.toFixed(2)}`}
              </div>
            </button>
          );
        })}
        {!filtered.length && (
          <div className="muted" style={{ textAlign: 'center', padding: 32 }}>
            暂无匹配的会话记录
          </div>
        )}
      </div>
    </section>
  );
};
