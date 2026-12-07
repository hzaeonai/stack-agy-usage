import React, { useEffect, useMemo, useState } from 'react';
import { Save, RotateCcw, Plus, Trash2 } from 'lucide-react';
import type { LanguageSetting, Settings } from '../types';
import { getLocaleNativeLabel, useI18n } from '../i18n';
import { CustomSelect } from '../components/CustomSelect';

interface BuiltinPricingItem {
  modelKey: string;
  displayName: string;
  inputPerMillion: number;
  outputPerMillion: number;
  cacheReadPerMillion: number;
}

interface SettingsViewProps {
  settings: Settings;
  builtinPricing: BuiltinPricingItem[];
  knownModels: Array<{ modelKey: string; modelLabel: string }>;
  planCatalog: Record<string, { key: string; name: string; monthlyPriceUSD: number; note: string }>;
  onSave: (nextSettings: Settings) => Promise<void>;
  onLanguageChange: (lang: LanguageSetting) => Promise<{ persisted: boolean }>;
  onRebuildCache: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  builtinPricing,
  knownModels,
  onSave,
  onLanguageChange,
  onRebuildCache
}) => {
  const { detectedHostLocale, t } = useI18n();
  const [draft, setDraft] = useState<Settings>(() => ({
    language: 'auto',
    ...JSON.parse(JSON.stringify(settings))
  }));
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [statusWarn, setStatusWarn] = useState(false);

  const [newBudgetModel, setNewBudgetModel] = useState('');
  const [newBudgetK, setNewBudgetK] = useState('256');
  const [newPricingModel, setNewPricingModel] = useState('');
  const [newPriceIn, setNewPriceIn] = useState('2.0');
  const [newPriceOut, setNewPriceOut] = useState('10.0');
  const [newPriceCache, setNewPriceCache] = useState('0.1');

  useEffect(() => {
    if (
      settings.language === 'auto' ||
      settings.language === 'en' ||
      settings.language === 'zh-CN' ||
      settings.language === 'zh-TW'
    ) {
      const next = settings.language;
      setDraft((prev) => ({
        ...prev,
        language: next
      }));
    }
  }, [settings.language]);

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg('');
    setStatusWarn(false);
    try {
      await onSave(draft);
      setStatusMsg(t('settings.savedMsg'));
    } catch (err) {
      setStatusWarn(true);
      setStatusMsg(err instanceof Error ? err.message : t('settings.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleSelectLanguage = async (val: string) => {
    const nextLang: LanguageSetting =
      val === 'en' || val === 'zh-CN' || val === 'zh-TW' ? val : 'auto';
    setDraft((prev) => ({ ...prev, language: nextLang }));
    setStatusMsg('');
    setStatusWarn(false);
    const res = await onLanguageChange(nextLang);
    if (res?.persisted) {
      setStatusWarn(false);
      setStatusMsg(t('settings.lang.saved'));
    } else {
      setStatusWarn(true);
      setStatusMsg(t('settings.lang.needRestart'));
    }
  };

  const addModelBudget = () => {
    const key = newBudgetModel.trim().toLowerCase();
    const kVal = Number(newBudgetK);
    if (!key || !Number.isFinite(kVal) || kVal < 8) return;
    setDraft((prev) => ({
      ...prev,
      modelBudgets: {
        ...prev.modelBudgets,
        [key]: { softLimitTokens: Math.round(kVal * 1000), warnPercent: 80 }
      }
    }));
    setNewBudgetModel('');
  };

  const addCustomPricing = () => {
    const key = newPricingModel.trim().toLowerCase();
    const inp = Number(newPriceIn);
    const outp = Number(newPriceOut);
    const cache = Number(newPriceCache);
    if (!key || !Number.isFinite(inp) || !Number.isFinite(outp)) return;
    setDraft((prev) => ({
      ...prev,
      customPricing: {
        ...prev.customPricing,
        [key]: {
          inputPerMillion: inp,
          outputPerMillion: outp,
          cacheReadPerMillion: Number.isFinite(cache) ? cache : 0
        }
      }
    }));
    setNewPricingModel('');
  };

  const mergedModelChoices = useMemo(
    () =>
      Array.from(
        new Map<string, string>([
          ...builtinPricing.map((b): [string, string] => [b.modelKey, b.displayName]),
          ...knownModels.map((k): [string, string] => [k.modelKey, k.modelLabel])
        ]).entries()
      ).map(([k, label]) => ({ value: k, label: `${label} (${k})` })),
    [builtinPricing, knownModels]
  );

  const languageOptions = useMemo(
    () => [
      {
        value: 'auto',
        label: t('settings.lang.auto', { detected: getLocaleNativeLabel(detectedHostLocale) })
      },
      { value: 'en', label: t('settings.lang.en') },
      { value: 'zh-CN', label: t('settings.lang.zhCN') },
      { value: 'zh-TW', label: t('settings.lang.zhTW') }
    ],
    [t, detectedHostLocale]
  );

  return (
    <div className="stack-lg">
      {/* 顶部保存条 */}
      <div className="row-between">
        <div>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{t('settings.title')}</div>
          <div className="muted" style={{ fontSize: 12 }}>{t('settings.subtitle')}</div>
        </div>
        <div className="row">
          {statusMsg && <span className={`badge ${statusWarn ? 'warn' : 'ok'}`}>{statusMsg}</span>}
          <button className="btn" onClick={onRebuildCache}>
            <RotateCcw size={12} />
            {t('settings.rebuildCache')}
          </button>
          <button className="btn primary" onClick={handleSave} disabled={saving}>
            <Save size={12} />
            {saving ? t('settings.savingBtn') : t('settings.saveBtn')}
          </button>
        </div>
      </div>

      {/* 分组 1：基础显示与数据源 */}
      <section className="card card-flush">
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border-color)', fontWeight: 600 }}>
          {t('settings.sec1.title')}
        </div>
        <div className="grouped-list">
          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.lang.title')}</span>
              <span className="grouped-desc">{t('settings.lang.desc')}</span>
            </div>
            <div style={{ minWidth: 210 }}>
              <CustomSelect
                value={draft.language || 'auto'}
                options={languageOptions}
                onChange={handleSelectLanguage}
                searchable={false}
                align="right"
                ariaLabel={t('settings.lang.title')}
              />
            </div>
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.currency.title')}</span>
              <span className="grouped-desc">{t('settings.currency.desc')}</span>
            </div>
            <div className="row">
              <div style={{ minWidth: 120 }}>
                <CustomSelect
                  value={draft.currency}
                  options={[
                    { value: 'CNY', label: t('settings.currency.cny') },
                    { value: 'USD', label: t('settings.currency.usd') }
                  ]}
                  onChange={(val) => setDraft({ ...draft, currency: val === 'USD' ? 'USD' : 'CNY' })}
                  searchable={false}
                  align="right"
                />
              </div>
              <input
                type="number"
                step="0.01"
                value={draft.usdToCny}
                onChange={(e) => setDraft({ ...draft, usdToCny: Number(e.target.value) || 7.25 })}
                style={{ width: 76 }}
                aria-label={t('settings.currency.rateAria')}
              />
            </div>
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.cli.title')}</span>
              <span className="grouped-desc">{t('settings.cli.desc')}</span>
            </div>
            <input
              type="checkbox"
              checked={draft.includeCli}
              onChange={(e) => setDraft({ ...draft, includeCli: e.target.checked })}
              style={{ width: 17, height: 17, accentColor: 'var(--accent)' }}
            />
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.plan.title')}</span>
              <span className="grouped-desc">{t('settings.plan.desc')}</span>
            </div>
            <div className="row">
              <div style={{ minWidth: 165 }}>
                <CustomSelect
                  value={draft.plan.mode}
                  options={[
                    { value: 'auto', label: t('settings.plan.auto') },
                    { value: 'custom', label: t('settings.plan.custom') }
                  ]}
                  onChange={(val) => setDraft({ ...draft, plan: { ...draft.plan, mode: val === 'custom' ? 'custom' : 'auto' } })}
                  searchable={false}
                  align="right"
                />
              </div>
              {draft.plan.mode === 'custom' && (
                <input
                  type="number"
                  step="0.01"
                  placeholder={t('settings.plan.usdMonth')}
                  value={draft.plan.customMonthlyPriceUSD ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plan: {
                        ...draft.plan,
                        customMonthlyPriceUSD: e.target.value === '' ? null : Number(e.target.value)
                      }
                    })
                  }
                  style={{ width: 92 }}
                />
              )}
            </div>
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.refresh.title')}</span>
              <span className="grouped-desc">{t('settings.refresh.desc')}</span>
            </div>
            <div className="row">
              <input
                type="number"
                min={5}
                max={300}
                value={draft.autoRefreshSec}
                onChange={(e) => setDraft({ ...draft, autoRefreshSec: Number(e.target.value) || 15 })}
                style={{ width: 76 }}
              />
              <span className="muted">{t('settings.refresh.sec')}</span>
            </div>
          </div>
        </div>
      </section>

      {/* 分组 2：按模型上下文软预算 */}
      <section className="card card-flush">
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border-color)' }}>
          <div style={{ fontWeight: 600 }}>{t('settings.sec2.title')}</div>
          <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
            {t('settings.sec2.desc')}
          </div>
        </div>

        <div className="grouped-list">
          <div className="grouped-row" style={{ background: 'var(--bg-subtle)' }}>
            <div className="row" style={{ flexWrap: 'wrap', flex: 1 }}>
              <div style={{ minWidth: 185 }}>
                <CustomSelect
                  value={newBudgetModel}
                  options={mergedModelChoices}
                  onChange={setNewBudgetModel}
                  placeholder={t('settings.budget.pickModel')}
                />
              </div>
              <input
                type="text"
                placeholder={t('settings.budget.keyPlaceholder')}
                value={newBudgetModel}
                onChange={(e) => setNewBudgetModel(e.target.value)}
                style={{ width: 170 }}
              />
              <input
                type="number"
                min={16}
                max={2048}
                value={newBudgetK}
                onChange={(e) => setNewBudgetK(e.target.value)}
                style={{ width: 76 }}
              />
              <span className="muted">K tokens</span>
            </div>
            <button className="btn" onClick={addModelBudget}>
              <Plus size={12} />
              {t('settings.budget.addBtn')}
            </button>
          </div>

          {Object.entries(draft.modelBudgets).map(([mKey, b]) => (
            <div key={mKey} className="grouped-row mono">
              <span style={{ fontWeight: 500 }}>{mKey}</span>
              <div className="row">
                <span className="muted">{t('settings.budget.budgetLabel')}</span>
                <input
                  type="number"
                  value={Math.round(b.softLimitTokens / 1000)}
                  onChange={(e) => {
                    const kVal = Number(e.target.value) || 256;
                    setDraft({
                      ...draft,
                      modelBudgets: {
                        ...draft.modelBudgets,
                        [mKey]: { ...b, softLimitTokens: Math.round(kVal * 1000) }
                      }
                    });
                  }}
                  style={{ width: 72 }}
                />
                <span className="muted">{t('settings.budget.warnLabel')}</span>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={b.warnPercent}
                  onChange={(e) => {
                    setDraft({
                      ...draft,
                      modelBudgets: {
                        ...draft.modelBudgets,
                        [mKey]: { ...b, warnPercent: Number(e.target.value) || 80 }
                      }
                    });
                  }}
                  style={{ width: 60 }}
                />
                <span className="muted">%</span>
                <button
                  className="btn icon-only"
                  onClick={() => {
                    const next = { ...draft.modelBudgets };
                    delete next[mKey];
                    setDraft({ ...draft, modelBudgets: next });
                  }}
                  aria-label={t('settings.budget.delAria', { model: mKey })}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}

          {!Object.keys(draft.modelBudgets).length && (
            <div className="grouped-row">
              <span className="muted" style={{ fontSize: 12 }}>{t('settings.budget.empty')}</span>
            </div>
          )}
        </div>
      </section>

      {/* 分组 3：自定义模型定价 */}
      <section className="card card-flush">
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border-color)' }}>
          <div style={{ fontWeight: 600 }}>{t('settings.sec3.title')}</div>
          <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
            {t('settings.sec3.desc')}
          </div>
        </div>

        <div className="grouped-list">
          <div className="grouped-row" style={{ background: 'var(--bg-subtle)' }}>
            <div className="row" style={{ flexWrap: 'wrap', flex: 1 }}>
              <input
                type="text"
                placeholder={t('settings.pricing.keyPlaceholder')}
                value={newPricingModel}
                onChange={(e) => setNewPricingModel(e.target.value)}
                style={{ width: 175 }}
              />
              <label className="muted">{t('settings.pricing.input')}</label>
              <input type="number" step="0.01" value={newPriceIn} onChange={(e) => setNewPriceIn(e.target.value)} style={{ width: 68 }} />
              <label className="muted">{t('settings.pricing.output')}</label>
              <input type="number" step="0.01" value={newPriceOut} onChange={(e) => setNewPriceOut(e.target.value)} style={{ width: 68 }} />
              <label className="muted">{t('settings.pricing.cache')}</label>
              <input type="number" step="0.005" value={newPriceCache} onChange={(e) => setNewPriceCache(e.target.value)} style={{ width: 68 }} />
            </div>
            <button className="btn" onClick={addCustomPricing}>
              <Plus size={12} />
              {t('settings.pricing.addBtn')}
            </button>
          </div>

          {Object.entries(draft.customPricing).map(([k, p]) => (
            <div key={k} className="grouped-row mono">
              <span><strong>{k}</strong> <span className="badge accent">{t('settings.pricing.customBadge')}</span></span>
              <div className="row">
                <span className="muted">
                  {t('settings.pricing.rowSummary', {
                    inp: p.inputPerMillion,
                    out: p.outputPerMillion,
                    cache: p.cacheReadPerMillion
                  })}
                </span>
                <button
                  className="btn icon-only"
                  onClick={() => {
                    const next = { ...draft.customPricing };
                    delete next[k];
                    setDraft({ ...draft, customPricing: next });
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}

          <div style={{ padding: '14px 20px' }}>
            <details>
              <summary className="muted" style={{ cursor: 'pointer', fontSize: 12 }}>
                {t('settings.pricing.tableSummary', { n: builtinPricing.length })}
              </summary>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('settings.pricing.colKey')}</th>
                      <th>{t('settings.pricing.colName')}</th>
                      <th className="num-col">{t('settings.pricing.colIn')}</th>
                      <th className="num-col">{t('settings.pricing.colOut')}</th>
                      <th className="num-col">{t('settings.pricing.colCache')}</th>
                    </tr>
                  </thead>
                  <tbody className="mono">
                    {builtinPricing.map((b) => (
                      <tr key={b.modelKey}>
                        <td>{b.modelKey}</td>
                        <td>{b.displayName}</td>
                        <td className="num-col">${b.inputPerMillion}</td>
                        <td className="num-col">${b.outputPerMillion}</td>
                        <td className="num-col">${b.cacheReadPerMillion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </div>
      </section>
    </div>
  );
};
