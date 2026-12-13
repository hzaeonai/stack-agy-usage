/**
 * 自动压缩四层防重守卫（与 Sidecar 注入脚本共享）。
 */
export function inspectQueuedItemIsCompact(item) {
  if (!item) return false;
  if (typeof item === 'string') return /^\s*\/compact(?:\s|$)/i.test(item);
  if (typeof item !== 'object') return false;
  try {
    const step = item.step && typeof item.step === 'object' ? item.step : item;
    if (typeof step.userResponse === 'string' && /^\s*\/compact(?:\s|$)/i.test(step.userResponse)) {
      return true;
    }
    if (typeof step.text === 'string' && /^\s*\/compact(?:\s|$)/i.test(step.text)) {
      return true;
    }
    const items = Array.isArray(step.items) ? step.items : [];
    for (const entry of items) {
      if (!entry || typeof entry !== 'object') continue;
      const ch = entry.chunk && typeof entry.chunk === 'object' ? entry.chunk : entry;
      if (ch.case === 'text' && typeof ch.value === 'string' && /^\s*\/compact(?:\s|$)/i.test(ch.value)) {
        return true;
      }
      if (ch.case === 'item' && ch.value && typeof ch.value === 'object') {
        const sc = ch.value.scopeItem;
        if (sc && sc.case === 'slashCommand') {
          const name = String(sc.value?.info?.name || sc.value?.name || '').trim().toLowerCase();
          if (name === 'compact') return true;
        }
      }
    }
  } catch { /* ignore */ }
  return false;
}

export function evaluateAutoCompactGuard({
  threshold = 80,
  context = null,
  control = null,
  prevRecord = null,
  activeConversationId = '',
  now = Date.now()
} = {}) {
  if (!control || control.isRunning) return { allow: false, reason: 'agent-running' };
  if (control.hasQueuedCompact) return { allow: false, reason: 'queued-compact-exists' };
  if (Number(control.queuedCount || 0) > 0) return { allow: false, reason: 'queued-messages-pending' };
  if (control.hasActiveBackgroundWork) return { allow: false, reason: 'background-work-active' };
  if (!context || typeof context !== 'object') return { allow: false, reason: 'no-context' };
  if (activeConversationId && context.conversationId && activeConversationId !== context.conversationId) {
    return { allow: false, reason: 'conversation-mismatch' };
  }
  if (context.hasPendingCompact) return { allow: false, reason: 'pending-compact-step' };
  if (context.compacted) return { allow: false, reason: 'already-compacted' };

  const pct = Number(context.contextPct || 0);
  if (pct <= Number(threshold ?? 80)) return { allow: false, reason: 'below-threshold' };

  if (prevRecord && typeof prevRecord === 'object') {
    const curCompleted = Number(context.completedCompactCount ?? 0);
    const prevCompleted = Number(prevRecord.completedCompactCount);
    if (Number.isFinite(prevCompleted) && prevCompleted >= 0 && curCompleted <= prevCompleted) {
      return { allow: false, reason: 'awaiting-previous-compact-completion' };
    }
    if (now - Number(prevRecord.at || 0) < 60_000) {
      return { allow: false, reason: 'cooldown' };
    }
    const reqCount = Number(context.requestCount || 0);
    if (reqCount > 0 && reqCount <= Number(prevRecord.reqCount || 0)) {
      return { allow: false, reason: 'no-new-requests' };
    }
  }
  return { allow: true, reason: 'ok' };
}
