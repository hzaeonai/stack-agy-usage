export type LanguageSetting = 'auto' | 'en' | 'zh-CN' | 'zh-TW';
export type AppLocale = 'en' | 'zh-CN' | 'zh-TW';

export type AiDiagnosticsProvider = 'deepseek' | 'openai' | 'siliconflow' | 'ollama' | 'custom';
export type AiDiagnosticsTrigger = 'manual' | 'on_alert' | 'every_turn';
export type AiDiagnosticsEffort = 'off' | 'low' | 'medium' | 'high' | 'default';

export interface AiDiagnosticsSettings {
  enabled: boolean;
  provider: AiDiagnosticsProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  thinkingEffort?: AiDiagnosticsEffort;
  autoTrigger: AiDiagnosticsTrigger;
  timeoutSec: number;
}

export interface AiDiagnosisResult {
  ok: boolean;
  notConfigured?: boolean;
  error?: string;
  conversationId?: string;
  turnCount?: number;
  stepCount?: number;
  model?: string;
  latencyMs?: number;
  generatedAtMs?: number;
  cached?: boolean;
  diagnosis?: {
    status: 'good' | 'watch' | 'action';
    driftRisk: 'low' | 'medium' | 'high';
    summary: string;
    driftAssessment: string;
    actions: string[];
    effortAdvice: string;
  };
}

export interface CapsuleSettings {
  enabled: boolean;
  autoCompactEnabled: boolean;
  autoCompactThreshold: number;
}

export interface Settings {
  language?: LanguageSetting;
  lastHostLocale?: string;
  currency: 'CNY' | 'USD';
  usdToCny: number;
  includeCli: boolean;
  autoRefreshSec: number;
  plan: {
    mode: 'auto' | 'custom';
    tierKey: string;
    region: string;
    customMonthlyPriceUSD: number | null;
  };
  modelBudgets: Record<string, { softLimitTokens: number; warnPercent: number }>;
  customPricing: Record<
    string,
    { displayName?: string; inputPerMillion: number; outputPerMillion: number; cacheReadPerMillion: number }
  >;
  modelAliases: Record<string, string>;
  heatmapColors: string[];
  aiDiagnostics?: AiDiagnosticsSettings;
  capsule?: CapsuleSettings;
}

export interface QuotaBucket {
  bucketId: string;
  windowKey: string;
  short: string;
  label: string;
  remainingFraction: number | null;
  remainingPercent: number | null;
  isExhausted: boolean;
  hasResetTime: boolean;
  resetTimeIso: string | null;
  countdownText: string;
  resetTimeText: string;
}

export interface QuotaPool {
  poolKey: string;
  groupId: string;
  title: string;
  description: string;
  modelIds: string[];
  buckets: QuotaBucket[];
}

export interface QuotaModelInfo {
  modelKey: string;
  displayName: string;
  rawId: string;
  poolKey: string;
  maxTokens: number | null;
  remainingFraction: number | null;
  remainingPercent: number | null;
}

export interface QuotaSnapshot {
  ok: boolean;
  fetchedAtMs: number;
  fromCache?: boolean;
  rateLimited?: boolean;
  retryAfterSec?: number;
  error?: string;
  plan: {
    status: string;
    tierKey: string;
    tierName: string;
    email: string | null;
    officialPriceUSD: number | null;
    priceNote: string;
  };
  pools: QuotaPool[];
  models: QuotaModelInfo[];
}

export interface SessionTurnToolItem {
  name: string;
  count: number;
  tokens: number;
}

export interface SessionTurnModelItem {
  modelKey: string;
  modelLabel: string;
  effort?: string | null;
  callCount: number;
}

export interface SessionModelUsage {
  modelKey: string;
  familyKey?: string;
  effort?: string | null;
  modelLabel: string;
  callCount: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  costUSD: number;
  savedUSD: number;
}

export interface SessionUsageStats {
  inputTokens: number | null;
  callCount: number | null;
  totalTokens: number | null;
}

export type SessionUsageSignal =
  | { kind: 'cache-drop'; beforePercent: number; afterPercent: number; extraInputTokens: number }
  | { kind: 'effort-cache-drop'; beforePercent: number; afterPercent: number; extraInputTokens: number }
  | { kind: 'long-context'; turns: number; contextTokens: number; inputTokens: number }
  | { kind: 'many-calls'; callCount: number; inputTokens: number }
  | { kind: 'large-tool-output'; tokens: number; toolName: string }
  | { kind: 'heavy-thinking'; thinkingTokens: number; sharePercent: number; effort?: string | null }
  | { kind: 'context-surge'; deltaTokens: number; contextTokens: number }
  | { kind: 'drift-risk'; callCount: number; toolName: string; repeatCount: number };

