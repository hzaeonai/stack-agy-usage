import { evaluateAutoCompactGuard, inspectQueuedItemIsCompact } from './compact-guard.mjs';

/**
 * 构造注入到 Antigravity 渲染页面的脚本源码。
 * 视觉严格对齐 Antigravity 原生界面：无框透明底栏幽灵按钮 + 纯黑白灰中性配色 + 系统无衬线 tabular-nums。
 */
export function buildPageInstallExpression({ owner, hash, bindingName, initialConfig }) {
  return `(${installUsageCapsuleRuntime.toString()})(${JSON.stringify(owner)}, ${JSON.stringify(hash)}, ${JSON.stringify(bindingName)}, ${JSON.stringify(initialConfig)}, ${inspectQueuedItemIsCompact.toString()}, ${evaluateAutoCompactGuard.toString()})`;
}

function installUsageCapsuleRuntime(
  owner,
  hash,
  bindingName,
  initialConfig,
  inspectQueuedItemIsCompactFn,
  evaluateAutoCompactGuardFn
) {
  if (globalThis.__stackUsageCapsule?.owner > owner) return 'superseded';
  if (globalThis.__stackUsageCapsule?.owner === owner && globalThis.__stackUsageCapsule?.hash === hash) return true;
  globalThis.__stackUsageCapsule?.dispose?.();

  let config = {
    enabled: initialConfig?.enabled !== false,
    autoCompactEnabled: initialConfig?.autoCompactEnabled === true,
    autoCompactThreshold: Number(initialConfig?.autoCompactThreshold ?? 80)
  };
  let telemetry = null;
  let disposed = false;
  let capsuleHost = null;
  let popoverHost = null;
  let toastHost = null;
  let toastTimer = null;
  let footerResizeObserver = null;
  let observedFooterBar = null;
  let lastCapsuleSig = '';
  let lastPopoverSig = '';
  let compactSubmitting = false;
  let oneShotCompactPending = false;
  let oneShotCompactConvId = '';
  let autoCompactTimer = null;
  let autoCompactTimerKind = '';
  const lastCompactByConv = new Map();

  const invokeSidecar = (payload) => {
    try {
      const fn = globalThis[bindingName];
      if (typeof fn === 'function') fn(JSON.stringify(payload));
    } catch { /* ignore */ }
  };

  const escHtml = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const fmtTok = (n) => {
    const v = Number(n) || 0;
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 1 : 2)}M`;
    if (v >= 1_000) return `${(v / 1_000).toFixed(v >= 100_000 ? 0 : 1)}K`;
    return String(Math.round(v));
  };

  const isDarkTheme = () => {
    const html = document.documentElement;
    const body = document.body;
    if (html.classList.contains('dark') || body.classList.contains('dark') || html.dataset.theme === 'dark') {
      return true;
    }
    if (html.classList.contains('light') || body.classList.contains('light') || html.dataset.theme === 'light') {
      return false;
    }
    try {
      const bg = getComputedStyle(body).backgroundColor || '';
      const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(bg);
      if (m) {
        const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
        return lum < 128;
      }
    } catch { /* ignore */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? false;
  };

  // Antigravity 原生柔和浅灰 + 克制蓝配色（告别死黑大黑条）
  const getNativePalette = (dark) =>
    dark
      ? {
          surface: '#1c1d21',
          pillBg: 'rgba(255, 255, 255, 0.07)',
          pillHover: 'rgba(255, 255, 255, 0.12)',
          surfaceHover: 'rgba(255, 255, 255, 0.08)',
          track: 'rgba(255, 255, 255, 0.10)',
          border: 'rgba(255, 255, 255, 0.09)',
          borderStrong: 'rgba(255, 255, 255, 0.15)',
          text: '#f4f4f5',
          muted: '#a1a1aa',
          faint: '#71717a',
          accent: '#60a5fa',
          accentSoft: '#93c5fd',
          ringInner: '#a78bfa',
          actionBg: 'rgba(96, 165, 250, 0.16)',
          actionFg: '#93c5fd',
          actionHover: 'rgba(96, 165, 250, 0.24)',
          ring: '#60a5fa',
          ok: '#34d399',
          okBg: 'rgba(52, 211, 153, 0.14)',
          warn: '#f59e0b',
          danger: '#f87171',
          shadow: '0 10px 32px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.08)'
        }
      : {
          surface: '#ffffff',
          pillBg: 'rgba(0, 0, 0, 0.045)',
          pillHover: 'rgba(0, 0, 0, 0.08)',
          surfaceHover: 'rgba(0, 0, 0, 0.055)',
          track: 'rgba(0, 0, 0, 0.07)',
          border: 'rgba(0, 0, 0, 0.08)',
          borderStrong: 'rgba(0, 0, 0, 0.13)',
          text: '#18181b',
          muted: '#71717a',
          faint: '#a1a1aa',
          accent: '#3b82f6',
          accentSoft: '#93c5fd',
          ringInner: '#818cf8',
          actionBg: 'rgba(59, 130, 246, 0.10)',
          actionFg: '#2563eb',
          actionHover: 'rgba(59, 130, 246, 0.16)',
          ring: '#3b82f6',
          ok: '#059669',
          okBg: 'rgba(16, 185, 129, 0.10)',
          warn: '#d97706',
          danger: '#dc2626',
          shadow: '0 10px 32px rgba(0, 0, 0, 0.09), 0 1px 3px rgba(0, 0, 0, 0.05)'
        };

  const showToast = (msg, isError = false) => {
    if (disposed) return;
    if (!toastHost || !toastHost.isConnected) {
      toastHost = document.createElement('div');
      toastHost.id = 'stack-agy-usage-toast-host';
      toastHost.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483646;pointer-events:none;';
      toastHost.attachShadow({ mode: 'open' });
      document.body.appendChild(toastHost);
    }
    const p = getNativePalette(isDarkTheme());
    toastHost.shadowRoot.innerHTML = `
      <style>
        .toast {
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", sans-serif;
          font-size: 12px;
          padding: 8px 12px;
          border-radius: 10px;
          background: ${p.surface};
          color: ${isError ? p.danger : p.text};
          border: 1px solid ${isError ? p.danger : p.border};
          box-shadow: ${p.shadow};
          max-width: 340px;
        }
      </style>
      <div class="toast">${escHtml(msg)}</div>
    `;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastHost?.shadowRoot) toastHost.shadowRoot.innerHTML = '';
    }, 3200);
  };

  // 严格从当前 DOM / URL 解析会话 ID；首页新会话返回 ''，绝不拿旧会话兜底
  const readConversationId = () => {
    try {
      const view = document.querySelector('[data-testid="conversation-view"][data-cascade-id]');
      const domId = view?.getAttribute('data-cascade-id') || '';
      if (/^[0-9a-f-]{36}$/i.test(domId)) return domId;
      const m = /\/c\/([0-9a-f-]{36})/i.exec(location.pathname || '');
      if (m) return m[1];
    } catch { /* ignore */ }
    return '';
  };

  const findMainFooterLeft = () => {
    const nonMain = '[data-side-panel-composer], [data-testid="side-question-tab-content"], [data-testid="subagent-tab-composer"], [data-testid="voice-dock-composer"]';
    for (const el of document.querySelectorAll('.agy-composer-footer > div:first-child')) {
      if (el.closest(nonMain)) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  };

  const findMainComposerBox = () => {
    const footer = findMainFooterLeft();
    if (!footer) return null;
    return footer.closest('form') || footer.closest('[data-testid*="composer"]') || footer.parentElement?.parentElement || null;
  };

  const readComposerControl = () => {
    const ib = findMainComposerBox();
    if (!ib) return null;

    let props = null;
    try {
      const fk = Object.keys(ib).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      let fiber = fk ? ib[fk] : null;
      let depth = 0;
      while (fiber && depth < 32) {
        const mp = fiber.memoizedProps;
        if (mp && (typeof mp.handleSubmit === 'function' || Array.isArray(mp.slashCommandItems))) {
          props = mp;
          break;
        }
        fiber = fiber.return;
        depth += 1;
      }
    } catch { /* ignore */ }

    const stopBtn = ib.querySelector('button[data-testid="stop-button"], button[aria-label*="Stop"], button[aria-label*="停止"]');
    const isRunning = Boolean(stopBtn && !stopBtn.disabled);

    let queuedCount = 0;
    let hasQueuedCompact = false;
    const qCard = document.querySelector('[data-testid="queued-messages-card"]');
    if (qCard) {
      const items = qCard.querySelectorAll('[data-testid*="queued-message"], li');
      queuedCount = Math.max(items.length, (qCard.textContent || '').trim() ? 1 : 0);
      if (/\/compact(?:\s|$)/i.test(qCard.textContent || '')) hasQueuedCompact = true;
    }
    if (Array.isArray(props?.queuedMessages)) {
      queuedCount = Math.max(queuedCount, props.queuedMessages.length);
      if (props.queuedMessages.some((it) => inspectQueuedItemIsCompactFn(it))) {
        hasQueuedCompact = true;
      }
    }

    const hasActiveBackgroundWork = Boolean(
      document.querySelector('[data-testid="background-tasks-indicator"], [data-testid="running-subagent-badge"]')
    );

    return { ib, props, isRunning, queuedCount, hasQueuedCompact, hasActiveBackgroundWork };
  };

  const isControlBusy = (ctrl) => Boolean(ctrl && (ctrl.isRunning || ctrl.hasActiveBackgroundWork || ctrl.queuedCount > 0));
  let wasAgentBusy = isControlBusy(readComposerControl());
  let lastObservedConvId = null;

  const triggerCompactContext = async ({ auto = false } = {}) => {
    if (compactSubmitting) return false;
    const convId = readConversationId();
    if (!convId) {
      if (!auto) showToast('当前为新会话，无需压缩上下文');
      return false;
    }
    const ctrl = readComposerControl();
    if (!ctrl) {
      if (!auto) showToast('未找到当前对话输入框', true);
      return false;
    }
    if (ctrl.hasQueuedCompact) {
      if (!auto) showToast('排队队列中已有待执行的 /compact');
      return false;
    }
    if (auto && (ctrl.isRunning || ctrl.queuedCount > 0 || ctrl.hasActiveBackgroundWork)) {
      return false;
    }
    if (ctrl.isRunning) {
      if (!auto) {
        if (oneShotCompactPending) {
          oneShotCompactPending = false;
          oneShotCompactConvId = '';
          showToast('已取消预约压缩');
        } else {
          oneShotCompactPending = true;
          oneShotCompactConvId = convId;
          showToast('当前正在回复，已预约在本轮结束后自动执行 /compact');
        }
        renderPopover(true);
      }
      return false;
    }

    const nextRecord = {
      at: Date.now(),
      reqCount: Number(telemetry?.requestCount || 0),
      completedCompactCount: Number(telemetry?.completedCompactCount || 0)
    };
    const prevRecord = lastCompactByConv.get(convId);

    const p = ctrl.props;
    const compactDef = Array.isArray(p?.slashCommandItems)
      ? p.slashCommandItems.find((x) => x?.info?.name === 'compact' || x?.title === 'compact')
      : null;

    if (typeof p?.handleSubmit === 'function' && compactDef?.info) {
      compactSubmitting = true;
      lastCompactByConv.set(convId, nextRecord);
      oneShotCompactPending = false;
      oneShotCompactConvId = '';
      try {
        const chunk = {
          $typeName: 'exa.codeium_common_pb.TextOrScopeItem',
          chunk: {
            case: 'item',
            value: {
              $typeName: 'exa.codeium_common_pb.ContextScopeItem',
              scopeItem: {
                case: 'slashCommand',
                value: {
                  $typeName: 'exa.codeium_common_pb.SlashCommandScopeItem',
                  info: compactDef.info,
                  argumentValues: {}
                }
              }
            }
          }
        };
        await p.handleSubmit([chunk], [], () => {});
        const pctNow = Math.round(telemetry?.contextPct || 0);
        showToast(
          auto
            ? `上下文已达 ${pctNow}%（> ${config.autoCompactThreshold}%），已自动执行 /compact`
            : '已触发 /compact 上下文压缩'
        );
        renderPopover(true);
        setTimeout(() => { if (!disposed) invokeSidecar({ action: 'refreshTelemetry', convId }); }, 1800);
        setTimeout(() => { if (!disposed) invokeSidecar({ action: 'refreshTelemetry', convId }); }, 4200);
        return true;
      } catch {
        if (prevRecord) lastCompactByConv.set(convId, prevRecord);
        else lastCompactByConv.delete(convId);
      } finally {
        compactSubmitting = false;
      }
    }

    const editor = ctrl.ib.querySelector('[contenteditable="true"]');
    if (editor && !(editor.textContent || '').trim()) {
      compactSubmitting = true;
      lastCompactByConv.set(convId, nextRecord);
      oneShotCompactPending = false;
      oneShotCompactConvId = '';
      try {
        editor.focus();
        document.execCommand('insertText', false, '/compact');
        await new Promise((r) => setTimeout(r, 120));
        const sendBtn = ctrl.ib.querySelector('button[data-testid="send-button"]');
        if (sendBtn && !sendBtn.disabled) sendBtn.click();
        else editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        showToast(auto ? '已自动发送 /compact 压缩上下文' : '已发送 /compact 压缩上下文');
        renderPopover(true);
        setTimeout(() => { if (!disposed) invokeSidecar({ action: 'refreshTelemetry', convId }); }, 1800);
        setTimeout(() => { if (!disposed) invokeSidecar({ action: 'refreshTelemetry', convId }); }, 4200);
        return true;
      } catch {
        if (prevRecord) lastCompactByConv.set(convId, prevRecord);
        else lastCompactByConv.delete(convId);
      } finally {
        compactSubmitting = false;
      }
    }

    if (!auto) showToast('输入框中有未发送草稿，请清空后重试或手动输入 /compact', true);
    return false;
  };

  const closePopover = () => {
    popoverHost?.remove();
    popoverHost = null;
    lastPopoverSig = '';
    lastCapsuleSig = '';
    syncCapsule();
  };

  const getActiveTelemetry = () => {
    const curId = readConversationId();
    const sharedQuota = {
      geminiQuota: telemetry?.geminiQuota || null,
      quotaPools: Array.isArray(telemetry?.quotaPools) ? telemetry.quotaPools : []
    };
    if (!curId) {
      return {
        isNewSession: true,
        conversationId: '',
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
        ...sharedQuota
      };
    }
    if (!telemetry || (telemetry.conversationId && telemetry.conversationId !== curId)) {
      return {
        isNewSession: false,
        conversationId: curId,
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
        ...sharedQuota
      };
    }
    return { isNewSession: false, ...telemetry, ...sharedQuota };
  };

  const getQuotaToneColor = (pct, p, normalColor) => {
    if (pct == null) return p.track;
    if (pct <= 10) return p.danger;
    if (pct <= 30) return p.warn;
    return normalColor;
  };

  const formatPoolName = (title) => {
    const lower = String(title || '').trim().toLowerCase();
    if (lower === 'gemini models') return 'Gemini';
    if (lower.includes('claude') || lower.includes('gpt')) return 'Claude & GPT';
    return title || '模型配额';
  };

  const renderPopover = (force = false) => {
    if (!popoverHost || !popoverHost.isConnected || !capsuleHost) return;
    const dark = isDarkTheme();
    const p = getNativePalette(dark);
    const ctx = getActiveTelemetry();
    const pct = Math.min(100, Math.round(Number(ctx.contextPct || 0)));
    const used = Number(ctx.usedTokens || 0);
    const maxTok = Number(ctx.maxTokens || 256000);
    const cacheRead = Number(ctx.cacheReadTokens || 0);
    const inputTok = Number(ctx.inputTokens || 0);
    const thinkTok = Number(ctx.thinkingTokens || 0);
    const replyTok = Number(ctx.replyTokens || 0);
    const hitRate = Number(ctx.cacheHitRate || 0);
    const turnCount = Number(ctx.turnCount || 0);
    const stepCount = Number(ctx.stepCount || 0);
    const speed = ctx.speedTokPerSec ?? null;
    const barColor = pct >= 90 ? p.danger : pct >= 75 ? p.warn : p.ring;
    const ctrl = readComposerControl();
    const isRunning = Boolean(ctrl?.isRunning);
    const canCompact = !ctx.isNewSession && used > 0;
    const sliderPct = Math.round(((config.autoCompactThreshold - 50) / 45) * 100);
    const quotaPools = Array.isArray(ctx.quotaPools) ? ctx.quotaPools : [];
    const quotaSig = quotaPools
      .map((pl) => `${pl.poolKey}:${(pl.buckets || []).map((b) => `${b.windowKey}=${b.remainingPercent}:${b.countdownText}`).join(',')}`)
      .join('|');

    const sig = `${dark}:${ctx.isNewSession ? 1 : 0}:${pct}:${used}:${maxTok}:${cacheRead}:${inputTok}:${thinkTok}:${replyTok}:${turnCount}:${stepCount}:${speed}:${ctx.compacted ? 1 : 0}:${config.autoCompactEnabled ? 1 : 0}:${config.autoCompactThreshold}:${oneShotCompactPending ? 1 : 0}:${isRunning ? 1 : 0}:${quotaSig}`;
    if (!force && sig === lastPopoverSig) return;
    lastPopoverSig = sig;

    const renderDualRingSvg = (pct5h, pct7d, size = 34, stroke = 2.6) => {
      const outerR = 13;
      const innerR = 8.4;
      const outerC = 2 * Math.PI * outerR;
      const innerC = 2 * Math.PI * innerR;
      const p5 = pct5h != null ? Math.max(0, Math.min(100, pct5h)) : null;
      const p7 = pct7d != null ? Math.max(0, Math.min(100, pct7d)) : null;
      const oOff = p5 != null ? outerC * (1 - p5 / 100) : outerC;
      const iOff = p7 != null ? innerC * (1 - p7 / 100) : innerC;
      const oCol = getQuotaToneColor(p5, p, p.accent);
      const iCol = getQuotaToneColor(p7, p, p.ringInner);
      return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" style="transform:rotate(-90deg);flex-shrink:0;">
          <circle cx="16" cy="16" r="${outerR}" fill="none" stroke="${p.track}" stroke-width="${stroke}"/>
          ${p5 != null ? `<circle cx="16" cy="16" r="${outerR}" fill="none" stroke="${oCol}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${outerC.toFixed(2)}" stroke-dashoffset="${oOff.toFixed(2)}"/>` : ''}
          <circle cx="16" cy="16" r="${innerR}" fill="none" stroke="${p.track}" stroke-width="${stroke}"/>
          ${p7 != null ? `<circle cx="16" cy="16" r="${innerR}" fill="none" stroke="${iCol}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${innerC.toFixed(2)}" stroke-dashoffset="${iOff.toFixed(2)}"/>` : ''}
        </svg>
      `;
    };

    const quotaSectionHtml = quotaPools.length
      ? `
        <div class="divider"></div>
        <div class="quota-grid">
          ${quotaPools.map((pool) => {
            const buckets = Array.isArray(pool.buckets) ? pool.buckets : [];
            const b5 = buckets.find((b) => b.windowKey === '5h') || null;
            const b7 = buckets.find((b) => b.windowKey === '7d') || null;
            const p5 = b5?.remainingPercent ?? null;
            const p7 = b7?.remainingPercent ?? null;
            const r5 = p5 != null && p5 >= 100 ? '满额' : (b5?.countdownShort || '');
            const r7 = p7 != null && p7 >= 100 ? '满额' : (b7?.countdownShort || '');
            const c5 = getQuotaToneColor(p5, p, p.accent);
            const c7 = getQuotaToneColor(p7, p, p.ringInner);
            return `
              <div class="quota-col">
                <div class="quota-col-title">${escHtml(formatPoolName(pool.title))}</div>
                <div class="quota-col-body">
                  ${renderDualRingSvg(p5, p7, 36, 2.7)}
                  <div class="quota-col-meta">
                    <div class="q-line">
                      <span class="q-dot" style="background:${c5}"></span>
                      <span class="muted">5H</span>
                      <strong class="num">${p5 != null ? `${p5}%` : '—'}</strong>
                      ${r5 ? `<span class="faint num q-rst">${escHtml(r5)}</span>` : ''}
                    </div>
                    <div class="q-line">
                      <span class="q-dot" style="background:${c7}"></span>
                      <span class="muted">周</span>
                      <strong class="num">${p7 != null ? `${p7}%` : '—'}</strong>
                      ${r7 ? `<span class="faint num q-rst">${escHtml(r7)}</span>` : ''}
                    </div>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `
      : '';

    const rect = capsuleHost.getBoundingClientRect();
    const popW = Math.min(316, Math.max(240, window.innerWidth - 24));
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.left));
    const bottom = Math.max(12, window.innerHeight - rect.top + 8);
    popoverHost.style.cssText = `position:fixed;left:${left}px;bottom:${bottom}px;z-index:2147483645;`;

    const compactLabel = oneShotCompactPending
      ? '取消预约'
      : isRunning
        ? '预约压缩'
        : '立即压缩';

    popoverHost.shadowRoot.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .pop {
          width: ${popW}px;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", sans-serif;
          font-size: 12px;
          line-height: 1.45;
          color: ${p.text};
          background: ${p.surface};
          border: 1px solid ${p.border};
          border-radius: 14px;
          box-shadow: ${p.shadow};
          padding: 14px 16px;
          -webkit-font-smoothing: antialiased;
        }
        .hd { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
        .title { font-weight: 600; font-size: 12.5px; display:inline-flex; align-items:center; gap:6px; letter-spacing: -0.01em; }
        .tag { font-size: 10.5px; padding: 1px 7px; border-radius: 999px; background: ${p.pillBg}; color: ${p.muted}; font-weight: 500; }
        .pct-hero { font-size: 15.5px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
        .pct-sub { font-size: 11px; color: ${p.muted}; font-variant-numeric: tabular-nums; margin-left: 5px; font-weight: 400; }
        .num { font-variant-numeric: tabular-nums; }
        .row { display:flex; align-items:center; justify-content:space-between; gap:8px; }
        .muted { color: ${p.muted}; }
        .faint { color: ${p.faint}; }
        .track { height: 3.5px; border-radius: 999px; background: ${p.track}; overflow: hidden; margin: 8px 0 7px; }
        .fill { height: 100%; border-radius: 999px; background: ${barColor}; transition: width .2s ease; }
        .meta-line { display:flex; align-items:center; justify-content:space-between; font-size: 11px; color: ${p.muted}; }
        .meta-strong { color: ${p.text}; font-weight: 500; font-variant-numeric: tabular-nums; }
        .divider { height: 1px; background: ${p.border}; margin: 11px 0; }
        .stats-strip { display:grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
        .stat-label { font-size: 10.5px; color: ${p.faint}; margin-bottom: 2px; }
        .stat-val { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; color: ${p.text}; white-space: nowrap; }
        .stat-sub { font-size: 10px; font-weight: 400; color: ${p.muted}; margin-left: 2px; }
        .quota-grid { display:grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
        .quota-col { display:flex; flex-direction:column; gap: 7px; min-width: 0; }
        .quota-col-title { font-size: 11.5px; font-weight: 600; color: ${p.text}; }
        .quota-col-body { display:flex; align-items:center; gap: 9px; }
        .quota-col-meta { display:flex; flex-direction:column; gap: 4px; min-width: 0; }
        .q-line { display:flex; align-items:center; gap: 4px; font-size: 11px; line-height: 1.2; white-space: nowrap; }
        .q-dot { width: 5px; height: 5px; border-radius: 999px; flex-shrink: 0; }
        .q-rst { font-size: 10px; margin-left: 2px; }
        .btn {
          border: 1px solid ${p.borderStrong};
          background: transparent;
          color: ${p.text};
          border-radius: 999px;
          height: 26px;
          padding: 0 11px;
          font-family: inherit;
          font-size: 11.5px;
          font-weight: 500;
          cursor: pointer;
          transition: background .12s ease, opacity .12s ease;
        }
        .btn:hover:not(:disabled) { background: ${p.surfaceHover}; }
        .btn:disabled { opacity: 0.38; cursor: not-allowed; }
        .btn.primary { background: ${p.actionBg}; border-color: transparent; color: ${p.actionFg}; }
        .btn.primary:hover:not(:disabled) { background: ${p.actionHover}; }
        .btn.on { background: ${p.okBg}; border-color: transparent; color: ${p.ok}; }
        .slider {
          -webkit-appearance: none;
          appearance: none;
          width: 100%;
          height: 3px;
          border-radius: 999px;
          background: linear-gradient(to right, ${p.accent} 0%, ${p.accent} ${sliderPct}%, ${p.track} ${sliderPct}%, ${p.track} 100%);
          outline: none;
          margin: 12px 0 8px;
          cursor: pointer;
        }
        .slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 12px;
          height: 12px;
          border-radius: 999px;
          background: ${p.surface};
          border: 1.5px solid ${p.accent};
          box-shadow: 0 1px 3px rgba(0,0,0,0.16);
          cursor: pointer;
        }
      </style>
      <div class="pop">
        <div class="hd">
          <span class="title">
            上下文窗口
            ${ctx.isNewSession ? '<span class="tag">新会话</span>' : (ctx.compacted ? '<span class="tag">已压缩</span>' : '')}
          </span>
          <span>
            <span class="pct-hero">${pct}%</span>
            <span class="pct-sub">${ctx.isNewSession ? '0 / ' + fmtTok(maxTok) : `${fmtTok(used)} / ${fmtTok(maxTok)}`}</span>
          </span>
        </div>

        <div class="track"><div class="fill" style="width:${pct}%"></div></div>

        <div class="meta-line">
          <span>${ctx.isNewSession ? '0 轮 · 0 步' : `第 <span class="meta-strong">${turnCount}</span> 轮 · <span class="meta-strong">${stepCount}</span> 步`}</span>
          <span>速率 <span class="meta-strong">${speed != null ? `${speed} tok/s` : '—'}</span></span>
        </div>

        <div class="divider"></div>

        <div class="stats-strip">
          <div>
            <div class="stat-label">缓存</div>
            <div class="stat-val">${fmtTok(cacheRead)}</div>
          </div>
          <div>
            <div class="stat-label">输入</div>
            <div class="stat-val">${fmtTok(inputTok)}</div>
          </div>
          <div>
            <div class="stat-label">思考</div>
            <div class="stat-val">${fmtTok(thinkTok)}</div>
          </div>
          <div>
            <div class="stat-label">回复</div>
            <div class="stat-val">${fmtTok(replyTok)}</div>
          </div>
        </div>

        ${quotaSectionHtml}

        <div class="divider"></div>

        <div>
          <div class="row">
            <span style="font-weight:600;font-size:12.5px;">上下文压缩</span>
            <div class="row" style="gap:6px;">
              <button type="button" id="btnCompactNow" class="btn primary" ${canCompact ? '' : 'disabled'}>${compactLabel}</button>
              <button type="button" id="btnAutoCompact" class="btn ${config.autoCompactEnabled ? 'on' : ''}">自动: ${config.autoCompactEnabled ? '开' : '关'}</button>
            </div>
          </div>
          <input id="rngThreshold" class="slider" type="range" min="50" max="95" step="5" value="${config.autoCompactThreshold}" />
          <div class="row muted" style="font-size:11px;">
            <span>当前 <strong class="num" style="color:${p.text}">${pct}%</strong></span>
            <span>&gt; <strong class="num" style="color:${p.text}">${config.autoCompactThreshold}%</strong> 结束自动压缩</span>
          </div>
        </div>
      </div>
    `;

    const shadow = popoverHost.shadowRoot;
    shadow.getElementById('btnCompactNow')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      void triggerCompactContext({ auto: false });
    });
    shadow.getElementById('btnAutoCompact')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      config = { ...config, autoCompactEnabled: !config.autoCompactEnabled };
      invokeSidecar({ action: 'updateCapsuleSettings', patch: { autoCompactEnabled: config.autoCompactEnabled } });
      renderPopover(true);
    });
    const slider = shadow.getElementById('rngThreshold');
    slider?.addEventListener('input', (ev) => {
      const v = Number(ev.target.value);
      if (Number.isFinite(v)) {
        config = { ...config, autoCompactThreshold: v };
        renderPopover(true);
      }
    });
    slider?.addEventListener('change', (ev) => {
      const v = Number(ev.target.value);
      if (Number.isFinite(v)) {
        invokeSidecar({ action: 'updateCapsuleSettings', patch: { autoCompactThreshold: v } });
      }
    });
  };

  const togglePopover = () => {
    if (popoverHost && popoverHost.isConnected) {
      closePopover();
      return;
    }
    popoverHost = document.createElement('div');
    popoverHost.id = 'stack-agy-usage-popover-host';
    popoverHost.attachShadow({ mode: 'open' });
    document.body.appendChild(popoverHost);
    lastCapsuleSig = '';
    syncCapsule();
    renderPopover(true);
    invokeSidecar({ action: 'refreshTelemetry', convId: readConversationId(), forceQuota: true });
  };

  // 根据底栏左侧真实可用宽度（扣除右侧操作区）动态分级，避免窄输入框下挤压模型栏或盖住右侧按钮
  const computeCapsuleTier = (footer) => {
    try {
      const bar = footer.parentElement;
      if (!bar) return 'full';
      const barW = bar.getBoundingClientRect().width;
      if (!barW) return 'full';
      let rightW = 0;
      for (const child of bar.children) {
        if (child === footer) continue;
        const r = child.getBoundingClientRect();
        if (r.width > 0) rightW += r.width;
      }
      const availW = barW - rightW;
      if (availW >= 430) return 'full';
      if (availW >= 340) return 'medium';
      if (availW >= 255) return 'compact';
      if (availW >= 185) return 'icon';
      return 'mini';
    } catch {
      return 'full';
    }
  };

  const ensureFooterResizeObserver = (footer) => {
    const bar = footer?.parentElement || null;
    if (!bar || typeof ResizeObserver !== 'function') return;
    if (observedFooterBar === bar && footerResizeObserver) return;
    footerResizeObserver?.disconnect();
    observedFooterBar = bar;
    footerResizeObserver = new ResizeObserver(() => {
      if (!disposed) syncCapsule();
    });
    footerResizeObserver.observe(bar);
    for (const child of bar.children) {
      if (child !== footer) footerResizeObserver.observe(child);
    }
  };

  const syncCapsule = () => {
    if (disposed || config.enabled === false) {
      capsuleHost?.remove();
      capsuleHost = null;
      closePopover();
      return;
    }
    const footer = findMainFooterLeft();
    if (!footer) return;
    ensureFooterResizeObserver(footer);
    if (!capsuleHost || !capsuleHost.isConnected || capsuleHost.parentElement !== footer) {
      capsuleHost?.remove();
      capsuleHost = document.createElement('div');
      capsuleHost.id = 'stack-agy-usage-capsule-host';
      capsuleHost.style.cssText = 'display:inline-flex;align-items:center;margin-left:2px;position:relative;flex-shrink:0;';
      capsuleHost.attachShadow({ mode: 'open' });
      footer.appendChild(capsuleHost);
      lastCapsuleSig = '';
    }

    const tier = computeCapsuleTier(footer);
    const dark = isDarkTheme();
    const p = getNativePalette(dark);
    const ctx = getActiveTelemetry();
    const pct = Math.min(100, Math.round(Number(ctx.contextPct || 0)));
    const used = Number(ctx.usedTokens || 0);
    const speed = ctx.speedTokPerSec ?? null;
    const isOpen = Boolean(popoverHost && popoverHost.isConnected);
    const ringColor = pct >= 90 ? p.danger : pct >= 75 ? p.warn : p.ring;
    const dashTotal = 40.84;
    const dashOffset = dashTotal * (1 - pct / 100);

    const gq = ctx.geminiQuota;
    const hasDualRing = Boolean(gq && (gq.pct5h != null || gq.pct7d != null));
    const g5 = gq?.pct5h != null ? Math.max(0, Math.min(100, gq.pct5h)) : null;
    const g7 = gq?.pct7d != null ? Math.max(0, Math.min(100, gq.pct7d)) : null;
    const outerCirc = 43.98; // r = 7.0
    const innerCirc = 25.13; // r = 4.0
    const outerOffset = g5 != null ? outerCirc * (1 - g5 / 100) : outerCirc;
    const innerOffset = g7 != null ? innerCirc * (1 - g7 / 100) : innerCirc;
    const outerCol = getQuotaToneColor(g5, p, p.accent);
    const innerCol = getQuotaToneColor(g7, p, p.ringInner);

    const tipParts = [`上下文 ${pct}%${!ctx.isNewSession && used > 0 ? ` (${fmtTok(used)})` : ''}${!ctx.isNewSession && speed != null ? ` · ${speed} t/s` : ''}`];
    if (hasDualRing) {
      const qLine = [
        g5 != null ? `Gemini 5H ${g5}%${gq.reset5h ? ` (${gq.reset5h})` : ''}` : '',
        g7 != null ? `周 ${g7}%${gq.reset7d ? ` (${gq.reset7d})` : ''}` : ''
      ].filter(Boolean).join(' · ');
      if (qLine) tipParts.push(qLine);
    }
    tipParts.push('点击展开详情与压缩控制');

    const sig = `${tier}:${dark}:${ctx.isNewSession ? 1 : 0}:${pct}:${used}:${speed ?? ''}:${isOpen ? 1 : 0}:${g5 ?? ''}:${g7 ?? ''}`;
    if (sig === lastCapsuleSig) return;
    lastCapsuleSig = sig;

    const showPct = tier === 'full' || tier === 'medium' || tier === 'compact';
    const showTokens = (tier === 'full' || tier === 'medium') && !ctx.isNewSession && used > 0;
    const showSpeed = tier === 'full' && !ctx.isNewSession && speed != null;
    const showDualRing = hasDualRing && tier !== 'mini';
    const showDualSep = showDualRing && (tier === 'full' || tier === 'medium');
    const pillPad = tier === 'mini' ? '0 7px' : tier === 'icon' ? '0 7px' : tier === 'compact' ? '0 8px' : '0 10px';
    const pillGap = tier === 'compact' || tier === 'icon' ? '4px' : '5px';

    const dualRingSvg = showDualRing
      ? `
        ${showDualSep ? '<span class="sep">·</span>' : ''}
        <svg width="15" height="15" viewBox="0 0 18 18" style="transform:rotate(-90deg);flex-shrink:0;" aria-label="Gemini 5H 与周额度">
          <circle cx="9" cy="9" r="7.0" fill="none" stroke="${p.track}" stroke-width="1.5"/>
          ${g5 != null ? `<circle cx="9" cy="9" r="7.0" fill="none" stroke="${outerCol}" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="${outerCirc}" stroke-dashoffset="${outerOffset.toFixed(2)}"/>` : ''}
          <circle cx="9" cy="9" r="4.0" fill="none" stroke="${p.track}" stroke-width="1.5"/>
          ${g7 != null ? `<circle cx="9" cy="9" r="4.0" fill="none" stroke="${innerCol}" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="${innerCirc}" stroke-dashoffset="${innerOffset.toFixed(2)}"/>` : ''}
        </svg>
      `
      : '';

    const shadow = capsuleHost.shadowRoot;
    shadow.innerHTML = `
      <style>
        .pill {
          display: inline-flex;
          align-items: center;
          gap: ${pillGap};
          height: 28px;
          padding: ${pillPad};
          border-radius: 999px;
          border: none;
          background: ${isOpen ? p.pillBg : 'transparent'};
          color: ${p.muted};
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", sans-serif;
          font-size: 12px;
          font-weight: 500;
          font-variant-numeric: tabular-nums;
          cursor: pointer;
          white-space: nowrap;
          transition: background .12s ease, color .12s ease;
          -webkit-font-smoothing: antialiased;
        }
        .pill:hover {
          background: ${p.pillBg};
          color: ${p.text};
        }
        .val { color: ${p.text}; font-weight: 500; }
        .sep { color: ${p.faint}; }
      </style>
      <button type="button" class="pill" title="${escHtml(tipParts.join('\n'))}">
        <svg width="13" height="13" viewBox="0 0 18 18" style="transform:rotate(-90deg);flex-shrink:0;">
          <circle cx="9" cy="9" r="6.5" fill="none" stroke="${p.track}" stroke-width="2"/>
          <circle cx="9" cy="9" r="6.5" fill="none" stroke="${ringColor}" stroke-width="2" stroke-linecap="round" stroke-dasharray="${dashTotal}" stroke-dashoffset="${dashOffset.toFixed(2)}"/>
        </svg>
        ${showPct ? `<span class="val">${pct}%</span>` : ''}
        ${showTokens ? `<span>${fmtTok(used)}</span>` : ''}
        ${showSpeed ? `<span class="sep">·</span><span>${speed} t/s</span>` : ''}
        ${dualRingSvg}
      </button>
    `;
    shadow.querySelector('.pill')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      togglePopover();
    });
  };

  const checkAutoCompactTick = () => {
    if (disposed) return;
    const curConvIdNow = readConversationId();
    if (lastObservedConvId !== null && curConvIdNow !== lastObservedConvId) {
      lastObservedConvId = curConvIdNow;
      wasAgentBusy = isControlBusy(readComposerControl());
      // 切换会话或新建会话时立即刷新胶囊与弹层，避免短暂残留上一会话数值
      syncCapsule();
      renderPopover(true);
      invokeSidecar({ action: 'refreshTelemetry', convId: curConvIdNow });
      return;
    }

    const ctrl = readComposerControl();
    if (!ctrl) return;
    const busyNow = isControlBusy(ctrl);
    if (lastObservedConvId === null) {
      lastObservedConvId = curConvIdNow;
      wasAgentBusy = busyNow;
      return;
    }

    const justFinishedTurn = wasAgentBusy && !busyNow;
    wasAgentBusy = busyNow;

    if (busyNow) {
      if (autoCompactTimer) {
        clearTimeout(autoCompactTimer);
        autoCompactTimer = null;
        autoCompactTimerKind = '';
      }
      return;
    }

    if (oneShotCompactPending) {
      if (oneShotCompactConvId && curConvIdNow && oneShotCompactConvId !== curConvIdNow) {
        oneShotCompactPending = false;
        oneShotCompactConvId = '';
        renderPopover(true);
        return;
      }
      if (autoCompactTimer && autoCompactTimerKind === 'oneshot') return;
      if (autoCompactTimer) clearTimeout(autoCompactTimer);
      autoCompactTimerKind = 'oneshot';
      autoCompactTimer = setTimeout(() => {
        autoCompactTimer = null;
        autoCompactTimerKind = '';
        if (disposed || !oneShotCompactPending) return;
        const latestCtrl = readComposerControl();
        if (!latestCtrl || isControlBusy(latestCtrl) || latestCtrl.hasQueuedCompact) return;
        void triggerCompactContext({ auto: false });
      }, 900);
      return;
    }

    if (!justFinishedTurn) return;
    invokeSidecar({ action: 'refreshTelemetry', convId: curConvIdNow });
    setTimeout(() => { if (!disposed) invokeSidecar({ action: 'refreshTelemetry', convId: curConvIdNow }); }, 1200);

    if (!config.autoCompactEnabled || !curConvIdNow) return;
    if (autoCompactTimer) clearTimeout(autoCompactTimer);
    autoCompactTimerKind = 'auto';
    autoCompactTimer = setTimeout(() => {
      autoCompactTimer = null;
      autoCompactTimerKind = '';
      if (disposed || !config.autoCompactEnabled) return;
      const latestCtrl = readComposerControl();
      const activeConvId = readConversationId();
      if (!activeConvId) return;
      const guard = evaluateAutoCompactGuardFn({
        threshold: Number(config.autoCompactThreshold ?? 80),
        context: telemetry,
        control: latestCtrl,
        prevRecord: lastCompactByConv.get(activeConvId) || null,
        activeConversationId: activeConvId,
        now: Date.now()
      });
      if (!guard.allow) return;
      void triggerCompactContext({ auto: true });
    }, 1800);
  };

  const onDocClick = (ev) => {
    if (!popoverHost) return;
    const path = ev.composedPath ? ev.composedPath() : [];
    if (path.includes(popoverHost) || path.includes(capsuleHost)) return;
    closePopover();
  };
  document.addEventListener('click', onDocClick, true);

  const domTimer = setInterval(syncCapsule, 1000);
  const compactTimer = setInterval(checkAutoCompactTick, 500);
  syncCapsule();

  globalThis.__stackUsageCapsule = {
    owner,
    hash,
    readConversationId,
    updateTelemetry(next) {
      telemetry = next;
      syncCapsule();
      renderPopover(false);
    },
    updateConfig(next) {
      config = { ...config, ...(next || {}) };
      syncCapsule();
      renderPopover(true);
    },
    dispose() {
      disposed = true;
      clearInterval(domTimer);
      clearInterval(compactTimer);
      footerResizeObserver?.disconnect();
      footerResizeObserver = null;
      observedFooterBar = null;
      if (autoCompactTimer) clearTimeout(autoCompactTimer);
      if (toastTimer) clearTimeout(toastTimer);
      document.removeEventListener('click', onDocClick, true);
      capsuleHost?.remove();
      popoverHost?.remove();
      toastHost?.remove();
    }
  };
  return true;
}
