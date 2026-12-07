import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import type { AppLocale, ContextCompositionBlock, LanguageSetting } from '../types';
import { MESSAGE_BUNDLES, type MessageKey } from './messages';

export function mapBcp47ToLocale(tag: string | null | undefined): AppLocale {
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

export function detectHostAppLocale(hostLocale?: string | null): AppLocale {
  if (hostLocale && String(hostLocale).trim()) {
    return mapBcp47ToLocale(hostLocale);
  }
  if (typeof navigator !== 'undefined') {
    const navLang = navigator.language || (Array.isArray(navigator.languages) ? navigator.languages[0] : '');
    if (navLang) return mapBcp47ToLocale(navLang);
  }
  return 'en';
}

export function resolveEffectiveLocale(setting: LanguageSetting | undefined, hostLocale?: string | null): AppLocale {
  if (setting === 'en' || setting === 'zh-CN' || setting === 'zh-TW') {
    return setting;
  }
  return detectHostAppLocale(hostLocale);
}

export function getLocaleNativeLabel(locale: AppLocale): string {
  if (locale === 'zh-CN') return '简体中文';
  if (locale === 'zh-TW') return '繁體中文';
  return 'English';
}

export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}

interface I18nContextValue {
  locale: AppLocale;
  hostLocale: string | null;
  detectedHostLocale: AppLocale;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-CN',
  hostLocale: null,
  detectedHostLocale: 'zh-CN',
  t: (key, vars) => interpolate(MESSAGE_BUNDLES['zh-CN'][key], vars)
});

export const I18nProvider: React.FC<{
  locale: AppLocale;
  hostLocale: string | null;
  children: React.ReactNode;
}> = ({ locale, hostLocale, children }) => {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const detectedHostLocale = useMemo(() => detectHostAppLocale(hostLocale), [hostLocale]);
  const bundle = MESSAGE_BUNDLES[locale] || MESSAGE_BUNDLES['zh-CN'];

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => {
      const tpl = bundle[key] ?? MESSAGE_BUNDLES['zh-CN'][key] ?? key;
      return interpolate(tpl, vars);
    },
    [bundle]
  );

  const value = useMemo(
    () => ({ locale, hostLocale, detectedHostLocale, t }),
    [locale, hostLocale, detectedHostLocale, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

const WEEKDAYS_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEKDAYS_TW = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDateWithWeekday(dateStr: string, locale: AppLocale): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  if (locale === 'en') {
    return `${WEEKDAYS_EN[d.getDay()]}, ${MONTHS_EN[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  }
  const wk = locale === 'zh-TW' ? WEEKDAYS_TW[d.getDay()] : WEEKDAYS_CN[d.getDay()];
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${wk}`;
}

export function formatMonthShort(month1to12: number, locale: AppLocale): string {
  if (locale === 'en') return MONTHS_EN[(month1to12 - 1 + 12) % 12] || String(month1to12);
  return `${month1to12}月`;
}

export function formatResetCountdown(
  resetIso: string | null,
  fallbackCountdown: string,
  fallbackTime: string,
  locale: AppLocale
): { countdown: string; resetTime: string } {
  if (!resetIso) return { countdown: fallbackCountdown, resetTime: fallbackTime };
  const ts = Date.parse(resetIso);
  if (!Number.isFinite(ts)) return { countdown: fallbackCountdown, resetTime: fallbackTime };
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const resetTime =
    locale === 'en'
      ? `${MONTHS_EN[d.getMonth()]} ${d.getDate()}, ${hh}:${mm}`
      : `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;

  const diffMs = ts - Date.now();
  if (diffMs <= 0) {
    return { countdown: MESSAGE_BUNDLES[locale]['quota.resetSoon'], resetTime };
  }
  const totalMin = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = Math.max(1, totalMin % 60);

  let countdown = '';
  if (locale === 'en') {
    countdown = days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  } else if (locale === 'zh-TW') {
    countdown = days > 0 ? `${days}天 ${hours}小時` : hours > 0 ? `${hours}小時 ${mins}分` : `${mins}分鐘`;
  } else {
    countdown = days > 0 ? `${days}天 ${hours}小时` : hours > 0 ? `${hours}小时 ${mins}分` : `${mins}分钟`;
  }
  return { countdown, resetTime };
}

export function localizeContextBlock(
  block: ContextCompositionBlock,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string
): { title: string; subtitle: string } {
  if (block.id === 'blk_system') return { title: t('ctx.blk.systemTitle'), subtitle: t('ctx.blk.systemSub') };
  if (block.id === 'blk_tools') {
    const m = block.title.match(/\((\d+)\)/);
    return { title: t('ctx.blk.toolsTitle', { n: m ? m[1] : block.children.length || 1 }), subtitle: t('ctx.blk.toolsSub') };
  }
  if (block.id === 'blk_skills') return { title: t('ctx.blk.skillsTitle'), subtitle: t('ctx.blk.skillsSub') };
  if (block.id === 'blk_rules') return { title: t('ctx.blk.rulesTitle'), subtitle: t('ctx.blk.rulesSub') };
  if (block.id === 'blk_files') {
    const isGeneric = block.title === '文件与图片';
    return { title: isGeneric ? t('ctx.blk.filesFallback') : block.title, subtitle: t('ctx.blk.filesSub') };
  }
  if (block.id === 'blk_tool_rest') {
    const m = block.title.match(/(\d+)\D+(\d+)/);
    return {
      title: m ? t('ctx.blk.toolOther', { n: m[1], calls: m[2] }) : block.title,
      subtitle: t('ctx.blk.toolResultsSub')
    };
  }
  if (block.id === 'blk_tool_top' || block.id === 'blk_tool_results') {
    const isFallback = block.title === '工具调用输出';
    return { title: isFallback ? t('ctx.blk.toolFallback') : block.title, subtitle: t('ctx.blk.toolResultsSub') };
  }
  if (block.id === 'blk_chat_older') {
    const m = block.title.match(/(\d+)/);
    return { title: m ? t('ctx.blk.chatOlder', { n: m[1] }) : block.title, subtitle: t('ctx.cat.chat') };
  }
  if (block.id.startsWith('blk_chat_t')) {
    const n = block.id.slice('blk_chat_t'.length);
    return { title: t('ctx.blk.chatTurn', { n }), subtitle: t('ctx.cat.chat') };
  }
  if (block.id === 'blk_chat_all') {
    const m = block.title.match(/(\d+)/);
    return { title: m ? t('ctx.blk.chatAll', { n: m[1] }) : block.title, subtitle: t('ctx.cat.chat') };
  }
  if (block.id === 'blk_free') {
    const m = block.subtitle.match(/(\d+)/);
    return { title: t('ctx.cat.free'), subtitle: t('ctx.blk.freeAvail', { pct: m ? m[1] : Math.round(block.percent) }) };
  }
  return { title: block.title, subtitle: block.subtitle };
}

export function localizeContextChildLabel(
  rawLabel: string,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string
): string {
  const turnTextMatch = rawLabel.match(/^第\s*(\d+)\s*轮对话文本$/);
  if (turnTextMatch) return t('ctx.blk.chatTurnText', { n: turnTextMatch[1] });
  const turnMatch = rawLabel.match(/^第\s*(\d+)\s*轮对话$/);
  if (turnMatch) return t('ctx.blk.chatTurnDetail', { n: turnMatch[1] });
  if (rawLabel === '其他历史消息') return t('ctx.blk.chatOlderOther');
  return rawLabel;
}
