import logo from '../../plugin/assets/logo.svg?inline';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App, applyDocumentTheme, applyHostStyleVariables, type McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { Activity, BarChart3, Coins, Gauge, RefreshCw, Settings as SettingsIcon, TrendingUp, X } from 'lucide-react';
import type { LanguageSetting, Settings, UsageOverview } from './types';
import { I18nProvider, resolveEffectiveLocale, useI18n } from './i18n';
import { SessionPane } from './views/SessionPane';
import { UsageHome } from './views/UsageHome';
import { QuotaSpeed } from './views/QuotaSpeed';
import { ModelsCost } from './views/ModelsCost';
import { MonthlyTrend } from './views/MonthlyTrend';
import { SettingsView } from './views/SettingsView';

type RootView = 'session' | 'dashboard';
type DashboardTab = 'home' | 'context' | 'models' | 'quota' | 'trend' | 'settings';



interface AppContentProps {
  connected: boolean;
  hostedPane: boolean;
  requestReturn?: () => Promise<void>;
  rootView: RootView;
  dashTab: DashboardTab;
  setDashTab: React.Dispatch<React.SetStateAction<DashboardTab>>;
  setRootView: React.Dispatch<React.SetStateAction<RootView>>;
  initialConversationId: string | null;
  onOpenSession: (conversationId: string) => void;
  callTool: <T = unknown>(name: string, args?: Record<string, unknown>) => Promise<T>;
  sourceFilter: 'all' | 'desktop' | 'cli';
  setSourceFilter: React.Dispatch<React.SetStateAction<'all' | 'desktop' | 'cli'>>;
  accountFilter: string;
  setAccountFilter: React.Dispatch<React.SetStateAction<string>>;
  overview: UsageOverview | null;
  builtinPricing: Array<{
    modelKey: string;
    displayName: string;
    inputPerMillion: number;
    outputPerMillion: number;
    cacheReadPerMillion: number;
  }>;
  loadingDash: boolean;
  refreshingQuota: boolean;
  dashError: string | null;
  loadDashboard: (src: 'all' | 'desktop' | 'cli', acct: string, forceRefresh?: boolean) => Promise<void>;
  onSaveSettings: (patchOrFull: Partial<Settings>) => Promise<void>;
  onLanguageChange: (lang: LanguageSetting) => Promise<{ persisted: boolean }>;
  onRefreshQuota: () => Promise<void>;
  onRebuildCache: () => Promise<void>;
  onSettingsLoaded: (s: Settings) => void;
}