export interface SessionRealtimeGuidance {
  level: 'good' | 'watch' | 'action';
  headlineKey: string;
  metrics: {
    turns: number;
    contextPercent: number | null;
    cacheHitRate: number | null;
    thinkingShare: number | null;
    recentTurnDelta: number | null;
  };
  tips: Array<{
    kind: 'context' | 'thinking' | 'cache' | 'scope' | 'early-healthy' | 'healthy';
    params?: Record<string, string | number>;
  }>;
}

export interface SessionDiagnostics {
  status: 'attention' | 'limited' | 'clear';
  findings: { turnNumber: number; signals: SessionUsageSignal[] }[];
  guidance?: SessionRealtimeGuidance;
}

export interface SessionTurnItem {
  turnNumber: number;
  stepIndex: number;
  stepCount: number;
  createdAt: string;
  userPreview: string;
  contextTokens: number | null;
  deltaTokens: number | null;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  costUSD: number;
  savedUSD: number;
  avgTps: number | null;
  tools: SessionTurnToolItem[];
  models?: SessionTurnModelItem[];
  switchedFrom?: string | null;
  switchKind?: 'model' | 'effort' | null;
}

export interface ContextCompositionItem {
  label: string;
  tokens: number;
}

export interface ContextCompositionCategory {
  key: 'system' | 'tools' | 'skills' | 'rules' | 'files' | 'tool_results' | 'chat' | 'free';
  label: string;
  tokens: number;
  percent: number;
}

export interface ContextCompositionBlock {
  id: string;
  category: ContextCompositionCategory['key'];
  title: string;
  subtitle: string;
  tokens: number;
  percent: number;
  children: ContextCompositionItem[];
}

export interface ContextComposition {
  source: 'official' | 'estimated';
  usedTokens: number;
  maxTokens: number;
  freeTokens: number;
  usedPercent: number;
  estimatedRemainingRequests: number;
  categories: ContextCompositionCategory[];
  blocks: ContextCompositionBlock[];
}

export interface SessionSnapshot {
  ok: boolean;
  empty?: boolean;
  message?: string;
  conversationId: string;
  activeConversationId?: string;
  title: string;
  status: string;
  modelKey: string;
  modelLabel: string;
  modelBaseLabel?: string;
  modelEffort?: string | null;
  modelSwitchCount?: number;
  familySwitchCount?: number;
  effortSwitchCount?: number;
  modelsUsed?: SessionModelUsage[];
  usageStats?: SessionUsageStats;
  diagnostics?: SessionDiagnostics;
  latestAiDiagnosis?: AiDiagnosisResult | null;
  turnCount: number;
  stepCount: number;
  tps: number | null;
  totalTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheHitRate: number;
  sessionCostUSD: number;
  savedByCacheUSD: number;
  context: {
    usedTokens: number;
    hostMaxTokens: number;
    softBudgetTokens: number;
    warnPercent: number;
    hostPercent: number;
    softPercent: number;
    isOverWarn: boolean;
    compactionCount: number;
    compacted?: boolean;
    completedCompactCount?: number;
    hasPendingCompact?: boolean;
    breakdown: Array<{ label: string; tokens: number; children?: Array<{ label: string; tokens: number }> }> | null;
    composition?: ContextComposition;
  };
  recentTurns: SessionTurnItem[];
  quota: QuotaSnapshot | null;
  settings?: Settings;
  generatedAtMs: number;
}

export interface SessionListItem {
  conversationId: string;
  title: string;
  status: string;
  stepCount: number;
  updatedAtMs: number;
  source: string;
}

export interface PeriodBucket {
  tokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUSD: number;
  savedUSD: number;
  dailyAvgCostUSD: number;
  requests: number;
  activeDays: number;
}

export interface HeatmapDay {
  date: string;
  tokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUSD: number;
  savedUSD: number;
  requests: number;
  byModel: Record<string, number>;
}

export interface ModelStatsRow {
  modelKey: string;
  modelLabel: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUSD: number;
  savedUSD: number;
  requests: number;
  cacheHitRate: number;
}

