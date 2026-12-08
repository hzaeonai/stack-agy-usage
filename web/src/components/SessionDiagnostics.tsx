import React from 'react';
import { Sparkles, RefreshCw, Settings as SettingsIcon } from 'lucide-react';
import { useI18n } from '../i18n';
import type { AiDiagnosisResult, SessionDiagnostics, SessionUsageSignal } from '../types';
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
  aiEnabled = false,
  aiLoading = false,
  aiResult = null,
  onRunAi,
  onOpenAiSettings
}: {
  diagnostics: SessionDiagnostics;
  onOpenTurn?: (turn: number) => void;
  aiEnabled?: boolean;
  aiLoading?: boolean;
  aiResult?: AiDiagnosisResult | null;
  onRunAi?: (force?: boolean) => void;
  onOpenAiSettings?: () => void;
}) {
  const { t } = useI18n();
  const guidance = diagnostics.guidance;
  const aiDiag = aiResult?.ok ? aiResult.diagnosis : null;
  const driftBadgeClass = aiDiag?.driftRisk === 'high'
    ? 'badge warn'
    : aiDiag?.driftRisk === 'medium'
      ? 'badge accent'
      : 'badge ok';

  return (
    <section className="card card-compact diagnostic-panel" aria-label={t('diagnostics.ai.panelTitle')}>
      <div className="card-header diagnostic-header">
        <h2 className="card-title diagnostic-title">
          <Sparkles size={14} color="var(--accent)" aria-hidden="true" />
          {t('diagnostics.ai.panelTitle')}
        </h2>
        <div className="row" style={{ gap: 6 }}>
          {aiDiag && (
            <span className={driftBadgeClass}>{t(`diagnostics.ai.drift.${aiDiag.driftRisk}`)}</span>
          )}
          {onRunAi && (
            <button
              type="button"
              className="btn subtle"
              style={{ height: 24, padding: '0 9px', fontSize: 11 }}
              onClick={() => (aiEnabled ? onRunAi(Boolean(aiDiag)) : onOpenAiSettings?.())}
              disabled={aiLoading}
              title={aiEnabled ? t('diagnostics.ai.runTitle') : t('diagnostics.ai.configTitle')}
            >
              {aiLoading ? <RefreshCw size={11} className="spin-icon" /> : <Sparkles size={11} />}
              {aiLoading
                ? t('diagnostics.ai.running')
                : aiEnabled
                  ? (aiDiag ? t('diagnostics.ai.rerunBtn') : t('diagnostics.ai.runBtn'))
                  : t('diagnostics.ai.configBtn')}
            </button>
          )}
        </div>
      </div>

      {guidance && (
        <div className="diagnostic-metrics-strip mono" style={{ marginBottom: 6 }}>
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
      )}

      {aiResult && !aiResult.ok && (
        <div className="diagnostic-ai-error">
          <span>{aiResult.error || t('diagnostics.ai.failed')}</span>
          {aiResult.notConfigured && onOpenAiSettings && (
            <button type="button" className="btn subtle" style={{ height: 22, padding: '0 8px', fontSize: 11 }} onClick={onOpenAiSettings}>
              <SettingsIcon size={11} />
              {t('diagnostics.ai.openSettings')}
            </button>
          )}
        </div>
      )}

      {aiDiag ? (
        <div className="diagnostic-ai-card">
          <div style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.4 }}>{aiDiag.summary}</div>
          {aiDiag.driftAssessment && (
            <p className="diagnostic-ai-text muted">{aiDiag.driftAssessment}</p>
          )}
          {aiDiag.actions.length > 0 && (
            <ul className="diagnostic-ai-actions">
              {aiDiag.actions.map((act, idx) => (
                <li key={idx}>{act}</li>
              ))}
            </ul>
          )}
          {aiDiag.effortAdvice && (
            <div className="diagnostic-ai-effort">{aiDiag.effortAdvice}</div>
          )}
          <div className="diagnostic-ai-meta faint mono">
            <span>{aiResult?.model}</span>
            {aiResult?.latencyMs ? <span>· {aiResult.latencyMs}ms</span> : null}
            {aiResult?.turnCount ? <span>· {t('session.turns.turnBadge', { n: aiResult.turnCount })}</span> : null}
          </div>
        </div>
      ) : !aiResult?.error && (
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
          {aiEnabled ? t('diagnostics.ai.emptyReady') : t('diagnostics.ai.emptyUnconfigured')}
        </div>
      )}
    </section>
  );
}