const AppContent: React.FC<AppContentProps> = ({
  connected,
  hostedPane,
  requestReturn,
  rootView,
  dashTab,
  setDashTab,
  setRootView,
  initialConversationId,
  onOpenSession,
  callTool,
  sourceFilter,
  setSourceFilter,
  accountFilter,
  setAccountFilter,
  overview,
  builtinPricing,
  loadingDash,
  refreshingQuota,
  dashError,
  loadDashboard,
  onSaveSettings,
  onLanguageChange,
  onRefreshQuota,
  onRebuildCache,
  onSettingsLoaded
}) => {
  const { t } = useI18n();
  const [returnHint, setReturnHint] = useState(false);
  const returnTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(returnTimer.current), []);
  const returnToChat = () => {
    window.clearTimeout(returnTimer.current);
    void requestReturn?.().catch(() => {});
    returnTimer.current = window.setTimeout(() => setReturnHint(true), 450);
  };

  if (!connected) {
    return (
      <div className="app-shell">
        <div className="card">
          <div className="muted">{t('app.connecting')}</div>
          {dashError && <div style={{ color: 'var(--danger)', marginTop: 8 }}>{dashError}</div>}
        </div>
      </div>
    );
  }

  if (rootView === 'session') {
    return (
      <div className="app-shell compact">
        <SessionPane
          callTool={callTool}
          initialConversationId={initialConversationId}
          onSettingsLoaded={onSettingsLoaded}
          onOpenDashboard={(targetTab?: 'context' | 'settings') => {
            setRootView('dashboard');
            setDashTab(targetTab || 'context');
          }}
        />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className={`top-header ${hostedPane ? 'hosted-top-header' : ''}`}>
        {!hostedPane && <div className="brand-mark">
          <img src={logo} width="16" height="16" alt="" />
          <span className="brand-title">{t('app.brand')}</span>
        </div>}

        <nav className="segmented" aria-label={t('app.nav.aria')}>
          <button className={`seg-btn ${dashTab === 'home' ? 'active' : ''}`} onClick={() => setDashTab('home')}>
            <BarChart3 size={13} />
            {t('app.nav.home')}
          </button>
          <button className={`seg-btn ${dashTab === 'context' ? 'active' : ''}`} onClick={() => setDashTab('context')}>
            <Activity size={13} />
            {t('app.nav.context')}
          </button>
          <button className={`seg-btn ${dashTab === 'models' ? 'active' : ''}`} onClick={() => setDashTab('models')}>
            <Coins size={13} />
            {t('app.nav.models')}
          </button>
          <button className={`seg-btn ${dashTab === 'quota' ? 'active' : ''}`} onClick={() => setDashTab('quota')}>
            <Gauge size={13} />
            {t('app.nav.quota')}
          </button>
          <button className={`seg-btn ${dashTab === 'trend' ? 'active' : ''}`} onClick={() => setDashTab('trend')}>
            <TrendingUp size={13} />
            {t('app.nav.trend')}
          </button>
        </nav>

        <div className="row header-actions">
          {dashTab !== 'context' && (
            <button
              className="btn subtle"
              onClick={() => loadDashboard(sourceFilter, accountFilter, true)}
              disabled={loadingDash}
              title={t('app.btn.refreshTitle')}
            >
              <RefreshCw size={13} />
              {loadingDash ? t('app.btn.refreshing') : t('app.btn.refresh')}
            </button>
          )}
          <button
            className={`btn ${dashTab === 'settings' ? 'primary' : 'subtle'}`}
            onClick={() => setDashTab(dashTab === 'settings' ? 'home' : 'settings')}
            title={t('app.btn.settingsTitle')}
          >
            <SettingsIcon size={13} />
            {t('app.btn.settings')}
          </button>
          {requestReturn && (
            <button type="button" className="btn return-chat" onClick={returnToChat}>
              <X size={14} aria-hidden="true" />{t('app.btn.returnChat')}
            </button>
          )}
        </div>
        {returnHint && requestReturn && <p className="return-hint" role="status">{t('app.returnChatHelp')}</p>}
      </header>

      {dashError && (
        <div className="card card-compact" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
          {dashError}
        </div>
      )}

      {!overview && dashTab !== 'context' ? (
        <div className="card">
          <div className="muted">{t('app.loading')}</div>
        </div>
      ) : (
        <main className="stack-lg" aria-label={hostedPane ? t('app.brand') : undefined}>
          {dashTab === 'home' && overview && (
            <UsageHome
              overview={overview}
              source={sourceFilter}
              account={accountFilter}
              onSourceChange={setSourceFilter}
              onAccountChange={setAccountFilter}
              onSaveSettings={onSaveSettings}
            />
          )}
          {dashTab === 'context' && (
            <SessionPane
              callTool={callTool}
              initialConversationId={initialConversationId}
              allSessions={overview?.sessions}
              settingsOverview={overview?.settings}
              onSettingsLoaded={onSettingsLoaded}
              onOpenDashboard={(targetTab?: 'context' | 'settings') => {
                if (targetTab) setDashTab(targetTab);
              }}
              wide
            />
          )}
          {dashTab === 'quota' && overview && (
            <QuotaSpeed
              quota={overview.quota}
              speedByModel={overview.speedByModel}
              onRefreshQuota={onRefreshQuota}
              refreshing={refreshingQuota}
            />
          )}
          {dashTab === 'models' && overview && <ModelsCost overview={overview} onOpenSession={onOpenSession} />}
          {dashTab === 'trend' && overview && <MonthlyTrend overview={overview} />}
          {dashTab === 'settings' && overview && (
            <SettingsView
              settings={overview.settings}
              sidecarStatus={overview.sidecarStatus || null}
              builtinPricing={builtinPricing}
              knownModels={overview.byModel.map((m) => ({ modelKey: m.modelKey, modelLabel: m.modelLabel }))}
              planCatalog={overview.planCatalog}
              onSave={onSaveSettings}
              onLanguageChange={onLanguageChange}
              onRebuildCache={onRebuildCache}
              onTestAiConnection={async (aiDiagnostics) =>
                callTool<{ ok: boolean; latencyMs?: number; message?: string }>('app_test_ai_connection', { aiDiagnostics })
              }
            />
          )}
        </main>
      )}
    </div>
  );
};

