import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createStore, resolveDataDir } from './store.mjs';
import { getBuiltinPricingList, PLAN_CATALOG } from './pricing.mjs';
import { fetchQuotaSnapshot, resetQuotaCache } from './quota-collector.mjs';
import { clearScannerCaches, scanUsageHistory } from './history-scanner.mjs';
import { clearProtoCaches } from './proto-reader.mjs';
import { clearSessionCaches, getActiveSessionHint, getSessionSnapshot, listRecentSessions } from './session-collector.mjs';
import { clearAiDiagnosisCache, getLatestAiDiagnosis, runAiSessionDiagnosis, testAiConnection } from './ai-diagnostics.mjs';
import { startUsageCapsuleDaemon } from '../sidecars/usage_capsule/server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_HTML_PATH = path.resolve(__dirname, '..', 'dist', 'app.html');

export const APP_RESOURCE_URI = 'ui://stack-agy-usage/app.html';
export const APP_MIME_TYPE = 'text/html;profile=mcp-app';

let appHtmlCache = { target: '', sig: '', html: '' };

function readAppHtml() {
  const override = String(process.env.STACK_AGY_USAGE_HTML || '').trim();
  const target = override ? path.resolve(override) : DEFAULT_HTML_PATH;
  if (!fs.existsSync(target)) {
    return '<!doctype html><html><body style="font-family:system-ui;padding:24px;"><h3>stack-agy-usage 前端尚未构建</h3><p>请在项目根目录执行 npm run build 生成 plugin/dist/app.html。</p></body></html>';
  }
  try {
    const st = fs.statSync(target);
    const sig = `${st.size}:${st.mtimeMs}`;
    if (appHtmlCache.target === target && appHtmlCache.sig === sig && appHtmlCache.html) {
      return appHtmlCache.html;
    }
    const html = fs.readFileSync(target, 'utf8');
    appHtmlCache = { target, sig, html };
    return html;
  } catch {
    return fs.readFileSync(target, 'utf8');
  }
}

const ENTRYPOINT_TITLES = {
  en: { dashboard: 'Usage', session: 'Session Context' },
  'zh-CN': { dashboard: '用量看板', session: '会话上下文' },
  'zh-TW': { dashboard: '用量看板', session: '會話上下文' }
};

export function mapLocaleTag(tag) {
  const lower = String(tag || '').trim().toLowerCase();
  if (!lower) return 'en';
  if (lower.startsWith('zh')) {
    if (lower.includes('hant') || lower.includes('-tw') || lower.includes('-hk') || lower.includes('-mo') || lower.includes('_tw') || lower.includes('_hk')) {
      return 'zh-TW';
    }
    return 'zh-CN';
  }
  return 'en';
}

export function resolveServerLocale(settings = {}) {
  if (settings?.language === 'en' || settings?.language === 'zh-CN' || settings?.language === 'zh-TW') {
    return settings.language;
  }
  if (settings?.lastHostLocale) {
    return mapLocaleTag(settings.lastHostLocale);
  }
  const envLang = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '';
  if (envLang) return mapLocaleTag(envLang);
  return 'en';
}

export function getServerCapabilities() {
  return {
    tools: { listChanged: true },
    resources: {}
  };
}

export function getResourcesList() {
  return [
    {
      uri: APP_RESOURCE_URI,
      name: 'stack-agy-usage UI',
      description: 'Antigravity 用量与上下文监控交互界面',
      mimeType: APP_MIME_TYPE,
      _meta: {
        ui: {
          prefersBorder: false
        }
      }
    }
  ];
}

