import React from 'react';
import { Activity, ArrowDownRight, ChevronDown, Compass } from 'lucide-react';
import { useI18n } from '../i18n';
import type { SessionDiagnostics, SessionUsageSignal } from '../types';
import { formatTokens } from '../utils/format';

type Finding = SessionDiagnostics['findings'][number];

function signalSummary(signal: SessionUsageSignal, t: ReturnType<typeof useI18n>['t']) {
  switch (signal.kind) {
    case 'cache-drop':
    case 'effort-cache-drop':
      return t('diagnostics.cache', {
        before: signal.beforePercent,
        after: signal.afterPercent,
        tokens: formatTokens(signal.extraInputTokens)
      });
    case 'long-context':
      return t('diagnostics.context', {
        count: signal.turns,
        context: formatTokens(signal.contextTokens),
        tokens: formatTokens(signal.inputTokens)
      });
    case 'many-calls':
      return t('diagnostics.calls', {
        count: signal.callCount,
        tokens: formatTokens(signal.inputTokens)
      });
    case 'large-tool-output':
      return t('diagnostics.tools', {
        tokens: formatTokens(signal.tokens),
        tool: signal.toolName
      });
    case 'heavy-thinking':
      return t('diagnostics.thinking', {
        tokens: formatTokens(signal.thinkingTokens),
        pct: signal.sharePercent
      });
    case 'context-surge':
      return t('diagnostics.surge', {
        delta: formatTokens(signal.deltaTokens),
        context: formatTokens(signal.contextTokens)
      });
    case 'drift-risk':
      return t('diagnostics.drift', {
        count: signal.callCount,
        tool: signal.toolName,
        repeat: signal.repeatCount
      });
  }
}

export function SessionDiagnosticAdvice({ finding }: { finding: Finding }) {
  const { t } = useI18n();
  return (
    <ul className="diagnostic-advice">
      {finding.signals.map((signal) => (
        <li key={signal.kind}>
          <div className="diagnostic-signal">
            <strong>{t(`diagnostics.label.${signal.kind}`)}</strong>
            <span className="mono">{signalSummary(signal, t)}</span>
          </div>
          <span className="muted">{t(`diagnostics.tip.${signal.kind}`)}</span>
        </li>
      ))}
    </ul>
  );
}

export function SessionDiagnosticsPanel({
  diagnostics,
  onOpenTurn
}: {
  diagnostics: SessionDiagnostics;
  onOpenTurn: (turn: number) => void;
}) {
  const { t } = useI18n();
  const [latest, ...older] = diagnostics.findings;
  const guidance = diagnostics.guidance;

  function renderFinding(finding: Finding, featured = false) {
    const primary = finding.signals[0];
    return (
      <div key={finding.turnNumber} className={`diagnostic-finding${featured ? ' is-latest' : ''}`}>
        <button
          type="button"
          className="diagnostic-jump"
          aria-label={`${t('diagnostics.openTurn', { n: finding.turnNumber })}: ${t(`diagnostics.label.${primary.kind}`)}`}
          onClick={() => onOpenTurn(finding.turnNumber)}
        >
          <span className="diagnostic-signal">
            <strong>{t(`diagnostics.label.${primary.kind}`)}</strong>
            <span className="mono">{signalSummary(primary, t)}</span>
            {finding.signals.length > 1 && (
              <span className="badge">{t('diagnostics.additional', { count: finding.signals.length - 1 })}</span>
            )}
          </span>
          <span className="diagnostic-turn">
            <span className="badge mono">{t('session.turns.turnBadge', { n: finding.turnNumber })}</span>
            <ArrowDownRight size={13} aria-hidden="true" />
          </span>
        </button>
        {featured && <p className="diagnostic-tip muted">{t(`diagnostics.tip.${primary.kind}`)}</p>}
      </div>
    );
  }

  const levelBadgeClass = guidance?.level === 'action'
    ? 'badge warn'
    : guidance?.level === 'watch'
      ? 'badge accent'
      : 'badge ok';

  return (
    <section className="card card-compact diagnostic-panel" aria-label={t('diagnostics.title')}>
      <div className="card-header diagnostic-header">
        <h2 className="card-title diagnostic-title">
          <Activity size={14} aria-hidden="true" />
          {t('diagnostics.title')}
        </h2>
        {guidance ? (
          <span className={levelBadgeClass}>{t(`diagnostics.guide.level.${guidance.level}`)}</span>
        ) : !latest ? (
          <span className="card-subtitle">{t(diagnostics.status === 'clear' ? 'diagnostics.clear' : 'diagnostics.limited')}</span>
        ) : null}
      </div>

      {guidance && (
        <div className="diagnostic-live-box">
          <div className="diagnostic-metrics-strip mono">
            {guidance.metrics.contextPercent !== null && (
              <span>{t('diagnostics.metric.ctx', { pct: Math.round(guidance.metrics.contextPercent) })}</span>
            )}
            {guidance.metrics.cacheHitRate !== null && (
              <span>{t('diagnostics.metric.cache', { pct: Math.round(guidance.metrics.cacheHitRate) })}</span>
            )}
            {guidance.metrics.thinkingShare !== null && (
              <span>{t('diagnostics.metric.think', { pct: guidance.metrics.thinkingShare })}</span>
            )}
            {guidance.metrics.recentTurnDelta !== null && (
              <span>
                {t('diagnostics.metric.delta', {
                  delta: `${guidance.metrics.recentTurnDelta >= 0 ? '+' : ''}${formatTokens(guidance.metrics.recentTurnDelta)}`
                })}
              </span>
            )}
          </div>
          {!latest && guidance.tips.length > 0 && (
            <ul className="diagnostic-guide-tips">
              {guidance.tips.map((tip, idx) => {
                const params: Record<string, string | number> = { ...(tip.params || {}) };
                if (tip.kind === 'scope' && typeof params.tokens === 'number') {
                  params.tokens = formatTokens(params.tokens);
                }
                return (
                  <li key={`${tip.kind}-${idx}`}>
                    <Compass size={12} aria-hidden="true" />
                    <span>{t(`diagnostics.guide.tip.${tip.kind}`, params)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {latest && renderFinding(latest, true)}
      {older.length > 0 && (
        <details className="diagnostic-older">
          <summary>
            <ChevronDown size={13} aria-hidden="true" />
            {t('diagnostics.more', { count: older.length })}
          </summary>
          <div className="diagnostic-history">{older.map((finding) => renderFinding(finding))}</div>
        </details>
      )}
    </section>
  );
}
