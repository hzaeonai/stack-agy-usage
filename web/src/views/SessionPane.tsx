import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCw,
  Gauge,
  Database,
  Coins,
  Layers,
  SlidersHorizontal,
  ArrowUpRight,
  Cpu,
  ChevronDown,
  Wrench
} from 'lucide-react';
import type { AiDiagnosisResult, SessionListItem, SessionSnapshot, Settings, UsageSessionSummary } from '../types';
import { formatCost, formatShortTime, formatTokens } from '../utils/format';
import { useI18n } from '../i18n';
import { CustomSelect } from '../components/CustomSelect';
import { ContextTreemap } from '../components/ContextTreemap';
import { SessionDiagnosticsPanel } from '../components/SessionDiagnostics';
import { SessionUsageComparison } from '../components/SessionUsageComparison';
import { AllSessionsView } from '../components/AllSessionsView';

interface SessionPaneProps {
  callTool: <T = unknown>(name: string, args?: Record<string, unknown>) => Promise<T>;
  initialConversationId?: string | null;
  allSessions?: UsageSessionSummary[];
  settingsOverview?: Settings;
  onOpenDashboard?: (targetTab?: 'context' | 'settings') => void;
  onSettingsLoaded?: (settings: Settings) => void;
  wide?: boolean;
}

