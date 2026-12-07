// 将官方 context_window_metadata.breakdown 与 transcript.jsonl 步级记录关联，
// 精确拆分为 8 大语义分类并输出可直接供 Treemap 渲染的块级结构。

const CATEGORY_META = [
  { key: 'system', label: '系统提示词' },
  { key: 'tools', label: '工具' },
  { key: 'skills', label: '技能' },
  { key: 'rules', label: '规则与记忆' },
  { key: 'files', label: '文件' },
  { key: 'tool_results', label: '工具结果' },
  { key: 'chat', label: '会话内容' },
  { key: 'free', label: '剩余空间' }
];

const FILE_TOOLS = new Set(['read_file', 'view_file', 'view_file_outline', 'view_code_item']);

function buildEventIndices(events = []) {
  const stepToTurn = new Map();
  const stepToTool = new Map();
  const mediaSteps = new Set();

  let turn = 0;
  let pendingToolNames = [];

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object') continue;
    const stepIdx = Number.isInteger(ev.step_index) ? ev.step_index : i;

    if (ev.type === 'USER_INPUT') {
      turn += 1;
      pendingToolNames = [];
      if (Array.isArray(ev.media) && ev.media.length > 0) {
        mediaSteps.add(stepIdx);
      }
    }
    stepToTurn.set(stepIdx, Math.max(1, turn));

    if (ev.type === 'PLANNER_RESPONSE') {
      if (Array.isArray(ev.tool_calls) && ev.tool_calls.length > 0) {
        pendingToolNames = ev.tool_calls
          .map((tc) => (typeof tc?.name === 'string' ? tc.name.trim() : ''))
          .filter(Boolean);
      } else {
        pendingToolNames = [];
      }
    } else if (ev.type === 'GENERIC') {
      if (pendingToolNames.length > 0) {
        const toolName = pendingToolNames.shift();
        if (toolName) stepToTool.set(stepIdx, toolName);
      }
    }
  }

  return { stepToTurn, stepToTool, mediaSteps, totalTurns: Math.max(1, turn) };
}

function parseChatChildLabel(rawLabel) {
  const m = String(rawLabel || '').trim().match(/^(\d+)\s*:\s*([A-Za-z0-9_]+)$/);
  if (!m) return null;
  return { stepIndex: Number(m[1]), stepType: m[2].toUpperCase() };
}

function toPct(tokens, denom) {
  if (!denom || denom <= 0) return 0;
  return Number(((tokens / denom) * 100).toFixed(2));
}

function estimateRemainingRequests(turnRecords = [], freeTokens = 0, fallbackAvgDelta = 2500) {
  if (freeTokens <= 0) return 0;
  const deltas = [];
  for (let i = 1; i < turnRecords.length; i++) {
    const prev = turnRecords[i - 1]?.contextTokensAfter;
    const cur = turnRecords[i]?.contextTokensAfter;
    if (prev != null && cur != null && cur > prev) {
      deltas.push(cur - prev);
    }
  }
  const avgDelta = deltas.length
    ? Math.max(500, deltas.slice(-6).reduce((a, b) => a + b, 0) / Math.min(6, deltas.length))
    : fallbackAvgDelta;
  return Math.max(1, Math.floor(freeTokens / avgDelta));
}

/**
 * 基于官方 breakdown 与事件序列构建 8 类上下文细分与 Treemap 矩形块。
 */
