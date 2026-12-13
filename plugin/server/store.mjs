import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_HEATMAP_COLORS = ['#ebedf0', '#e9d5ff', '#c084fc', '#9333ea', '#581c87'];

export const DEFAULT_SETTINGS = {
  language: 'auto', // 'auto' | 'en' | 'zh-CN' | 'zh-TW'
  lastHostLocale: '',
  currency: 'CNY',
  usdToCny: 7.25,
  includeCli: true,
  autoRefreshSec: 15,
  plan: {
    mode: 'auto', // 'auto' | 'custom'
    tierKey: 'auto', // 'auto' | 'free' | 'plus' | 'pro' | 'ultra_5x' | 'ultra_20x' | 'custom'
    region: 'US',
    customMonthlyPriceUSD: null
  },
  modelBudgets: {},
  customPricing: {},
  modelAliases: {},
  heatmapColors: [...DEFAULT_HEATMAP_COLORS],
  aiDiagnostics: {
    enabled: false,
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    thinkingEffort: 'off', // 'off' | 'low' | 'medium' | 'high' | 'default'
    autoTrigger: 'manual', // 'manual' | 'on_alert' | 'every_turn'
    timeoutSec: 20
  },
  capsule: {
    enabled: true,
    autoCompactEnabled: false,
    autoCompactThreshold: 80
  }
};

/**
 * 解析持久化数据目录。优先级：显式参数 > 环境变量 PLUGIN_DATA > 用户全局插件数据目录。
 */
export function resolveDataDir(cliArgs = process.argv.slice(2)) {
  for (let i = 0; i < cliArgs.length; i++) {
    const arg = cliArgs[i];
    if (arg.startsWith('--data-dir=')) {
      const val = arg.slice('--data-dir='.length).trim();
      if (val) return path.resolve(val);
    } else if (arg === '--data-dir' && cliArgs[i + 1]) {
      const val = String(cliArgs[i + 1]).trim();
      if (val) return path.resolve(val);
    }
  }
  const envDir = String(process.env.PLUGIN_DATA || '').trim();
  if (envDir) return path.resolve(envDir);
  return path.join(os.homedir(), '.gemini', 'config', 'plugin-data', 'stack-agy-usage');
}

export function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function readJsonSafe(filePath, fallback = null) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw || !raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  ensureDir(dir);
  const tmp = path.join(dir, `${path.basename(filePath)}.tmp.${process.pid}.${Date.now()}`);
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

const VALID_LANGUAGES = new Set(['auto', 'en', 'zh-CN', 'zh-TW']);