export function getToolsList(locale = 'zh-CN') {
  const titles = ENTRYPOINT_TITLES[locale] || ENTRYPOINT_TITLES['zh-CN'];
  return [
    {
      name: 'open_session_monitor',
      title: titles.session,
      description: '在右侧辅助栏打开当前会话上下文监控面板（含紧凑状态条、模型预算与 5H/7D 额度）。',
      inputSchema: {
        type: 'object',
        properties: {
          conversationId: { type: 'string', description: '可选：指定会话 ID' }
        }
      },
      _meta: {
        ui: { resourceUri: APP_RESOURCE_URI },
        'ui/resourceUri': APP_RESOURCE_URI,
        'com.google.antigravity/ui': {
          entrypoints: [{ type: 'aux_pane', title: titles.session }]
        }
      }
    },
    {
      name: 'open_usage_dashboard',
      title: titles.dashboard,
      description: '打开个人 Token 用量主页、额度看板与速度对比、按模型与缓存收益统计、月度趋势及设置中心。',
      inputSchema: {
        type: 'object',
        properties: {
          tab: { type: 'string', description: '可选默认页签：home | quota | models | trend | settings' }
        }
      },
      _meta: {
        ui: { resourceUri: APP_RESOURCE_URI },
        'ui/resourceUri': APP_RESOURCE_URI,
        'com.google.antigravity/ui': {
          entrypoints: [{ type: 'global', title: titles.dashboard }]
        }
      }
    },
    {
      name: 'app_get_session_snapshot',
      title: '获取会话快照',
      description: '仅供 UI 调用：读取指定或当前活跃会话的上下文占用、速率、费用与额度快照。',
      inputSchema: {
        type: 'object',
        properties: {
          conversationId: { type: 'string' },
          forceQuotaRefresh: { type: 'boolean' }
        }
      },
      _meta: { ui: { visibility: ['app'] } }
    },
    {
      name: 'app_get_active_session',
      title: '获取当前活跃会话 ID',
      description: '仅供 UI 轻量轮询：快速检测当前活跃会话是否发生变化。',
      inputSchema: { type: 'object', properties: {} },
      _meta: { ui: { visibility: ['app'] } }
    },
    {
      name: 'app_list_sessions',
      title: '列出会话列表',
      description: '仅供 UI 调用：列出本机近期桌面端与 CLI 会话。',
      inputSchema: { type: 'object', properties: {} },
      _meta: { ui: { visibility: ['app'] } }
    },
    {
      name: 'app_get_usage_overview',
      title: '获取用量总览',
      description: '仅供 UI 调用：聚合桌面端与 CLI 历史用量、热力图、按模型统计、速度对比与月度趋势。',
      inputSchema: {
        type: 'object',
        properties: {
          source: { type: 'string' },
          account: { type: 'string' },
          forceRefresh: { type: 'boolean' }
        }
      },
      _meta: { ui: { visibility: ['app'] } }
    },
    {
      name: 'app_get_quota_and_speed',
      title: '获取额度与速度对比',
      description: '仅供 UI 调用：拉取实时 5H/7D 共享额度池与本机各模型速度对比。',
      inputSchema: {
        type: 'object',
        properties: {
          force: { type: 'boolean' }
        }
      },
      _meta: { ui: { visibility: ['app'] } }
    },
    {
      name: 'app_get_settings',
      title: '读取插件设置',
      description: '仅供 UI 调用：读取插件设置、内置定价表及套餐目录。',
      inputSchema: { type: 'object', properties: {} },
      _meta: { ui: { visibility: ['app'] } }
    },
    {
      name: 'app_save_settings',
      title: '保存插件设置',
      description: '仅供 UI 调用：更新模型预算、币种汇率、自定义定价、热力图色阶或数据源开关。',
      inputSchema: {
        type: 'object',
        properties: {
          settings: { type: 'object' }
        }
      },
      _meta: { ui: { visibility: ['app'] } }
    },
    {
      name: 'app_rebuild_cache',
      title: '重建本地扫描缓存',
      description: '仅供 UI 调用：清空内存解析缓存并重新扫描本机历史日志。',
      inputSchema: { type: 'object', properties: {} },
      _meta: { ui: { visibility: ['app'] } }
    },
    {
      name: 'app_run_ai_diagnostics',
      title: '运行 AI 会话深度诊断',
      description: '仅供 UI 调用：使用设置页配置的 OpenAI 兼容模型对当前会话进行语义防漂移与省额度诊断。',
      inputSchema: {
        type: 'object',
        properties: {
          conversationId: { type: 'string' },
          force: { type: 'boolean' },
          locale: { type: 'string' }
        }
      },
      _meta: { ui: { visibility: ['app'] } }
    },
    {
      name: 'app_test_ai_connection',
      title: '测试 AI 诊断模型连接',
      description: '仅供 UI 调用：校验设置页填写的 AI 诊断模型接口与密钥是否可用。',
      inputSchema: {
        type: 'object',
        properties: {
          aiDiagnostics: { type: 'object' }
        }
      },
      _meta: { ui: { visibility: ['app'] } }
    }
  ];
}