export function RootApp() {
  const appRef = useRef<App | null>(null);
  const [connected, setConnected] = useState(false);
  const [hostedPane, setHostedPane] = useState(false);
  const [fromSidebar, setFromSidebar] = useState(false);
  const [hostLocale, setHostLocale] = useState<string | null>(null);
  const [languagePref, setLanguagePref] = useState<LanguageSetting>('auto');
  const [rootView, setRootView] = useState<RootView>('dashboard');
  const [dashTab, setDashTab] = useState<DashboardTab>('home');
  const [initialConversationId, setInitialConversationId] = useState<string | null>(null);

  const [sourceFilter, setSourceFilter] = useState<'all' | 'desktop' | 'cli'>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [overview, setOverview] = useState<UsageOverview | null>(null);
  const [builtinPricing, setBuiltinPricing] = useState<
    Array<{ modelKey: string; displayName: string; inputPerMillion: number; outputPerMillion: number; cacheReadPerMillion: number }>
  >([]);
  const [loadingDash, setLoadingDash] = useState(false);
  const [refreshingQuota, setRefreshingQuota] = useState(false);
  const [dashError, setDashError] = useState<string | null>(null);

  const effectiveLocale = useMemo(
    () => resolveEffectiveLocale(languagePref, hostLocale),
    [languagePref, hostLocale]
  );

  const syncLanguageFromSettings = useCallback((s?: Partial<Settings> | null) => {
    const lang = s?.language;
    if (lang === 'auto' || lang === 'en' || lang === 'zh-CN' || lang === 'zh-TW') {
      setLanguagePref(lang);
    }
  }, []);

  const callTool = useCallback(async <T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const app = appRef.current;
    if (!app) throw new Error('MCP App not connected');
    const result = await app.callServerTool({ name, arguments: args });
    if (result?.isError) {
      const msg = Array.isArray(result.content)
        ? result.content.map((c) => ('text' in c && typeof c.text === 'string' ? c.text : '')).join(' ')
        : 'Tool call failed';
      throw new Error(msg || 'Tool call failed');
    }
    return (result?.structuredContent ?? {}) as T;
  }, []);

  const loadDashboard = useCallback(
    async (src: 'all' | 'desktop' | 'cli', acct: string, forceRefresh = false) => {
      setLoadingDash(true);
      setDashError(null);
      try {
        const [ov, cfgRes] = await Promise.all([
          callTool<UsageOverview>('app_get_usage_overview', {
            source: src,
            account: acct,
            forceRefresh
          }),
          callTool<{
            settings: Settings;
            builtinPricing: Array<{ modelKey: string; displayName: string; inputPerMillion: number; outputPerMillion: number; cacheReadPerMillion: number }>;
          }>('app_get_settings', {})
        ]);
        const resolvedOv = ov?.settings?.language
          ? ov
          : ov
            ? { ...ov, settings: { ...ov.settings, language: languagePref } }
            : ov;
        setOverview(resolvedOv);
        syncLanguageFromSettings(ov?.settings || cfgRes?.settings);
        if (Array.isArray(cfgRes?.builtinPricing)) {
          setBuiltinPricing(cfgRes.builtinPricing);
        }
      } catch (err) {
        setDashError(err instanceof Error ? err.message : 'Failed to load usage overview');
      } finally {
        setLoadingDash(false);
      }
    },
    [callTool, syncLanguageFromSettings]
  );

  useEffect(() => {
    const app = new App({ name: 'stack-agy-usage', version: '0.1.0' }, {});
    appRef.current = app;

    app.ontoolinput = ({ arguments: args }) => {
      const tab = typeof args?.tab === 'string' ? args.tab : null;
      if (tab === 'home' || tab === 'context' || tab === 'quota' || tab === 'models' || tab === 'trend' || tab === 'settings') {
        setDashTab(tab);
      }
    };

    app.ontoolresult = (result) => {
      const sc = (result?.structuredContent || {}) as Record<string, unknown>;
      if (sc.initialView === 'session') {
        setRootView('session');
        if (typeof sc.conversationId === 'string') {
          setInitialConversationId(sc.conversationId);
        }
      } else if (sc.initialView === 'dashboard') {
        setRootView('dashboard');
        const tab = sc.initialTab;
        if (tab === 'home' || tab === 'context' || tab === 'quota' || tab === 'models' || tab === 'trend' || tab === 'settings') {
          setDashTab(tab);
        }
      }
    };

    let cancelled = false;
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    const applySystemTheme = () => applyDocumentTheme(systemTheme.matches ? 'dark' : 'light');
    const applyHostContext = (ctx?: McpUiHostContext) => {
      if (cancelled) return;
      if (ctx?.theme) {
        // Keep the system fallback active only until the host provides a theme.
        systemTheme.removeEventListener('change', applySystemTheme);
        applyDocumentTheme(ctx.theme);
      }
      if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
      if (typeof ctx?.locale === 'string' && ctx.locale.trim()) {
        setHostLocale(ctx.locale.trim());
      }
    };

    app.onhostcontextchanged = applyHostContext;
    systemTheme.addEventListener('change', applySystemTheme);
    applySystemTheme();

    app
      .connect()
      .then(() => {
        if (cancelled) return;
        const ctx = app.getHostContext();
        applyHostContext(ctx);
        const pane = app.getHostVersion()?.name === 'Antigravity' && ctx?.containerDimensions === undefined;
        setHostedPane(pane);
        setFromSidebar(pane && !app.getHostCapabilities()?.message);
        setConnected(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setDashError(err instanceof Error ? err.message : 'Failed to connect host');
        }
      });

    return () => {
      cancelled = true;
      systemTheme.removeEventListener('change', applySystemTheme);
    };
  }, []);

  useEffect(() => {
    if (connected && rootView === 'dashboard') {
      loadDashboard(sourceFilter, accountFilter, false);
    }
  }, [connected, rootView, sourceFilter, accountFilter, loadDashboard]);

  useEffect(() => {
    if (!connected || !hostLocale || !overview?.settings) return;
    if (overview.settings.lastHostLocale === hostLocale) return;
    setOverview((prev) =>
      prev ? { ...prev, settings: { ...prev.settings, lastHostLocale: hostLocale } } : prev
    );
    callTool('app_save_settings', { settings: { lastHostLocale: hostLocale } }).catch(() => {});
  }, [connected, hostLocale, overview?.settings?.lastHostLocale, callTool]);

  const handleSaveSettings = async (patchOrFull: Partial<Settings>) => {
    if (patchOrFull.language) {
      syncLanguageFromSettings(patchOrFull);
    }
    await callTool('app_save_settings', { settings: patchOrFull });
    await loadDashboard(sourceFilter, accountFilter, false);
  };

  const handleLanguageChange = async (nextLang: LanguageSetting): Promise<{ persisted: boolean }> => {
    setLanguagePref(nextLang);
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            settings: {
              ...prev.settings,
              language: nextLang,
              ...(hostLocale ? { lastHostLocale: hostLocale } : {})
            }
          }
        : prev
    );
    try {
      const res = await callTool<{ ok?: boolean; settings?: Settings }>('app_save_settings', {
        settings: {
          language: nextLang,
          ...(hostLocale ? { lastHostLocale: hostLocale } : {})
        }
      });
      return { persisted: res?.settings?.language === nextLang };
    } catch {
      return { persisted: false };
    }
  };

  const handleRefreshQuota = async () => {
    setRefreshingQuota(true);
    try {
      const res = await callTool<{ quota: UsageOverview['quota']; speedByModel: UsageOverview['speedByModel'] }>(
        'app_get_quota_and_speed',
        { force: true }
      );
      setOverview((prev) => (prev ? { ...prev, quota: res.quota, speedByModel: res.speedByModel } : prev));
    } finally {
      setRefreshingQuota(false);
    }
  };

  const handleRebuildCache = async () => {
    await callTool('app_rebuild_cache', {});
    await loadDashboard(sourceFilter, accountFilter, true);
  };

  return (
    <I18nProvider locale={effectiveLocale} hostLocale={hostLocale}>
      <AppContent
        connected={connected}
        hostedPane={hostedPane}
        requestReturn={fromSidebar ? async () => { await appRef.current?.requestTeardown(); } : undefined}
        rootView={rootView}
        dashTab={dashTab}
        setDashTab={setDashTab}
        setRootView={setRootView}
        initialConversationId={initialConversationId}
        onOpenSession={(cid) => {
          setInitialConversationId(cid);
          setDashTab('context');
        }}
        callTool={callTool}
        sourceFilter={sourceFilter}
        setSourceFilter={setSourceFilter}
        accountFilter={accountFilter}
        setAccountFilter={setAccountFilter}
        overview={overview}
        builtinPricing={builtinPricing}
        loadingDash={loadingDash}
        refreshingQuota={refreshingQuota}
        dashError={dashError}
        loadDashboard={loadDashboard}
        onSaveSettings={handleSaveSettings}
        onLanguageChange={handleLanguageChange}
        onRefreshQuota={handleRefreshQuota}
        onRebuildCache={handleRebuildCache}
        onSettingsLoaded={syncLanguageFromSettings}
      />
    </I18nProvider>
  );
}
