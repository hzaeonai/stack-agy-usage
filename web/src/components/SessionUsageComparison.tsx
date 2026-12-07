import React, { useEffect, useState } from 'react';
import { Columns2 } from 'lucide-react';
import { CustomSelect, type SelectOption } from './CustomSelect';
import { useI18n } from '../i18n';
import type { SessionSnapshot, SessionUsageStats } from '../types';

type BaselineResult = { id: string; snap: SessionSnapshot | null };

export function SessionUsageComparison({ current, options, callTool }: {
  current: SessionSnapshot;
  options: SelectOption[];
  callTool: <T = unknown>(name: string, args?: Record<string, unknown>) => Promise<T>;
}) {
  const { t, locale } = useI18n();
  const [baselineId, setBaselineId] = useState('');
  const [result, setResult] = useState<BaselineResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const distinctId = baselineId !== current.conversationId ? baselineId : '';
  const loading = Boolean(distinctId && result?.id !== distinctId);
  const baseline = distinctId && result?.id === distinctId ? result.snap : null;
  const choices = options.filter((option) => option.value !== current.conversationId);
  const formatter = new Intl.NumberFormat(locale);
  const deltaFormatter = new Intl.NumberFormat(locale, { signDisplay: 'exceptZero' });

  useEffect(() => {
    if (!distinctId) return;
    let active = true;
    callTool<SessionSnapshot>('app_get_session_snapshot', { conversationId: distinctId })
      .then((snap) => {
        if (active) setResult({ id: distinctId, snap: snap?.ok && snap.conversationId === distinctId ? snap : null });
      })
      .catch(() => {
        if (active) setResult({ id: distinctId, snap: null });
      });
    return () => { active = false; };
  }, [distinctId, callTool, attempt]);

  const rows: { key: keyof SessionUsageStats; label: string }[] = [
    { key: 'inputTokens', label: t('compare.input') },
    { key: 'callCount', label: t('compare.calls') },
    { key: 'totalTokens', label: t('compare.total') }
  ];
  const value = (number: number | null | undefined) => number == null ? '—' : formatter.format(number);

  return (
    <section className="card card-compact diagnostic-panel" aria-label={t('compare.title')}>
      <div className="card-header usage-comparison-header">
        <h2 className="card-title diagnostic-title">
          <Columns2 size={14} aria-hidden="true" />
          {t('compare.title')}
        </h2>
        {choices.length > 0 ? (
          <div className="usage-comparison-select">
            <CustomSelect
              value={distinctId}
              options={choices}
              onChange={(id) => { if (id !== distinctId) { setResult(null); setBaselineId(id); } }}
              placeholder={t('compare.baseline')}
              ariaLabel={t('compare.baseline')}
              fullWidth
            />
          </div>
        ) : <p className="diagnostic-status muted">{t('compare.empty')}</p>}
      </div>
      {loading && <p role="status" className="diagnostic-status muted">{t('session.loading')}</p>}
      {!loading && distinctId && !baseline && (
        <div className="row diagnostic-status">
          <span role="status">{t('compare.failed')}</span>
          <button type="button" className="btn subtle" onClick={() => { setResult(null); setAttempt((n) => n + 1); }}>
            {t('compare.retry')}
          </button>
        </div>
      )}
      {baseline && (
        <>
          <dl className="usage-comparison-values">
            <div><dt>{t('compare.before')}</dt><dd>{baseline.title}</dd></div>
            <div><dt>{t('compare.after')}</dt><dd>{current.title}</dd></div>
          </dl>
          <div className="table-wrap">
            <table className="data-table usage-comparison-table">
              <thead><tr>
                <th scope="col">{t('compare.metric')}</th>
                <th scope="col" className="num-col">{t('compare.before')}</th>
                <th scope="col" className="num-col">{t('compare.after')}</th>
                <th scope="col" className="num-col">{t('compare.delta')}</th>
              </tr></thead>
              <tbody>{rows.map(({ key, label }) => {
                const before = baseline.usageStats?.[key];
                const after = current.usageStats?.[key];
                return (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    <td className="mono num-col">{value(before)}</td>
                    <td className="mono num-col">{value(after)}</td>
                    <td className="mono num-col">{before == null || after == null ? '—' : deltaFormatter.format(after - before)}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          <p className="diagnostic-status muted">{t('compare.note')}</p>
        </>
      )}
    </section>
  );
}