export function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const language = VALID_LANGUAGES.has(src.language) ? src.language : 'auto';
  const lastHostLocale =
    typeof src.lastHostLocale === 'string' ? src.lastHostLocale.trim().slice(0, 32) : '';
  const currency = src.currency === 'USD' ? 'USD' : 'CNY';
  const usdToCnyNum = Number(src.usdToCny);
  const usdToCny = Number.isFinite(usdToCnyNum) && usdToCnyNum > 0 && usdToCnyNum < 100 ? Number(usdToCnyNum.toFixed(4)) : DEFAULT_SETTINGS.usdToCny;
  const includeCli = src.includeCli !== false;
  const autoRefreshNum = Number(src.autoRefreshSec);
  const autoRefreshSec = Number.isFinite(autoRefreshNum) && autoRefreshNum >= 5 && autoRefreshNum <= 300
    ? Math.round(autoRefreshNum)
    : DEFAULT_SETTINGS.autoRefreshSec;

  const rawPlan = src.plan && typeof src.plan === 'object' ? src.plan : {};
  const customPrice = rawPlan.customMonthlyPriceUSD != null && rawPlan.customMonthlyPriceUSD !== ''
    ? Number(rawPlan.customMonthlyPriceUSD)
    : null;
  const plan = {
    mode: rawPlan.mode === 'custom' ? 'custom' : 'auto',
    tierKey: typeof rawPlan.tierKey === 'string' && rawPlan.tierKey.trim() ? rawPlan.tierKey.trim() : 'auto',
    region: typeof rawPlan.region === 'string' && rawPlan.region.trim() ? rawPlan.region.trim() : 'US',
    customMonthlyPriceUSD: Number.isFinite(customPrice) && customPrice >= 0 ? Number(customPrice.toFixed(2)) : null
  };

  const modelBudgets = {};
  if (src.modelBudgets && typeof src.modelBudgets === 'object') {
    for (const [k, v] of Object.entries(src.modelBudgets)) {
      if (!k || !v || typeof v !== 'object') continue;
      const limit = Number(v.softLimitTokens);
      const warnPct = Number(v.warnPercent);
      if (Number.isFinite(limit) && limit >= 4096) {
        modelBudgets[String(k)] = {
          softLimitTokens: Math.round(limit),
          warnPercent: Number.isFinite(warnPct) && warnPct >= 10 && warnPct <= 100 ? Math.round(warnPct) : 80
        };
      }
    }
  }

  const customPricing = {};
  if (src.customPricing && typeof src.customPricing === 'object') {
    for (const [k, v] of Object.entries(src.customPricing)) {
      if (!k || !v || typeof v !== 'object') continue;
      const inp = Number(v.inputPerMillion);
      const outp = Number(v.outputPerMillion);
      const cache = Number(v.cacheReadPerMillion ?? 0);
      if (Number.isFinite(inp) && inp >= 0 && Number.isFinite(outp) && outp >= 0) {
        customPricing[String(k)] = {
          displayName: typeof v.displayName === 'string' ? v.displayName.trim() : '',
          inputPerMillion: Number(inp.toFixed(6)),
          outputPerMillion: Number(outp.toFixed(6)),
          cacheReadPerMillion: Number.isFinite(cache) && cache >= 0 ? Number(cache.toFixed(6)) : 0
        };
      }
    }
  }

  const modelAliases = {};
  if (src.modelAliases && typeof src.modelAliases === 'object') {
    for (const [k, v] of Object.entries(src.modelAliases)) {
      if (typeof k === 'string' && k.trim() && typeof v === 'string' && v.trim()) {
        modelAliases[k.trim().toLowerCase()] = v.trim();
      }
    }
  }

  let heatmapColors = [...DEFAULT_HEATMAP_COLORS];
  if (Array.isArray(src.heatmapColors) && src.heatmapColors.length === 5) {
    const valid = src.heatmapColors.every((c) => typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c.trim()));
    if (valid) heatmapColors = src.heatmapColors.map((c) => c.trim());
  }

  const VALID_AI_PROVIDERS = new Set(['deepseek', 'openai', 'siliconflow', 'ollama', 'custom']);
  const VALID_AI_TRIGGERS = new Set(['manual', 'on_alert', 'every_turn']);
  const VALID_AI_EFFORTS = new Set(['off', 'low', 'medium', 'high', 'default']);
  const rawAi = src.aiDiagnostics && typeof src.aiDiagnostics === 'object' ? src.aiDiagnostics : {};
  const aiTimeoutNum = Number(rawAi.timeoutSec);
  const aiDiagnostics = {
    enabled: rawAi.enabled === true,
    provider: VALID_AI_PROVIDERS.has(rawAi.provider) ? rawAi.provider : DEFAULT_SETTINGS.aiDiagnostics.provider,
    baseUrl: typeof rawAi.baseUrl === 'string' ? rawAi.baseUrl.trim().replace(/\/+$/, '') : DEFAULT_SETTINGS.aiDiagnostics.baseUrl,
    apiKey: typeof rawAi.apiKey === 'string' ? rawAi.apiKey.trim() : '',
    model: typeof rawAi.model === 'string' ? rawAi.model.trim() : DEFAULT_SETTINGS.aiDiagnostics.model,
    thinkingEffort: VALID_AI_EFFORTS.has(rawAi.thinkingEffort) ? rawAi.thinkingEffort : DEFAULT_SETTINGS.aiDiagnostics.thinkingEffort,
    autoTrigger: VALID_AI_TRIGGERS.has(rawAi.autoTrigger) ? rawAi.autoTrigger : DEFAULT_SETTINGS.aiDiagnostics.autoTrigger,
    timeoutSec: Number.isFinite(aiTimeoutNum) && aiTimeoutNum >= 5 && aiTimeoutNum <= 60
      ? Math.round(aiTimeoutNum)
      : DEFAULT_SETTINGS.aiDiagnostics.timeoutSec
  };

  const rawCapsule = src.capsule && typeof src.capsule === 'object' ? src.capsule : {};
  const thresholdNum = Number(rawCapsule.autoCompactThreshold);
  const capsule = {
    enabled: rawCapsule.enabled !== false,
    autoCompactEnabled: rawCapsule.autoCompactEnabled === true,
    autoCompactThreshold: Number.isFinite(thresholdNum) && thresholdNum >= 50 && thresholdNum <= 95
      ? Math.round(thresholdNum)
      : DEFAULT_SETTINGS.capsule.autoCompactThreshold
  };

  return {
    language,
    lastHostLocale,
    currency,
    usdToCny,
    includeCli,
    autoRefreshSec,
    plan,
    modelBudgets,
    customPricing,
    modelAliases,
    heatmapColors,
    aiDiagnostics,
    capsule
  };
}

