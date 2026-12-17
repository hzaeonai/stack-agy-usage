import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, resolveDataDir, writeJsonAtomic } from '../../server/store.mjs';
import { getSessionSnapshot } from '../../server/session-collector.mjs';
import { fetchQuotaSnapshot } from '../../server/quota-collector.mjs';
import { findAntigravityCdpTarget } from './cdp-discovery.mjs';
import { buildPageInstallExpression } from './page-runtime.mjs';

const BINDING_NAME = '__stackUsageCapsuleInvoke';

/**
 * 启动轻量胶囊守护器（可直接内嵌在 MCP Server 常驻进程中运行，共享同一份 store 与 dataDir）。
 */
export function startUsageCapsuleDaemon({ store }) {
  if (!store || process.env.STACK_AGY_USAGE_DISABLE_CAPSULE === '1') {
    return { stop() {}, triggerSync() {} };
  }

  const OWNER_TS = Date.now();
  const RUNTIME_HASH = crypto.createHash('sha1').update(`${OWNER_TS}:${process.pid}`).digest('hex').slice(0, 12);
  const statusPath = store.sidecarStatusPath || path.join(store.dataDir, 'sidecar_status.json');

  let stopped = false;
  let ws = null;
  let connectedPort = null;
  let cachedPort = null;
  let cdpSeq = 1;
  const pendingCalls = new Map();
  let lastTelemetryJson = '';
  let lastConfigJson = '';
  let lastStatusWriteMs = 0;

  function writeStatus(statusObj, force = false) {
    const now = Date.now();
    if (!force && now - lastStatusWriteMs < 4000) return;
    lastStatusWriteMs = now;
    try {
      writeJsonAtomic(statusPath, { ...statusObj, updatedAtMs: now });
    } catch { /* ignore */ }
  }

  function sendCdp(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        reject(new Error('cdp_not_open'));
        return;
      }
      const id = cdpSeq++;
      const timer = setTimeout(() => {
        pendingCalls.delete(id);
        reject(new Error(`cdp_timeout:${method}`));
      }, 4000);
      pendingCalls.set(id, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        pendingCalls.delete(id);
        reject(err);
      }
    });
  }

  function formatShortCountdown(text) {
    const s = String(text || '').trim();
    if (!s) return '';
    return s
      .replace(/\s*天\s*/g, 'd ')
      .replace(/\s*小时\s*/g, 'h ')
      .replace(/\s*分钟?\s*/g, 'm')
      .trim();
  }

  function extractQuotaSummary(quotaSnap) {
    const rawPools = Array.isArray(quotaSnap?.pools) ? quotaSnap.pools : [];
    const quotaPools = rawPools.slice(0, 2).map((pool) => {
      const rawBuckets = Array.isArray(pool.buckets) ? pool.buckets : [];
      const normalized = rawBuckets.map((b) => {
        let wk = String(b.windowKey || '').toLowerCase();
        const cd = String(b.countdownText || '');
        if (wk !== '5h' && wk !== '7d') {
          if (/天|day/i.test(cd)) wk = '7d';
          else wk = '5h';
        }
        return {
          windowKey: wk,
          remainingPercent: typeof b.remainingPercent === 'number' ? Math.round(b.remainingPercent) : null,
          countdownShort: formatShortCountdown(cd),
          countdownText: cd,
          resetTimeText: String(b.resetTimeText || '')
        };
      });
      // 固定顺序：5H 在前（外环），7D 周额度在后（内环）
      const b5h = normalized.find((b) => b.windowKey === '5h') || normalized.find((b) => !/天|day/i.test(b.countdownText)) || null;
      const b7d = normalized.find((b) => b.windowKey === '7d' && b !== b5h) || normalized.find((b) => b !== b5h) || null;
      const ordered = [
        b5h ? { ...b5h, windowKey: '5h' } : null,
        b7d ? { ...b7d, windowKey: '7d' } : null
      ].filter(Boolean);
      return {
        poolKey: String(pool.poolKey || ''),
        title: String(pool.title || ''),
        buckets: ordered
      };
    });

    const geminiPool = quotaPools.find((p) => /gemini/i.test(`${p.poolKey} ${p.title}`)) || quotaPools[0] || null;
    const g5h = geminiPool?.buckets.find((b) => b.windowKey === '5h') || null;
    const g7d = geminiPool?.buckets.find((b) => b.windowKey === '7d') || null;
    const geminiQuota = geminiPool
      ? {
          pct5h: g5h?.remainingPercent ?? null,
          pct7d: g7d?.remainingPercent ?? null,
          reset5h: g5h?.countdownShort || '',
          reset7d: g7d?.countdownShort || ''
        }
      : null;

    return { quotaPools, geminiQuota };
  }

  async function buildTelemetryPayload(targetConvId = '', { forceQuota = false } = {}) {
    const cleanId = typeof targetConvId === 'string' ? targetConvId.trim() : '';
    const settings = store.loadSettings();
    const quotaSnap = await fetchQuotaSnapshot({ settings, force: forceQuota }).catch(() => null);
    const { quotaPools, geminiQuota } = extractQuotaSummary(quotaSnap);

    const emptyPayload = {
      isNewSession: !cleanId,
      conversationId: cleanId,
      usedTokens: 0,
      maxTokens: 256000,
      contextPct: 0,
      cacheReadTokens: 0,
      inputTokens: 0,
      thinkingTokens: 0,
      replyTokens: 0,
      cacheHitRate: 0,
      speedTokPerSec: null,
      compacted: false,
      completedCompactCount: 0,
      hasPendingCompact: false,
      requestCount: 0,
      turnCount: 0,
      stepCount: 0,
      geminiQuota,
      quotaPools
    };
    if (!cleanId) return emptyPayload;

    const snap = await getSessionSnapshot({
      conversationId: cleanId,
      store,
      settings,
      includeQuota: false
    });
    if (!snap || !snap.ok) return emptyPayload;

    const replyTokens = Math.max(0, Number(snap.outputTokens || 0) - Number(snap.thinkingTokens || 0));
    return {
      isNewSession: false,
      conversationId: snap.conversationId || cleanId,
      usedTokens: Number(snap.context?.usedTokens || 0),
      maxTokens: Number(snap.context?.hostMaxTokens || 256000),
      contextPct: Number(snap.context?.hostPercent || 0),
      cacheReadTokens: Number(snap.cacheReadTokens || 0),
      inputTokens: Number(snap.inputTokens || 0),
      thinkingTokens: Number(snap.thinkingTokens || 0),
      replyTokens,
      cacheHitRate: Number(snap.cacheHitRate || 0),
      speedTokPerSec: snap.tps ?? null,
      compacted: Boolean(snap.context?.compacted),
      completedCompactCount: Number(snap.context?.completedCompactCount || 0),
      hasPendingCompact: Boolean(snap.context?.hasPendingCompact),
      requestCount: Number(snap.usageStats?.callCount || 0),
      turnCount: Number(snap.turnCount || 0),
      stepCount: Number(snap.stepCount || 0),
      geminiQuota,
      quotaPools
    };
  }

  async function readPageConversationId() {
    try {
      const res = await sendCdp('Runtime.evaluate', {
        expression: 'globalThis.__stackUsageCapsule?.readConversationId?.() || ""',
        returnByValue: true
      });
      const val = res?.result?.value;
      return typeof val === 'string' ? val.trim() : '';
    } catch {
      return '';
    }
  }

  async function ensurePageInjected() {
    if (stopped || !ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      const check = await sendCdp('Runtime.evaluate', {
        expression: `globalThis.__stackUsageCapsule?.hash === ${JSON.stringify(RUNTIME_HASH)}`,
        returnByValue: true
      });
      if (check?.result?.value === true) return true;

      await sendCdp('Runtime.enable');
      await sendCdp('Runtime.addBinding', { name: BINDING_NAME });
      const settings = store.loadSettings();
      const expr = buildPageInstallExpression({
        owner: OWNER_TS,
        hash: RUNTIME_HASH,
        bindingName: BINDING_NAME,
        initialConfig: settings.capsule
      });
      await sendCdp('Runtime.evaluate', { expression: expr });
      lastTelemetryJson = '';
      lastConfigJson = '';
      return true;
    } catch {
      return false;
    }
  }

  async function pushTelemetryAndConfig(force = false, explicitConvId = null, forceQuota = false) {
    if (stopped || !ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      const ready = await ensurePageInjected();
      if (!ready) return;

      const settings = store.loadSettings();
      const capsuleCfg = settings.capsule || { enabled: true, autoCompactEnabled: false, autoCompactThreshold: 80 };
      const cfgJson = JSON.stringify(capsuleCfg);
      if (force || cfgJson !== lastConfigJson) {
        lastConfigJson = cfgJson;
        await sendCdp('Runtime.evaluate', {
          expression: `globalThis.__stackUsageCapsule?.updateConfig?.(${cfgJson})`
        });
      }

      const convId = explicitConvId !== null ? explicitConvId : await readPageConversationId();
      const telemetry = await buildTelemetryPayload(convId, { forceQuota });
      const telJson = JSON.stringify(telemetry);
      if (force || telJson !== lastTelemetryJson) {
        lastTelemetryJson = telJson;
        await sendCdp('Runtime.evaluate', {
          expression: `globalThis.__stackUsageCapsule?.updateTelemetry?.(${telJson})`
        });
      }
    } catch { /* ignore */ }
  }

  async function handlePageBinding(rawPayload) {
    let msg;
    try {
      msg = JSON.parse(rawPayload);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.action === 'refreshTelemetry') {
      await pushTelemetryAndConfig(true, typeof msg.convId === 'string' ? msg.convId : null, msg.forceQuota === true);
    } else if (msg.action === 'updateCapsuleSettings' && msg.patch && typeof msg.patch === 'object') {
      store.saveSettings({ capsule: msg.patch });
      await pushTelemetryAndConfig(true);
    }
  }

  async function connectAndInject() {
    if (stopped) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const found = await findAntigravityCdpTarget(cachedPort);
    if (stopped) return;
    if (!found) {
      connectedPort = null;
      writeStatus({ connected: false, port: null, reason: 'devtools_port_missing' });
      return;
    }

    cachedPort = found.port;
    const socket = new WebSocket(found.target.webSocketDebuggerUrl);
    ws = socket;

    socket.addEventListener('open', async () => {
      if (stopped) {
        try { socket.close(); } catch { /* ignore */ }
        return;
      }
      connectedPort = found.port;
      writeStatus({ connected: true, port: found.port, reason: 'ok' }, true);
      try {
        await sendCdp('Runtime.enable');
        await pushTelemetryAndConfig(true);
      } catch {
        try { socket.close(); } catch { /* ignore */ }
      }
    });

    socket.addEventListener('message', (event) => {
      if (stopped) return;
      let data;
      try {
        data = JSON.parse(String(event.data || ''));
      } catch {
        return;
      }
      if (data.id && pendingCalls.has(data.id)) {
        const entry = pendingCalls.get(data.id);
        pendingCalls.delete(data.id);
        clearTimeout(entry.timer);
        if (data.error) entry.reject(new Error(data.error.message || 'cdp_error'));
        else entry.resolve(data.result);
        return;
      }
      if (data.method === 'Runtime.executionContextCreated') {
        setTimeout(() => { void pushTelemetryAndConfig(true); }, 350);
        return;
      }
      if (data.method === 'Runtime.bindingCalled' && data.params?.name === BINDING_NAME) {
        void handlePageBinding(data.params.payload);
      }
    });

    socket.addEventListener('close', () => {
      if (ws === socket) ws = null;
      connectedPort = null;
      for (const [, entry] of pendingCalls.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('cdp_closed'));
      }
      pendingCalls.clear();
      if (!stopped) writeStatus({ connected: false, port: null, reason: 'disconnected' }, true);
    });

    socket.addEventListener('error', () => {
      try { socket.close(); } catch { /* ignore */ }
    });
  }

  writeStatus({ connected: false, port: null, reason: 'starting' }, true);
  void connectAndInject();

  const loopTimer = setInterval(() => {
    if (stopped) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      void connectAndInject();
    } else {
      void pushTelemetryAndConfig(false);
      writeStatus({ connected: true, port: connectedPort, reason: 'ok' });
    }
  }, 2000);
  loopTimer.unref?.();

  return {
    triggerSync() {
      void pushTelemetryAndConfig(true);
    },
    stop() {
      stopped = true;
      clearInterval(loopTimer);
      for (const [, entry] of pendingCalls.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('stopped'));
      }
      pendingCalls.clear();
      try { ws?.close?.(); } catch { /* ignore */ }
      ws = null;
    }
  };
}

const __filename = fileURLToPath(import.meta.url);
const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === __filename;
  }
})();

if (isDirectRun) {
  const store = createStore(resolveDataDir());
  const daemon = startUsageCapsuleDaemon({ store });
  process.on('SIGTERM', () => { daemon.stop(); process.exit(0); });
  process.on('SIGINT', () => { daemon.stop(); process.exit(0); });
}