export interface SpeedModelRow {
  modelKey: string;
  modelLabel: string;
  avgTps: number | null;
  p50Tps: number | null;
  avgTtftSec: number | null;
  p95TtftSec?: number | null;
  sampleCount: number;
  totalOutputTokens: number;
}

export interface EfficiencyBucket {
  tokens: number;
  costUSD: number;
  savedUSD: number;
  requests: number;
  toolCalls: number;
  avgTps: number | null;
  avgTtftSec: number | null;
  p95TtftSec: number | null;
  tokenBreakdown: {
    cacheRead: number;
    input: number;
    thinking: number;
    reply: number;
    total: number;
  };
  timings: {
    waitSec: number;
    thinkSec: number;
    replySec: number;
    toolSec: number;
    totalSec: number;
  };
  topTools: Array<{ name: string; count: number; durationSec: number }>;
  topCommands: Array<{ name: string; count: number }>;
  topSkills: Array<{ name: string; count: number; lastUsedMs: number }>;
  byWorkspace: Array<{ name: string; sessions: number; tokens: number; costUSD: number; requests: number }>;
}

export interface UsageSessionSummary {
  conversationId: string;
  title: string;
  workspace: string;
  source: string;
  modelLabel: string;
  tokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUSD: number;
  savedUSD: number;
  requests: number;
  turnCount: number;
  toolCalls: number;
  activeSec: number;
  contextUsed: number;
  contextMax: number;
  contextPercent: number;
  cacheHitRate: number;
  compacted: boolean;
  updatedAtMs: number;
}

export interface TrendModelBreakdown {
  label: string;
  tokens: number;
  costUSD: number;
  requests: number;
}

export interface UsageOverview {
  generatedAtMs: number;
  filters: { source: 'all' | 'desktop' | 'cli'; account: string };
  accounts: string[];
  firstUseDate: string | null;
  summaryCards: {
    totalTokens: number;
    peakDayTokens: number;
    peakDayDate: string;
    longestTaskSec: number;
    longestStreakDays: number;
    currentStreakDays: number;
  };
  periods: {
    all: PeriodBucket;
    today: PeriodBucket;
    month: PeriodBucket;
    year: PeriodBucket;
  };
  heatmap: Record<string, HeatmapDay>;
  byModel: ModelStatsRow[];
  speedByModel: SpeedModelRow[];
  recentRequests: Array<{
    eventId: string;
    conversationId: string;
    sessionTitle: string;
    workspace?: string;
    source: string;
    modelLabel: string;
    modelKey: string;
    createdAt: string;
    inputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    thinkingTokens?: number;
    totalTokens: number;
    tps: number | null;
    e2eTps?: number | null;
    ttftSec: number | null;
    streamingSec?: number | null;
    costUSD: number;
    savedByCacheUSD: number;
  }>;
  cacheRecords: Array<{
    eventId: string;
    sessionTitle: string;
    source: string;
    modelLabel: string;
    createdAt: string;
    inputTokens: number;
    cacheReadTokens: number;
    hitRate: number;
    savedByCacheUSD: number;
  }>;
  sessions?: UsageSessionSummary[];
  efficiency?: {
    today: EfficiencyBucket;
    week: EfficiencyBucket;
    month: EfficiencyBucket;
    all: EfficiencyBucket;
  };
  monthlyTrend: {
    hourlyPulse?: Array<{
      hour: number;
      label: string;
      date: string;
      tokens: number;
      inputTokens: number;
      cacheReadTokens: number;
      outputTokens: number;
      costUSD: number;
      savedUSD?: number;
      requests: number;
      models: TrendModelBreakdown[];
    }>;
    dailyPulse: Array<{
      date: string;
      tokens: number;
      inputTokens: number;
      cacheReadTokens: number;
      outputTokens: number;
      costUSD: number;
      savedUSD?: number;
      requests: number;
      models?: TrendModelBreakdown[];
    }>;
    weeklyBuckets: Array<{
      week: string;
      tokens: number;
      costUSD: number;
      requests: number;
      activeDays: number;
    }>;
    topDays: Array<{
      date: string;
      tokens: number;
      costUSD: number;
      requests: number;
    }>;
  };
  quota: QuotaSnapshot | null;
  settings: Settings;
  sidecarStatus?: {
    connected: boolean;
    port: number | null;
    reason?: string;
    updatedAtMs?: number;
  } | null;
  planCatalog: Record<string, { key: string; name: string; monthlyPriceUSD: number; note: string }>;
}