export function createStore(dataDir) {
  const dir = dataDir || resolveDataDir();
  const settingsPath = path.join(dir, 'settings.json');
  const activeSessionPath = path.join(dir, 'active_session.json');
  const ledgerCachePath = path.join(dir, 'ledger_cache.json');
  const aiDiagCachePath = path.join(dir, 'ai_diag_cache.json');
  const sidecarStatusPath = path.join(dir, 'sidecar_status.json');

  return {
    dataDir: dir,
    settingsPath,
    activeSessionPath,
    ledgerCachePath,
    aiDiagCachePath,
    sidecarStatusPath,
    loadSettings() {
      return sanitizeSettings(readJsonSafe(settingsPath, DEFAULT_SETTINGS));
    },
    saveSettings(patchOrFull) {
      const current = this.loadSettings();
      const merged = sanitizeSettings({
        ...current,
        ...(patchOrFull && typeof patchOrFull === 'object' ? patchOrFull : {}),
        plan: {
          ...current.plan,
          ...(patchOrFull?.plan && typeof patchOrFull.plan === 'object' ? patchOrFull.plan : {})
        },
        modelBudgets: patchOrFull?.modelBudgets !== undefined ? patchOrFull.modelBudgets : current.modelBudgets,
        customPricing: patchOrFull?.customPricing !== undefined ? patchOrFull.customPricing : current.customPricing,
        modelAliases: patchOrFull?.modelAliases !== undefined ? patchOrFull.modelAliases : current.modelAliases,
        aiDiagnostics: {
          ...current.aiDiagnostics,
          ...(patchOrFull?.aiDiagnostics && typeof patchOrFull.aiDiagnostics === 'object' ? patchOrFull.aiDiagnostics : {})
        },
        capsule: {
          ...current.capsule,
          ...(patchOrFull?.capsule && typeof patchOrFull.capsule === 'object' ? patchOrFull.capsule : {})
        }
      });
      writeJsonAtomic(settingsPath, merged);
      return merged;
    },
    getActiveSession() {
      return readJsonSafe(activeSessionPath, null);
    },
    getSidecarStatus() {
      return readJsonSafe(sidecarStatusPath, null);
    },
    loadLedgerCache() {
      return readJsonSafe(ledgerCachePath, null);
    },
    saveLedgerCache(cacheObj) {
      writeJsonAtomic(ledgerCachePath, cacheObj);
    },
    clearLedgerCache() {
      try {
        if (fs.existsSync(ledgerCachePath)) fs.unlinkSync(ledgerCachePath);
      } catch {
        // ignore
      }
    },
    loadAiDiagCache() {
      const data = readJsonSafe(aiDiagCachePath, {});
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    },
    saveAiDiagCache(cacheObj) {
      writeJsonAtomic(aiDiagCachePath, cacheObj && typeof cacheObj === 'object' ? cacheObj : {});
    },
    clearAiDiagCache() {
      try {
        if (fs.existsSync(aiDiagCachePath)) fs.unlinkSync(aiDiagCachePath);
      } catch {
        // ignore
      }
    }
  };
}