export function buildContextComposition({
  breakdown = null,
  events = [],
  usedTokens = 0,
  maxTokens = 256000,
  turnRecords = []
} = {}) {
  const safeMax = Math.max(1, Number(maxTokens) || 256000);
  const { stepToTurn, stepToTool, mediaSteps, totalTurns } = buildEventIndices(events);

  const sums = {
    system: 0,
    tools: 0,
    skills: 0,
    rules: 0,
    files: 0,
    tool_results: 0,
    chat: 0,
    free: 0
  };

  const subItems = {
    system: [],
    tools: [],
    skills: [],
    rules: []
  };

  const fileAgg = new Map(); // label -> { label, count, tokens }
  const toolResultAgg = new Map(); // toolName -> { name, count, tokens }
  const chatTurnAgg = new Map(); // turnNum -> { turnNumber, tokens }
  const turnToolsTokens = new Map(); // turnNum -> Map<toolName, { name, count, tokens }>
  let unallocatedChatTokens = 0;

  let source = 'estimated';
  let effectiveUsed = Math.max(0, Number(usedTokens) || 0);

  if (Array.isArray(breakdown) && breakdown.length > 0) {
    source = 'official';
    const breakdownSum = breakdown.reduce((s, g) => s + Math.max(0, Number(g.tokens) || 0), 0);
    if (effectiveUsed <= 0 && breakdownSum > 0) effectiveUsed = breakdownSum;

    for (const grp of breakdown) {
      const gName = String(grp?.label || '').trim().toLowerCase();
      const gTokens = Math.max(0, Number(grp?.tokens) || 0);
      const children = Array.isArray(grp?.children) ? grp.children : [];

      if (gName.includes('system') || gName.includes('plugin') || gName.includes('subagent')) {
        sums.system += gTokens;
        if (children.length) {
          for (const ch of children) {
            if (ch.tokens > 0) subItems.system.push({ label: ch.label || grp.label, tokens: ch.tokens });
          }
        } else if (gTokens > 0) {
          subItems.system.push({ label: grp.label, tokens: gTokens });
        }
      } else if (gName.includes('tool') || gName.includes('mcp')) {
        sums.tools += gTokens;
        for (const ch of children) {
          if (ch.tokens > 0) subItems.tools.push({ label: ch.label || grp.label, tokens: ch.tokens });
        }
      } else if (gName.includes('skill')) {
        sums.skills += gTokens;
        for (const ch of children) {
          if (ch.tokens > 0) subItems.skills.push({ label: ch.label || grp.label, tokens: ch.tokens });
        }
      } else if (gName.includes('rule') || gName.includes('memory')) {
        sums.rules += gTokens;
        for (const ch of children) {
          if (ch.tokens > 0) subItems.rules.push({ label: ch.label || grp.label, tokens: ch.tokens });
        }
      } else if (gName.includes('chat') || gName.includes('message')) {
        let childrenSum = 0;
        for (const ch of children) {
          const t = Math.max(0, Number(ch.tokens) || 0);
          childrenSum += t;
          if (t <= 0) continue;

          const parsed = parseChatChildLabel(ch.label);
          if (!parsed) {
            unallocatedChatTokens += t;
            continue;
          }

          const { stepIndex, stepType } = parsed;
          const toolName = stepToTool.get(stepIndex);
          const turnNum = stepToTurn.get(stepIndex) || 1;

          if (stepType === 'GENERIC' && toolName) {
            let tm = turnToolsTokens.get(turnNum);
            if (!tm) {
              tm = new Map();
              turnToolsTokens.set(turnNum, tm);
            }
            const tPrev = tm.get(toolName) || { name: toolName, count: 0, tokens: 0 };
            tPrev.count += 1;
            tPrev.tokens += t;
            tm.set(toolName, tPrev);
          }

          if (mediaSteps.has(stepIndex)) {
            sums.files += t;
            const prev = fileAgg.get('图片与附件') || { label: '图片与附件', count: 0, tokens: 0 };
            prev.count += 1;
            prev.tokens += t;
            fileAgg.set('图片与附件', prev);
          } else if (stepType === 'GENERIC' && toolName && FILE_TOOLS.has(toolName)) {
            sums.files += t;
            const prev = fileAgg.get(toolName) || { label: toolName, count: 0, tokens: 0 };
            prev.count += 1;
            prev.tokens += t;
            fileAgg.set(toolName, prev);
          } else if (stepType === 'GENERIC') {
            const name = toolName || '工具调用结果';
            sums.tool_results += t;
            const prev = toolResultAgg.get(name) || { name, count: 0, tokens: 0 };
            prev.count += 1;
            prev.tokens += t;
            toolResultAgg.set(name, prev);
          } else {
            const turnNum = stepToTurn.get(stepIndex) || 1;
            sums.chat += t;
            const prev = chatTurnAgg.get(turnNum) || { turnNumber: turnNum, tokens: 0 };
            prev.tokens += t;
            chatTurnAgg.set(turnNum, prev);
          }
        }
        const residual = Math.max(0, gTokens - childrenSum);
        if (residual > 0) {
          sums.chat += residual;
          unallocatedChatTokens += residual;
        }
      } else {
        // 未知顶层分组并入会话内容
        sums.chat += gTokens;
        unallocatedChatTokens += gTokens;
      }
    }

    // 与官方 reported usedTokens 对齐差值（若存在）
    const usedSum = sums.system + sums.tools + sums.skills + sums.rules + sums.files + sums.tool_results + sums.chat;
    if (effectiveUsed > usedSum) {
      const diff = effectiveUsed - usedSum;
      sums.chat += diff;
      unallocatedChatTokens += diff;
    } else if (usedSum > effectiveUsed) {
      effectiveUsed = usedSum;
    }
  } else {
    // 无 .db breakdown 时的轻量估算回退
    sums.system = Math.round(effectiveUsed * 0.04);
    sums.tools = Math.round(effectiveUsed * 0.03);
    sums.skills = Math.round(effectiveUsed * 0.02);
    sums.rules = Math.round(effectiveUsed * 0.01);
    sums.tool_results = Math.round(effectiveUsed * 0.35);
    sums.files = Math.round(effectiveUsed * 0.10);
    sums.chat = Math.max(0, effectiveUsed - (sums.system + sums.tools + sums.skills + sums.rules + sums.tool_results + sums.files));
    unallocatedChatTokens = sums.chat;
  }

  sums.free = Math.max(0, safeMax - effectiveUsed);
  const totalDenom = Math.max(safeMax, effectiveUsed, 1);

  const categories = CATEGORY_META.map((m) => ({
    key: m.key,
    label: m.label,
    tokens: sums[m.key],
    percent: toPct(sums[m.key], totalDenom)
  }));

  // 组装 Treemap 矩形块
  const blocks = [];

  if (sums.system > 0) {
    blocks.push({
      id: 'blk_system',
      category: 'system',
      title: '系统提示词',
      subtitle: '核心指令与内置上下文',
      tokens: sums.system,
      percent: toPct(sums.system, totalDenom),
      children: subItems.system.sort((a, b) => b.tokens - a.tokens).slice(0, 20)
    });
  }

  if (sums.tools > 0) {
    blocks.push({
      id: 'blk_tools',
      category: 'tools',
      title: `工具定义 (${subItems.tools.length || 1})`,
      subtitle: '内置工具与 MCP Schema',
      tokens: sums.tools,
      percent: toPct(sums.tools, totalDenom),
      children: subItems.tools.sort((a, b) => b.tokens - a.tokens).slice(0, 30)
    });
  }

  if (sums.skills > 0) {
    blocks.push({
      id: 'blk_skills',
      category: 'skills',
      title: '技能索引',
      subtitle: '可用 Skills 目录',
      tokens: sums.skills,
      percent: toPct(sums.skills, totalDenom),
      children: subItems.skills
    });
  }

  if (sums.rules > 0) {
    blocks.push({
      id: 'blk_rules',
      category: 'rules',
      title: '规则与记忆',
      subtitle: '全局与项目规则',
      tokens: sums.rules,
      percent: toPct(sums.rules, totalDenom),
      children: subItems.rules
    });
  }

  if (sums.files > 0) {
    const fileItems = Array.from(fileAgg.values()).sort((a, b) => b.tokens - a.tokens);
    blocks.push({
      id: 'blk_files',
      category: 'files',
      title: fileItems[0]?.count > 1 ? `${fileItems[0].label} ×${fileItems[0].count}` : (fileItems[0]?.label || '文件与图片'),
      subtitle: '文件读取与附件',
      tokens: sums.files,
      percent: toPct(sums.files, totalDenom),
      children: fileItems.map((it) => ({ label: `${it.label} (×${it.count})`, tokens: it.tokens }))
    });
  }

  if (sums.tool_results > 0) {
    const toolItems = Array.from(toolResultAgg.values()).sort((a, b) => b.tokens - a.tokens);
    if (toolItems.length >= 2) {
      const topTool = toolItems[0];
      const restTools = toolItems.slice(1);
      const restSum = restTools.reduce((s, t) => s + t.tokens, 0);
      blocks.push({
        id: 'blk_tool_top',
        category: 'tool_results',
        title: `${topTool.name} ×${topTool.count}`,
        subtitle: '工具结果',
        tokens: topTool.tokens,
        percent: toPct(topTool.tokens, totalDenom),
        children: [{ label: `${topTool.name} ×${topTool.count}`, tokens: topTool.tokens }]
      });
      if (restSum > 0) {
        const restCalls = restTools.reduce((s, t) => s + t.count, 0);
        blocks.push({
          id: 'blk_tool_rest',
          category: 'tool_results',
          title: `其他 ${restTools.length} 类工具 (×${restCalls})`,
          subtitle: '工具结果',
          tokens: restSum,
          percent: toPct(restSum, totalDenom),
          children: restTools.map((t) => ({ label: `${t.name} ×${t.count}`, tokens: t.tokens }))
        });
      }
    } else {
      const single = toolItems[0];
      blocks.push({
        id: 'blk_tool_results',
        category: 'tool_results',
        title: single ? `${single.name} ×${single.count}` : '工具调用输出',
        subtitle: '工具结果',
        tokens: sums.tool_results,
        percent: toPct(sums.tool_results, totalDenom),
        children: toolItems.map((t) => ({ label: `${t.name} ×${t.count}`, tokens: t.tokens }))
      });
    }
  }

  if (sums.chat > 0) {
    const turnsSorted = Array.from(chatTurnAgg.values()).sort((a, b) => a.turnNumber - b.turnNumber);
    if (turnsSorted.length >= 4) {
      const recentCount = 2;
      const olderTurns = turnsSorted.slice(0, turnsSorted.length - recentCount);
      const recentSlice = turnsSorted.slice(-recentCount);
      const olderSum = olderTurns.reduce((s, t) => s + t.tokens, 0) + unallocatedChatTokens;
      if (olderSum > 0) {
        blocks.push({
          id: 'blk_chat_older',
          category: 'chat',
          title: `更早的 ${olderTurns.length} 轮`,
          subtitle: '会话内容',
          tokens: olderSum,
          percent: toPct(olderSum, totalDenom),
          children: [
            ...olderTurns.slice(-15).reverse().map((t) => ({ label: `第 ${t.turnNumber} 轮对话`, tokens: t.tokens })),
            ...(unallocatedChatTokens > 0 ? [{ label: '其他历史消息', tokens: unallocatedChatTokens }] : [])
          ]
        });
      }
      for (const rt of recentSlice) {
        if (rt.tokens <= 0) continue;
        blocks.push({
          id: `blk_chat_t${rt.turnNumber}`,
          category: 'chat',
          title: `第 ${rt.turnNumber} 轮`,
          subtitle: '会话内容',
          tokens: rt.tokens,
          percent: toPct(rt.tokens, totalDenom),
          children: [{ label: `第 ${rt.turnNumber} 轮对话文本`, tokens: rt.tokens }]
        });
      }
    } else {
      blocks.push({
        id: 'blk_chat_all',
        category: 'chat',
        title: `共 ${totalTurns} 轮对话`,
        subtitle: '会话内容',
        tokens: sums.chat,
        percent: toPct(sums.chat, totalDenom),
        children: turnsSorted.map((t) => ({ label: `第 ${t.turnNumber} 轮对话`, tokens: t.tokens }))
      });
    }
  }

  if (sums.free > 0) {
    blocks.push({
      id: 'blk_free',
      category: 'free',
      title: '剩余空间',
      subtitle: `${Math.round(toPct(sums.free, totalDenom))}% 可用`,
      tokens: sums.free,
      percent: toPct(sums.free, totalDenom),
      children: []
    });
  }

  blocks.sort((a, b) => {
    if (a.category === 'free') return 1;
    if (b.category === 'free') return -1;
    return b.tokens - a.tokens;
  });

  const turnToolsByNumber = {};
  for (const [tNum, tMap] of turnToolsTokens.entries()) {
    turnToolsByNumber[tNum] = Array.from(tMap.values()).sort((a, b) => b.tokens - a.tokens || b.count - a.count);
  }

  return {
    source,
    usedTokens: effectiveUsed,
    maxTokens: safeMax,
    freeTokens: sums.free,
    usedPercent: Number(Math.min(100, (effectiveUsed / safeMax) * 100).toFixed(1)),
    estimatedRemainingRequests: estimateRemainingRequests(turnRecords, sums.free),
    categories,
    blocks,
    turnToolsByNumber
  };
}