export const SessionPane: React.FC<SessionPaneProps> = ({
  callTool,
  initialConversationId,
  allSessions,
  settingsOverview,
  onOpenDashboard,
  onSettingsLoaded,
  wide = false
}) => {
  const { t, locale } = useI18n();
  const [paneMode, setPaneMode] = useState<'detail' | 'all'>('detail');
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialConversationId || '');
  const [pinnedManual, setPinnedManual] = useState(false);
  const [snap, setSnap] = useState<SessionSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetKInput, setBudgetKInput] = useState('256');
  const [warnPctInput, setWarnPctInput] = useState('80');
  const [savingBudget, setSavingBudget] = useState(false);
  const [expandedTurn, setExpandedTurn] = useState<number | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiDiagnosisResult | null>(null);
  const lastAutoAiKeyRef = useRef<string>('');
  const latestRequest = useRef(0);
  const currentCidRef = useRef<string>('');
  const probingActiveRef = useRef(false);
  const turnHeaders = useRef(new Map<number, HTMLButtonElement>());

  const loadData = async (cid?: string, forceQuota = false, refreshList = true) => {
    const request = ++latestRequest.current;
    try {
      setError(null);
      const snapPromise = callTool<SessionSnapshot & { settings: Settings }>('app_get_session_snapshot', {
        ...(cid ? { conversationId: cid } : {}),
        forceQuotaRefresh: forceQuota
      });
      const [snapRes, listRes] = await Promise.all([
        snapPromise,
        refreshList ? callTool<{ sessions: SessionListItem[] }>('app_list_sessions', {}) : null
      ]);
      if (request !== latestRequest.current) return;
      if (Array.isArray(listRes?.sessions)) setSessions(listRes.sessions);
      setSnap(snapRes);
      if (snapRes?.conversationId) currentCidRef.current = snapRes.conversationId;
      if (snapRes?.latestAiDiagnosis?.ok) {
        setAiResult((prev) => {
          if (
            prev?.ok &&
            prev.conversationId === snapRes.conversationId &&
            Number(prev.generatedAtMs || 0) >= Number(snapRes.latestAiDiagnosis?.generatedAtMs || 0)
          ) {
            return prev;
          }
          return snapRes.latestAiDiagnosis || null;
        });
      }
      if (snapRes?.settings) onSettingsLoaded?.(snapRes.settings);
      if (snapRes?.conversationId && !cid) setSelectedId(snapRes.conversationId);
      if (snapRes?.context) {
        setBudgetKInput(String(Math.round(snapRes.context.softBudgetTokens / 1000)));
        setWarnPctInput(String(snapRes.context.warnPercent || 80));
      }
    } catch (err) {
      if (request === latestRequest.current) setError(err instanceof Error ? err.message : t('session.loadFailed'));
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    setPinnedManual(false);
    loadData(initialConversationId || undefined, false, true);
    return () => { latestRequest.current += 1; };
  }, [initialConversationId]);

  useEffect(() => {
    const syncActiveOnVisible = () => {
      if (document.visibilityState === 'visible' && !pinnedManual) {
        loadData(undefined, false, true);
      }
    };
    document.addEventListener('visibilitychange', syncActiveOnVisible);
    window.addEventListener('focus', syncActiveOnVisible);
    return () => {
      document.removeEventListener('visibilitychange', syncActiveOnVisible);
      window.removeEventListener('focus', syncActiveOnVisible);
    };
  }, [pinnedManual]);

  useEffect(() => {
    if (!autoRefresh) return;
    const sec = snap?.settings?.autoRefreshSec || 15;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadData(pinnedManual && selectedId ? selectedId : undefined, false, false);
      }
    }, sec * 1000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, pinnedManual, selectedId, snap?.settings?.autoRefreshSec]);

  // 轻量 3 秒探针：在跟随模式下，一旦用户在其他会话发消息或新建会话，立即切换上下文与列表
  useEffect(() => {
    if (!autoRefresh || pinnedManual) return;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible' || probingActiveRef.current) return;
      probingActiveRef.current = true;
      try {
        const hint = await callTool<{ activeConversationId?: string | null }>('app_get_active_session', {});
        const nextActive = typeof hint?.activeConversationId === 'string' ? hint.activeConversationId.trim() : '';
        if (nextActive && nextActive !== currentCidRef.current) {
          setExpandedTurn(null);
          await loadData(undefined, false, true);
        }
      } catch {
        // 探针失败时静默忽略，等待下一次轮询
      } finally {
        probingActiveRef.current = false;
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, pinnedManual, callTool]);

  const runAiDiagnosis = async (force = false) => {
    if (!snap?.ok || !snap.conversationId || aiLoading) return;
    setAiLoading(true);
    try {
      const res = await callTool<AiDiagnosisResult>('app_run_ai_diagnostics', {
        conversationId: snap.conversationId,
        force,
        locale
      });
      setAiResult(res);
    } catch (err) {
      setAiResult({
        ok: false,
        error: err instanceof Error ? err.message : t('diagnostics.ai.failed')
      });
    } finally {
      setAiLoading(false);
    }
  };

  useEffect(() => {
    if (!snap?.conversationId) return;
    setAiResult((prev) => {
      if (prev && prev.conversationId === snap.conversationId) return prev;
      return snap.latestAiDiagnosis?.ok ? snap.latestAiDiagnosis : null;
    });
    lastAutoAiKeyRef.current = '';
  }, [snap?.conversationId]);

  useEffect(() => {
    const aiCfg = snap?.settings?.aiDiagnostics;
    if (!snap?.ok || !aiCfg?.enabled || aiCfg.autoTrigger === 'manual' || aiLoading) return;
    if (/RUNNING/i.test(String(snap.status || ''))) return;
    const hasAlert = Boolean(snap.diagnostics?.findings?.length);
    if (aiCfg.autoTrigger === 'on_alert' && !hasAlert) return;
    const triggerKey = `${snap.conversationId}:${snap.turnCount}:${snap.stepCount}`;
    if (lastAutoAiKeyRef.current === triggerKey) return;
    lastAutoAiKeyRef.current = triggerKey;
    runAiDiagnosis(false);
  }, [snap?.conversationId, snap?.turnCount, snap?.stepCount, snap?.status, snap?.settings?.aiDiagnostics?.enabled, snap?.settings?.aiDiagnostics?.autoTrigger]);

  const handleSessionChange = (nextId: string) => {
    const isBackToActive = Boolean(snap?.activeConversationId && nextId === snap.activeConversationId);
    setPinnedManual(!isBackToActive);
    setSelectedId(nextId);
    setExpandedTurn(null);
    setSnap(null);
    setLoading(true);
    loadData(isBackToActive ? undefined : nextId, false);
  };

  const handleFollowCurrent = () => {
    setPinnedManual(false);
    setExpandedTurn(null);
    setSnap(null);
    setLoading(true);
    loadData(undefined, false, true);
  };

  const handleSaveBudget = async () => {
    if (!snap?.modelKey) return;
    const kVal = Number(budgetKInput);
    const wVal = Number(warnPctInput);
    if (!Number.isFinite(kVal) || kVal < 8) return;
    setSavingBudget(true);
    try {
      const existing = snap.settings?.modelBudgets || {};
      await callTool('app_save_settings', {
        settings: {
          modelBudgets: {
            ...existing,
            [snap.modelKey]: {
              softLimitTokens: Math.round(kVal * 1000),
              warnPercent: Number.isFinite(wVal) && wVal >= 10 && wVal <= 100 ? Math.round(wVal) : 80
            }
          }
        }
      });
      setEditingBudget(false);
      await loadData(selectedId || undefined, false);
    } finally {
      setSavingBudget(false);
    }
  };

  const sessionOptions = useMemo(() => {
    if (!sessions.length && snap?.conversationId) {
      return [
        {
          value: snap.conversationId,
          label: snap.title || snap.conversationId.slice(0, 8),
          badge: t('session.currentBadge')
        }
      ];
    }
    return sessions.map((s) => ({
      value: s.conversationId,
      label: s.title || s.conversationId.slice(0, 8),
      badge: s.source === 'cli' ? t('app.source.cli') : t('app.source.desktop'),
      dot: (s.status.includes('RUNNING') ? 'live' : 'idle') as 'live' | 'idle'
    }));
  }, [sessions, snap?.conversationId, snap?.title, t]);

  const settings = snap?.settings;
  const ctx = snap?.context;
  const modelsUsed = snap?.modelsUsed || [];
  const modelSwitchCount = snap?.modelSwitchCount || 0;
  const familySwitchCount = snap?.familySwitchCount ?? modelSwitchCount;
  const effortSwitchCount = snap?.effortSwitchCount ?? 0;
  const openDiagnosticTurn = (turn: number) => {
    const header = turnHeaders.current.get(turn);
    if (!header) return;
    setExpandedTurn(turn);
    header.focus({ preventScroll: true });
    header.scrollIntoView({ block: 'start' });
  };

  return (
    <div className={wide ? 'stack-lg' : 'stack-md'}>
      {/* 层级 1：会话定位与控制条 */}
      <div className="row-between">
        {wide && Array.isArray(allSessions) && allSessions.length > 0 && (
          <div className="segmented">
            <button
              type="button"
              className={`seg-btn ${paneMode === 'detail' ? 'active' : ''}`}
              onClick={() => setPaneMode('detail')}
            >
              当前会话
            </button>
            <button
              type="button"
              className={`seg-btn ${paneMode === 'all' ? 'active' : ''}`}
              onClick={() => setPaneMode('all')}
            >
              全部会话 ({allSessions.length})
            </button>
          </div>
        )}

        {paneMode === 'detail' && (
          <div style={{ flex: '0 1 360px', minWidth: 160, maxWidth: wide ? 360 : '100%' }}>
            <CustomSelect
              value={selectedId || snap?.conversationId || ''}
              options={sessionOptions}
              onChange={handleSessionChange}
              placeholder={t('session.selectPlaceholder')}
              ariaLabel={t('session.selectAria')}
              fullWidth
            />
          </div>
        )}

        {paneMode === 'detail' && (
        <div className="row" style={{ gap: 6 }}>
          {snap?.context?.compacted && (
            <span className="badge accent">已压缩</span>
          )}
          {pinnedManual && snap?.activeConversationId && selectedId !== snap.activeConversationId && (
            <button
              className="btn subtle"
              onClick={handleFollowCurrent}
              title={t('session.followCurrentTitle')}
            >
              {t('session.followCurrent')}
            </button>
          )}
          <button
            className="btn subtle"
            onClick={() => setAutoRefresh((v) => !v)}
            title={autoRefresh ? t('session.liveTitle') : t('session.pausedTitle')}
          >
            <span className={`live-dot ${autoRefresh ? '' : 'paused'}`} />
            {autoRefresh ? t('session.live') : t('session.paused')}
          </button>
          <button
            className="btn icon-only"
            onClick={() => loadData(pinnedManual && selectedId ? selectedId : undefined, false)}
            disabled={loading}
            title={t('session.refreshTitle')}
          >
            <RefreshCw size={13} />
          </button>
          {onOpenDashboard && !wide && (
            <button className="btn" onClick={() => onOpenDashboard('context')} title={t('session.openDashTitle')}>
              {t('session.openDash')}
              <ArrowUpRight size={13} />
            </button>
          )}
        </div>
        )}
      </div>

      {wide && paneMode === 'all' && Array.isArray(allSessions) ? (
        <AllSessionsView
          sessions={allSessions}
          settings={settings || settingsOverview}
          onSelectSession={(cid) => {
            setPaneMode('detail');
            handleSessionChange(cid);
          }}
        />
      ) : (
        <>

      {error && (
        <div className="card card-compact" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
          {error}
        </div>
      )}

      {loading && !snap && (
        <div className="card card-compact">
          <div className="muted">{t('session.loading')}</div>
        </div>
      )}

      {snap && !snap.ok && (
        <div className="card card-compact">
          <div className="muted">{snap.message || t('session.emptyFallback')}</div>
        </div>
      )}

      {snap?.ok && ctx && (
        <>
          {snap.diagnostics && (
            <SessionDiagnosticsPanel
              key={snap.conversationId}
              diagnostics={snap.diagnostics}
              onOpenTurn={openDiagnosticTurn}
              aiEnabled={Boolean(settings?.aiDiagnostics?.enabled)}
              aiLoading={aiLoading}
              aiResult={aiResult && (!aiResult.conversationId || aiResult.conversationId === snap.conversationId) ? aiResult : null}
              onRunAi={runAiDiagnosis}
              onOpenAiSettings={onOpenDashboard ? () => onOpenDashboard('settings') : undefined}
            />
          )}
          {modelsUsed.length > 1 && (
            <section className="card card-compact" aria-label={t('session.models.summary', { count: modelsUsed.length })}>
              <div className="session-models-header">
                <div className="card-title">{t('session.models.summary', { count: modelsUsed.length })}</div>
                <div className="row" style={{ gap: 6 }}>
                  {familySwitchCount > 0 && (
                    <span className="badge warn">{t('session.models.switchBadge', { n: familySwitchCount })}</span>
                  )}
                  {effortSwitchCount > 0 && (
                    <span className="badge accent">{t('session.models.effortSwitchBadge', { n: effortSwitchCount })}</span>
                  )}
                </div>
              </div>
              <ul className="session-models-list">
                {modelsUsed.map((model) => (
                  <li key={model.modelKey} className="badge mono">
                    {model.modelLabel} ×{model.callCount} · {formatCost(model.costUSD, settings)}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 层级 2：核心上下文窗口与 8 类官方细分 Treemap */}
          {ctx.composition && (
            <ContextTreemap
              composition={ctx.composition}
              cacheHitRate={snap.cacheHitRate}
              cacheReadTokens={snap.cacheReadTokens}
              savedByCacheUSD={snap.savedByCacheUSD}
              settings={settings}
              height={wide ? 264 : 204}
              compact={!wide}
              headerRight={
                <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <span className="badge accent">{snap.modelLabel}</span>
                  <button
                    className={`btn ${editingBudget ? 'primary' : 'subtle'}`}
                    style={{ height: 26, padding: '0 10px', fontSize: 11 }}
                    onClick={() => setEditingBudget((v) => !v)}
                  >
                    <SlidersHorizontal size={11} />
                    {t('session.budgetBtn')}
                  </button>
                </div>
              }
            />
          )}

          {/* 模型软预算与超限预警 */}
          {(editingBudget || ctx.isOverWarn) && (
            <section className="card card-compact">
              <div className="row-between" style={{ marginBottom: editingBudget ? 10 : 0 }}>
                <div className="row" style={{ gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: 12 }}>
                    {t('session.budgetTitle', {
                      budget: formatTokens(ctx.softBudgetTokens),
                      hostMax: formatTokens(ctx.hostMaxTokens)
                    })}
                  </span>
                  {ctx.isOverWarn && (
                    <span className="badge warn">{t('session.budgetWarn', { pct: ctx.warnPercent })}</span>
                  )}
                </div>
                {!editingBudget && (
                  <button className="btn subtle" onClick={() => setEditingBudget(true)}>
                    {t('session.budgetAdjust')}
                  </button>
                )}
              </div>

              {editingBudget && (
                <div className="row-between" style={{ paddingTop: 10, borderTop: '1px solid var(--border-color)' }}>
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    <label className="muted" style={{ fontSize: 12 }}>{t('session.budgetSoftK')}</label>
                    <input
                      type="number"
                      min={16}
                      max={2048}
                      value={budgetKInput}
                      onChange={(e) => setBudgetKInput(e.target.value)}
                      style={{ width: 76 }}
                    />
                    <label className="muted" style={{ fontSize: 12 }}>{t('session.budgetWarnPct')}</label>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={warnPctInput}
                      onChange={(e) => setWarnPctInput(e.target.value)}
                      style={{ width: 62 }}
                    />
                  </div>
                  <div className="row">
                    <button className="btn" onClick={() => setEditingBudget(false)}>
                      {t('session.cancel')}
                    </button>
                    <button className="btn primary" onClick={handleSaveBudget} disabled={savingBudget}>
                      {savingBudget ? t('session.saving') : t('session.save')}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 层级 3：本会话效率与费用小结 */}
          <div className={wide ? 'grid-4' : 'grid-2-tight'}>
            <div className="mini-stat-card">
              <div className="mini-stat-label">
                <Gauge size={12} />
                {t('session.stat.speed')}
              </div>
              <div className="mini-stat-value mono">
                {snap.tps !== null ? `${snap.tps} tok/s` : t('session.stat.turnsVal', { n: snap.turnCount })}
              </div>
              <div className="mini-stat-sub mono">
                {t('session.stat.turnStepSub', { turns: snap.turnCount, steps: snap.stepCount })}
              </div>
            </div>

            <div className="mini-stat-card">
              <div className="mini-stat-label">
                <Database size={12} />
                {t('session.stat.total')}
              </div>
              <div className="mini-stat-value mono">{formatTokens(snap.totalTokens)}</div>
              <div className="mini-stat-sub mono">
                {t('session.stat.ioSub', {
                  input: formatTokens(snap.inputTokens),
                  output: formatTokens(snap.outputTokens)
                })}
              </div>
            </div>

            <div className="mini-stat-card">
              <div className="mini-stat-label">
                <Coins size={12} />
                {t('session.stat.cost')}
              </div>
              <div className="mini-stat-value mono">{formatCost(snap.sessionCostUSD, settings)}</div>
              <div className="mini-stat-sub mono" style={{ color: 'var(--ok-text)' }}>
                {t('session.stat.savedSub', { cost: formatCost(snap.savedByCacheUSD, settings) })}
              </div>
            </div>

            <div className="mini-stat-card">
              <div className="mini-stat-label">
                <Cpu size={12} />
                {t('session.stat.thinking')}
              </div>
              <div className="mini-stat-value mono">{formatTokens(snap.thinkingTokens)}</div>
              <div className="mini-stat-sub mono">
                {t('session.stat.compactionSub', { n: ctx.compactionCount })}
              </div>
            </div>
          </div>

          {wide && <SessionUsageComparison current={snap} options={sessionOptions} callTool={callTool} />}

          {/* 层级 4：每轮上下文轨迹 */}
          <section className="card card-compact">
            <div className="card-header" style={{ marginBottom: 10 }}>
              <div className="row" style={{ gap: 6 }}>
                <Layers size={14} color="var(--accent)" />
                <span className="card-title">{t('session.turns.title')}</span>
              </div>
              <span className="faint" style={{ fontSize: 11 }}>
                {t('session.turns.hint', { n: snap.recentTurns.length })}
              </span>
            </div>

            {!snap.recentTurns.length ? (
              <div className="muted" style={{ fontSize: 12 }}>{t('session.turns.empty')}</div>
            ) : (
              <div className="stack-sm">
                {snap.recentTurns.map((turnItem) => {
                  const isOpen = expandedTurn === turnItem.turnNumber;
                  const fallbackLabel = t('session.turns.stepFallback', { step: turnItem.stepIndex });
                  return (
                    <div key={turnItem.turnNumber} className={`turn-item ${isOpen ? 'is-open' : ''}`}>
                      <button
                        type="button"
                        className="turn-header"
                        ref={(node) => {
                          if (node) turnHeaders.current.set(turnItem.turnNumber, node);
                          else turnHeaders.current.delete(turnItem.turnNumber);
                        }}
                        onClick={() => setExpandedTurn((prev) => (prev === turnItem.turnNumber ? null : turnItem.turnNumber))}
                        aria-expanded={isOpen}
                      >
                        <div className="turn-header-left">
                          <span className="badge mono" style={{ flexShrink: 0 }}>
                            {t('session.turns.turnBadge', { n: turnItem.turnNumber })}
                          </span>
                          <span className="turn-preview" title={turnItem.userPreview || fallbackLabel}>
                            {turnItem.userPreview || fallbackLabel}
                          </span>
                        </div>

                        <div className="row mono" style={{ gap: 6, flexShrink: 0 }}>
                          {turnItem.switchedFrom && (
                            <span
                              className={`badge ${turnItem.switchKind === 'effort' ? 'accent' : 'warn'}`}
                              title={t(
                                turnItem.switchKind === 'effort'
                                  ? 'session.turns.effortSwitchedFrom'
                                  : 'session.turns.switchedFrom',
                                { model: turnItem.switchedFrom }
                              )}
                            >
                              ⇄
                            </span>
                          )}
                          <span className="faint" style={{ fontSize: 11 }}>
                            {t('session.turns.stepCount', { n: turnItem.stepCount })}
                          </span>
                          <span style={{ fontWeight: 600, fontSize: 12 }}>
                            {turnItem.contextTokens !== null ? formatTokens(turnItem.contextTokens) : '-'}
                          </span>
                          {turnItem.deltaTokens !== null && (
                            <span className={`badge ${turnItem.deltaTokens > 0 ? 'warn' : 'ok'}`}>
                              {turnItem.deltaTokens >= 0 ? '+' : ''}
                              {formatTokens(turnItem.deltaTokens)}
                            </span>
                          )}
                          <ChevronDown size={13} className={`turn-chevron ${isOpen ? 'is-open' : ''}`} />
                        </div>
                      </button>

                      {isOpen && (
                        <div className="turn-detail">
                          {(turnItem.switchedFrom || (Array.isArray(turnItem.models) && turnItem.models.length > 0)) && (
                            <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                              {turnItem.switchedFrom && (
                                <span
                                  className={`badge ${turnItem.switchKind === 'effort' ? 'accent' : 'warn'}`}
                                  style={{ fontSize: 11 }}
                                >
                                  {t(
                                    turnItem.switchKind === 'effort'
                                      ? 'session.turns.effortSwitchedFrom'
                                      : 'session.turns.switchedFrom',
                                    { model: turnItem.switchedFrom }
                                  )}
                                </span>
                              )}
                              {Array.isArray(turnItem.models) && turnItem.models.map((tm) => (
                                <span key={tm.modelKey} className="badge accent mono" style={{ fontSize: 11 }}>
                                  {tm.modelLabel}{tm.callCount > 1 ? ` ×${tm.callCount}` : ''}
                                </span>
                              ))}
                            </div>
                          )}

                          {turnItem.userPreview && (
                            <div className="turn-prompt-box">
                              <div className="faint" style={{ fontSize: 10, marginBottom: 3 }}>
                                {t('session.turns.userPrompt', { time: formatShortTime(turnItem.createdAt) })}
                              </div>
                              <div style={{ fontSize: 12, lineHeight: 1.5 }}>{turnItem.userPreview}</div>
                            </div>
                          )}

                          <div className="turn-metrics-grid mono">
                            <div>
                              <span className="faint">{t('session.turns.input')}</span>
                              <strong>{formatTokens(turnItem.inputTokens)}</strong>
                            </div>
                            <div>
                              <span className="faint">{t('session.turns.cacheRead')}</span>
                              <strong style={{ color: 'var(--ok-text)' }}>{formatTokens(turnItem.cacheReadTokens)}</strong>
                            </div>
                            <div>
                              <span className="faint">{t('session.turns.outputThinking')}</span>
                              <strong>{formatTokens(turnItem.outputTokens)} / {formatTokens(turnItem.thinkingTokens)}</strong>
                            </div>
                            <div>
                              <span className="faint">{t('session.turns.costSpeed')}</span>
                              <strong>
                                {formatCost(turnItem.costUSD, settings, 4)}
                                {turnItem.avgTps ? ` · ${turnItem.avgTps} tok/s` : ''}
                              </strong>
                            </div>
                          </div>

                          <div style={{ marginTop: 8 }}>
                            <div className="row faint" style={{ fontSize: 11, gap: 4, marginBottom: 5 }}>
                              <Wrench size={11} />
                              <span>{t('session.turns.toolsTitle')}</span>
                            </div>
                            {!turnItem.tools.length ? (
                              <span className="muted" style={{ fontSize: 11 }}>{t('session.turns.noTools')}</span>
                            ) : (
                              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                                {turnItem.tools.map((tool) => (
                                  <span key={tool.name} className="badge mono">
                                    {tool.name} ×{tool.count}
                                    {tool.tokens > 0 ? ` · ${formatTokens(tool.tokens)}` : ''}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
        </>
      )}
    </div>
  );
};
