import React, { useEffect, useMemo, useState } from 'react';
import { Save, RotateCcw, Plus, Trash2, Sparkles, Eye, EyeOff, PlugZap } from 'lucide-react';
import type { AiDiagnosticsEffort, AiDiagnosticsProvider, AiDiagnosticsSettings, AiDiagnosticsTrigger, LanguageSetting, Settings } from '../types';
import { getLocaleNativeLabel, useI18n } from '../i18n';
import { CustomSelect } from '../components/CustomSelect';

const AI_PRESETS: Record<AiDiagnosticsProvider, { baseUrl: string; model: string }> = {
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
  custom: { baseUrl: '', model: '' }
};

const DEFAULT_AI_CONFIG: AiDiagnosticsSettings = {
  enabled: false,
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  thinkingEffort: 'off',
  autoTrigger: 'manual',
  timeoutSec: 20
};

interface BuiltinPricingItem {
  modelKey: string;
  displayName: string;
  inputPerMillion: number;
  outputPerMillion: number;
  cacheReadPerMillion: number;
}

interface SettingsViewProps {
  settings: Settings;
  sidecarStatus?: {
    connected: boolean;
    port: number | null;
    reason?: string;
    updatedAtMs?: number;
  } | null;
  builtinPricing: BuiltinPricingItem[];
  knownModels: Array<{ modelKey: string; modelLabel: string }>;
  planCatalog: Record<string, { key: string; name: string; monthlyPriceUSD: number; note: string }>;
  onSave: (nextSettings: Settings) => Promise<void>;
  onLanguageChange: (lang: LanguageSetting) => Promise<{ persisted: boolean }>;
  onRebuildCache: () => Promise<void>;
  onTestAiConnection?: (aiDiagnostics: AiDiagnosticsSettings) => Promise<{ ok: boolean; latencyMs?: number; message?: string }>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  sidecarStatus,
  builtinPricing,
  knownModels,
  onSave,
  onLanguageChange,
  onRebuildCache,
  onTestAiConnection
}) => {
  const { detectedHostLocale, t } = useI18n();
  const [draft, setDraft] = useState<Settings>(() => ({
    language: 'auto',
    ...JSON.parse(JSON.stringify(settings)),
    aiDiagnostics: {
      ...DEFAULT_AI_CONFIG,
      ...(settings.aiDiagnostics || {})
    },
    capsule: {
      enabled: settings.capsule?.enabled !== false,
      autoCompactEnabled: settings.capsule?.autoCompactEnabled === true,
      autoCompactThreshold: settings.capsule?.autoCompactThreshold ?? 80
    }
  }));
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [statusWarn, setStatusWarn] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; message: string } | null>(null);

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

  const aiCfg = draft.aiDiagnostics || DEFAULT_AI_CONFIG;

  const updateAi = (patch: Partial<AiDiagnosticsSettings>) => {
    setAiTestResult(null);
    setDraft((prev) => ({
      ...prev,
      aiDiagnostics: {
        ...DEFAULT_AI_CONFIG,
        ...(prev.aiDiagnostics || {}),
        ...patch
      }
    }));
  };

  const handleProviderChange = (val: string) => {
    const nextProvider = (val in AI_PRESETS ? val : 'custom') as AiDiagnosticsProvider;
    const preset = AI_PRESETS[nextProvider];
    updateAi({
      provider: nextProvider,
      ...(nextProvider !== 'custom' ? { baseUrl: preset.baseUrl, model: preset.model } : {})
    });
  };

  const handleTestAi = async () => {
    if (!onTestAiConnection) return;
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await onTestAiConnection(aiCfg);
      setAiTestResult({
        ok: Boolean(res?.ok),
        message: res?.message || (res?.ok ? t('settings.ai.testOk') : t('settings.ai.testFailed'))
      });
    } catch (err) {
      setAiTestResult({
        ok: false,
        message: err instanceof Error ? err.message : t('settings.ai.testFailed')
      });
    } finally {
      setTestingAi(false);
    }
  };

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

      {/* 分组 1.5：AI 深度诊断模型配置 */}
      <section className="card card-flush">
        <div className="row-between" style={{ padding: '14px 20px', borderBottom: '1px solid var(--border-color)' }}>
          <div>
            <div className="row" style={{ gap: 6, fontWeight: 600 }}>
              <Sparkles size={14} color="var(--accent)" />
              <span>{t('settings.ai.title')}</span>
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
              {t('settings.ai.desc')}
            </div>
          </div>
          {onTestAiConnection && (
            <div className="row" style={{ gap: 8 }}>
              {aiTestResult && (
                <span className={`badge ${aiTestResult.ok ? 'ok' : 'warn'}`}>{aiTestResult.message}</span>
              )}
              <button className="btn subtle" onClick={handleTestAi} disabled={testingAi}>
                <PlugZap size={12} />
                {testingAi ? t('settings.ai.testing') : t('settings.ai.testBtn')}
              </button>
            </div>
          )}
        </div>

        <div className="grouped-list">
          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.ai.enableTitle')}</span>
              <span className="grouped-desc">{t('settings.ai.enableDesc')}</span>
            </div>
            <input
              type="checkbox"
              checked={aiCfg.enabled}
              onChange={(e) => updateAi({ enabled: e.target.checked })}
              style={{ width: 17, height: 17, accentColor: 'var(--accent)' }}
            />
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.ai.triggerTitle')}</span>
              <span className="grouped-desc">{t('settings.ai.triggerDesc')}</span>
            </div>
            <div className="ai-setting-control">
              <CustomSelect
                value={aiCfg.autoTrigger}
                options={[
                  { value: 'manual', label: t('settings.ai.trigger.manual') },
                  { value: 'on_alert', label: t('settings.ai.trigger.onAlert') },
                  { value: 'every_turn', label: t('settings.ai.trigger.everyTurn') }
                ]}
                onChange={(val) => updateAi({ autoTrigger: val as AiDiagnosticsTrigger })}
                searchable={false}
                align="right"
                fullWidth
              />
            </div>
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.ai.providerTitle')}</span>
              <span className="grouped-desc">{t('settings.ai.providerDesc')}</span>
            </div>
            <div className="ai-setting-control">
              <CustomSelect
                value={aiCfg.provider}
                options={[
                  { value: 'deepseek', label: 'DeepSeek' },
                  { value: 'openai', label: 'OpenAI' },
                  { value: 'siliconflow', label: t('settings.ai.provider.siliconflow') },
                  { value: 'ollama', label: 'Ollama (Local)' },
                  { value: 'custom', label: t('settings.ai.provider.custom') }
                ]}
                onChange={handleProviderChange}
                searchable={false}
                align="right"
                fullWidth
              />
            </div>
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">Base URL</span>
              <span className="grouped-desc">{t('settings.ai.baseUrlDesc')}</span>
            </div>
            <div className="ai-setting-control">
              <input
                type="text"
                value={aiCfg.baseUrl}
                onChange={(e) => updateAi({ baseUrl: e.target.value })}
                placeholder="https://api.deepseek.com/v1"
              />
            </div>
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">API Key</span>
              <span className="grouped-desc">{t('settings.ai.apiKeyDesc')}</span>
            </div>
            <div className="ai-setting-control">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={aiCfg.apiKey}
                onChange={(e) => updateAi({ apiKey: e.target.value })}
                placeholder={aiCfg.provider === 'ollama' ? t('settings.ai.apiKeyOptional') : 'sk-...'}
              />
              <button
                type="button"
                className="btn icon-only subtle"
                style={{ flexShrink: 0 }}
                onClick={() => setShowApiKey((v) => !v)}
                title={showApiKey ? t('settings.ai.hideKey') : t('settings.ai.showKey')}
              >
                {showApiKey ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.ai.modelTitle')}</span>
              <span className="grouped-desc">{t('settings.ai.modelDesc')}</span>
            </div>
            <div className="ai-setting-control">
              <input
                type="text"
                value={aiCfg.model}
                onChange={(e) => updateAi({ model: e.target.value })}
                placeholder="deepseek-chat"
              />
              <input
                type="number"
                min={5}
                max={60}
                value={aiCfg.timeoutSec}
                onChange={(e) => updateAi({ timeoutSec: Number(e.target.value) || 20 })}
                style={{ width: 64, flexShrink: 0, textAlign: 'center' }}
                title={t('settings.ai.timeoutTitle')}
              />
              <span className="muted" style={{ fontSize: 12, flexShrink: 0 }}>{t('settings.refresh.sec')}</span>
            </div>
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">{t('settings.ai.effortTitle')}</span>
              <span className="grouped-desc">{t('settings.ai.effortDesc')}</span>
            </div>
            <div className="ai-setting-control">
              <CustomSelect
                value={aiCfg.thinkingEffort || 'off'}
                options={[
                  { value: 'off', label: t('settings.ai.effort.off') },
                  { value: 'low', label: t('settings.ai.effort.low') },
                  { value: 'medium', label: t('settings.ai.effort.medium') },
                  { value: 'high', label: t('settings.ai.effort.high') },
                  { value: 'default', label: t('settings.ai.effort.default') }
                ]}
                onChange={(val) => updateAi({ thinkingEffort: val as AiDiagnosticsEffort })}
                searchable={false}
                align="right"
                fullWidth
              />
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

      {/* 输入框原生胶囊与自动压缩（Sidecar） */}
      <section className="card card-flush">
        <div className="grouped-row" style={{ borderBottom: '1px solid var(--border-color)' }}>
          <div className="grouped-info">
            <div className="row" style={{ gap: 8 }}>
              <span className="card-title">输入框胶囊与上下文压缩</span>
              <span className={`badge ${sidecarStatus?.connected ? 'accent' : ''}`}>
                {sidecarStatus?.connected ? `已连接端口 ${sidecarStatus.port}` : '未检测到调试端口'}
              </span>
            </div>
            <span className="grouped-desc">
              在聊天输入框底栏展示当前会话上下文、生成速率与 Gemini 5H/周额度双环，展开可查看 Gemini 与 Claude 额度并执行手动/自动压缩。
            </span>
          </div>
        </div>

        <div className="grouped-list">
          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">显示输入框胶囊</span>
              <span className="grouped-desc">展示上下文占比圆环、Token 用量、生成速率 (t/s) 与 Gemini 5H/周额度双环</span>
            </div>
            <input
              type="checkbox"
              checked={draft.capsule?.enabled !== false}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  capsule: {
                    enabled: e.target.checked,
                    autoCompactEnabled: draft.capsule?.autoCompactEnabled === true,
                    autoCompactThreshold: draft.capsule?.autoCompactThreshold ?? 80
                  }
                })
              }
            />
          </div>

          <div className="grouped-row">
            <div className="grouped-info">
              <span className="grouped-title">本轮结束后自动压缩</span>
              <span className="grouped-desc">
                上下文占比超过阈值且当前空闲时自动执行 /compact（内置排队、子代理与 SQLite 防重）
              </span>
            </div>
            <input
              type="checkbox"
              checked={draft.capsule?.autoCompactEnabled === true}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  capsule: {
                    enabled: draft.capsule?.enabled !== false,
                    autoCompactEnabled: e.target.checked,
                    autoCompactThreshold: draft.capsule?.autoCompactThreshold ?? 80
                  }
                })
              }
            />
          </div>

          <div className="grouped-row">
            <div className="grouped-info" style={{ flex: 1 }}>
              <div className="row-between" style={{ marginBottom: 6 }}>
                <span className="grouped-title">自动压缩触发阈值</span>
                <strong className="mono">&gt; {draft.capsule?.autoCompactThreshold ?? 80}%</strong>
              </div>
              <input
                type="range"
                min={50}
                max={95}
                step={5}
                style={{ width: '100%', accentColor: 'var(--accent)' }}
                value={draft.capsule?.autoCompactThreshold ?? 80}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    capsule: {
                      enabled: draft.capsule?.enabled !== false,
                      autoCompactEnabled: draft.capsule?.autoCompactEnabled === true,
                      autoCompactThreshold: Number(e.target.value)
                    }
                  })
                }
              />
            </div>
          </div>

          {!sidecarStatus?.connected && (
            <div className="grouped-row">
              <div className="grouped-info" style={{ width: '100%' }}>
                <span className="grouped-title">启用方式（macOS 调试端口）</span>
                <span className="grouped-desc">
                  胶囊通过本地调试端口挂载（零侵入、不改 app.asar）。退出客户端后用以下命令启动即可生效：
                </span>
                <code className="mono inline-cmd-code">
                  open -a "Antigravity" --args --remote-debugging-port=0
                </code>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