export async function handleToolCall(name, args = {}, ctx = {}) {
  const store = ctx.store;
  const settings = store.loadSettings();

  if (name === 'open_session_monitor') {
    const cid = typeof args?.conversationId === 'string' && args.conversationId.trim()
      ? args.conversationId.trim()
      : (store.getActiveSession()?.conversationId || null);
    return {
      content: [{ type: 'text', text: cid ? `已打开会话 ${cid.slice(0, 8)} 的上下文监控面板。` : '已打开当前会话上下文监控面板。' }],
      structuredContent: {
        initialView: 'session',
        conversationId: cid,
        generatedAtMs: Date.now()
      }
    };
  }

  if (name === 'open_usage_dashboard') {
    const tab = typeof args?.tab === 'string' && args.tab.trim() ? args.tab.trim() : 'home';
    return {
      content: [{ type: 'text', text: '已打开个人用量与额度看板。' }],
      structuredContent: {
        initialView: 'dashboard',
        initialTab: tab,
        generatedAtMs: Date.now()
      }
    };
  }

  if (name === 'app_get_session_snapshot') {
    if (args?.forceQuotaRefresh) resetQuotaCache();
    const snap = await getSessionSnapshot({
      conversationId: args?.conversationId || null,
      includeQuota: Boolean(args?.includeQuota || args?.forceQuotaRefresh),
      store,
      settings,
      lsOptions: ctx.lsOptions,
      fsOptions: ctx.fsOptions
    });
    const latestAiDiagnosis = snap.ok ? getLatestAiDiagnosis(snap.conversationId, store) : null;
    return {
      content: [{ type: 'text', text: snap.ok ? `会话 ${snap.conversationId} 上下文 ${snap.context.hostPercent}%` : '暂无会话数据' }],
      structuredContent: { ...snap, latestAiDiagnosis, settings }
    };
  }

  if (name === 'app_get_active_session') {
    const hint = await getActiveSessionHint({
      store,
      lsOptions: ctx.lsOptions,
      fsOptions: ctx.fsOptions
    });
    return {
      content: [{ type: 'text', text: hint.activeConversationId || '' }],
      structuredContent: hint
    };
  }

  if (name === 'app_list_sessions') {
    const sessions = await listRecentSessions({ ...ctx.lsOptions, ...ctx.fsOptions });
    return {
      content: [{ type: 'text', text: `共 ${sessions.length} 条近期会话` }],
      structuredContent: { sessions }
    };
  }

  if (name === 'app_get_usage_overview') {
    if (args?.forceRefresh) clearScannerCaches();
    const quota = await fetchQuotaSnapshot({ settings, ...ctx.lsOptions }).catch(() => null);
    const overview = scanUsageHistory({
      settings,
      store,
      source: args?.source || 'all',
      account: args?.account || 'all',
      currentAccountEmail: quota?.plan?.email || '',
      ...ctx.fsOptions
    });
    return {
      content: [{ type: 'text', text: `累计 ${overview.summaryCards.totalTokens} tokens` }],
      structuredContent: {
        ...overview,
        quota,
        settings,
        sidecarStatus: store.getSidecarStatus?.() || null,
        planCatalog: PLAN_CATALOG
      }
    };
  }

  if (name === 'app_get_quota_and_speed') {
    const quota = await fetchQuotaSnapshot({
      force: args?.force === true,
      settings,
      ...ctx.lsOptions
    });
    const overview = scanUsageHistory({
      settings,
      store,
      source: 'all',
      account: 'all',
      currentAccountEmail: quota?.plan?.email || '',
      ...ctx.fsOptions
    });
    return {
      content: [{ type: 'text', text: quota.ok ? `已刷新 ${quota.pools.length} 个额度池` : (quota.error || '额度暂不可用') }],
      structuredContent: {
        quota,
        speedByModel: overview.speedByModel,
        settings
      }
    };
  }

  if (name === 'app_get_settings') {
    return {
      content: [{ type: 'text', text: '已加载插件设置' }],
      structuredContent: {
        settings,
        builtinPricing: getBuiltinPricingList(),
        planCatalog: PLAN_CATALOG
      }
    };
  }

  if (name === 'app_save_settings') {
    const prevLocale = resolveServerLocale(settings);
    const updated = store.saveSettings(args?.settings || {});
    const nextLocale = resolveServerLocale(updated);
    if (prevLocale !== nextLocale && typeof ctx.notifyToolsListChanged === 'function') {
      ctx.notifyToolsListChanged();
    }
    if (typeof ctx.onSettingsChanged === 'function') {
      ctx.onSettingsChanged();
    }
    return {
      content: [{ type: 'text', text: '设置已保存' }],
      structuredContent: {
        ok: true,
        settings: updated
      }
    };
  }

  if (name === 'app_rebuild_cache') {
    clearScannerCaches();
    clearProtoCaches();
    clearSessionCaches();
    clearAiDiagnosisCache(store);
    resetQuotaCache();
    store.clearLedgerCache();
    return {
      content: [{ type: 'text', text: '缓存已清空' }],
      structuredContent: { ok: true, clearedAtMs: Date.now() }
    };
  }

  if (name === 'app_run_ai_diagnostics') {
    const snap = await getSessionSnapshot({
      conversationId: args?.conversationId || null,
      includeQuota: false,
      store,
      settings,
      lsOptions: ctx.lsOptions,
      fsOptions: ctx.fsOptions
    });
    const locale = typeof args?.locale === 'string' && args.locale.trim()
      ? args.locale.trim()
      : resolveServerLocale(settings);
    try {
      const result = await runAiSessionDiagnosis({
        snap,
        aiConfig: settings.aiDiagnostics,
        locale,
        force: args?.force === true,
        store,
        fetchImpl: ctx.fetchImpl || fetch
      });
      return {
        content: [{ type: 'text', text: result.ok ? result.diagnosis.summary : (result.error || 'AI 诊断失败') }],
        structuredContent: result
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI 诊断请求失败';
      return {
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message }
      };
    }
  }

  if (name === 'app_test_ai_connection') {
    const candidate = args?.aiDiagnostics && typeof args.aiDiagnostics === 'object'
      ? args.aiDiagnostics
      : settings.aiDiagnostics;
    const res = await testAiConnection(candidate, { fetchImpl: ctx.fetchImpl || fetch });
    return {
      content: [{ type: 'text', text: res.message || (res.ok ? 'OK' : 'Failed') }],
      structuredContent: res
    };
  }

  throw Object.assign(new Error(`未知工具: ${name}`), { code: -32601 });
}

