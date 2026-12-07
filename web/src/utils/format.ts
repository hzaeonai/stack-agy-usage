import type { Settings } from '../types';

export function formatTokens(n: number | null | undefined): string {
  const val = Number(n || 0);
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(val >= 100_000_000 ? 1 : 2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(val >= 100_000 ? 0 : 1)}K`;
  return String(Math.round(val));
}

export function formatDuration(sec: number | null | undefined): string {
  const s = Number(sec || 0);
  if (!Number.isFinite(s) || s <= 0) return '0s';
  if (s < 60) return `${Math.round(s)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatCost(costUSD: number | null | undefined, settings?: Partial<Settings>, decimals?: number): string {
  const usd = Number(costUSD || 0);
  if (!Number.isFinite(usd)) return '$0.00';
  const currency = settings?.currency === 'USD' ? 'USD' : 'CNY';
  const rate = Number(settings?.usdToCny || 7.25);
  const value = currency === 'CNY' ? usd * rate : usd;
  const symbol = currency === 'CNY' ? '¥' : '$';
  const prec = decimals !== undefined ? decimals : (value > 0 && value < 1 ? 4 : 2);
  return `${symbol}${value.toFixed(prec)}`;
}

export function formatShortTime(isoStr: string | null | undefined): string {
  if (!isoStr) return '-';
  const ts = Date.parse(isoStr);
  if (!Number.isFinite(ts)) return String(isoStr);
  const d = new Date(ts);
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${mo}-${da} ${hh}:${mm}`;
}