export function createJsonRpcDispatcher(ctx) {
  return async function dispatch(msg) {
    if (!msg || typeof msg !== 'object') return null;
    const { id, method, params } = msg;
    const isNotification = id === undefined || id === null;

    const reply = (result) => (isNotification ? null : { jsonrpc: '2.0', id, result });
    const replyError = (code, message) => (isNotification ? null : { jsonrpc: '2.0', id, error: { code, message } });

    try {
      if (method === 'initialize') {
        const clientProto = typeof params?.protocolVersion === 'string' && params.protocolVersion
          ? params.protocolVersion
          : '2025-03-26';
        return reply({
          protocolVersion: clientProto,
          capabilities: getServerCapabilities(),
          serverInfo: {
            name: 'stack-agy-usage',
            version: '0.1.0'
          }
        });
      }
      if (method === 'notifications/initialized') {
        return null;
      }
      if (method === 'ping') {
        return reply({});
      }
      if (method === 'resources/list') {
        return reply({ resources: getResourcesList() });
      }
      if (method === 'resources/templates/list') {
        return reply({ resourceTemplates: [] });
      }
      if (method === 'prompts/list') {
        return reply({ prompts: [] });
      }
      if (method === 'resources/read') {
        const uri = params?.uri;
        if (uri !== APP_RESOURCE_URI) {
          return replyError(-32602, `未知资源: ${uri}`);
        }
        return reply({
          contents: [
            {
              uri: APP_RESOURCE_URI,
              mimeType: APP_MIME_TYPE,
              text: readAppHtml(),
              _meta: {
                ui: {
                  prefersBorder: false
                }
              }
            }
          ]
        });
      }
      if (method === 'tools/list') {
        const locale = resolveServerLocale(ctx.store.loadSettings());
        return reply({ tools: getToolsList(locale) });
      }
      if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        const result = await handleToolCall(toolName, toolArgs, ctx);
        return reply(result);
      }
      if (isNotification) return null;
      return replyError(-32601, `Method not found: ${method}`);
    } catch (err) {
      if (isNotification) return null;
      return replyError(err?.code || -32603, err?.message || 'Internal error');
    }
  };
}

function startStdioServer() {
  const dataDir = resolveDataDir();
  const store = createStore(dataDir);
  const capsuleDaemon = startUsageCapsuleDaemon({ store });
  const notifyToolsListChanged = () => {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })}\n`);
  };
  const dispatch = createJsonRpcDispatcher({
    store,
    notifyToolsListChanged,
    onSettingsChanged: () => capsuleDaemon.triggerSync()
  });

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity
  });

  rl.on('close', () => {
    capsuleDaemon.stop();
  });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    const resp = await dispatch(msg);
    if (resp) {
      process.stdout.write(`${JSON.stringify(resp)}\n`);
    }
  });
}

function isMainEntry() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === __filename;
  }
}

if (isMainEntry()) {
  startStdioServer();
}
