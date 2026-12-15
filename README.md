<!-- stack-readme:masthead -->
<div align="center">

<h1>stack-agy-usage</h1>

<p><strong>Antigravity 用量与上下文监控插件：在官方双入口看板中查看会话上下文构成、调用明细、耗时与工具效率、5H/7D 共享额度与 AI 防漂移诊断，并可选在聊天输入框底栏挂载原生风格上下文胶囊与自动压缩。</strong></p>

<!-- stack-readme:metadata -->
<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF%E8%AF%81-MIT-eab308?style=flat-square" alt="许可证 · MIT"></a>
  <img src="https://img.shields.io/badge/Node.js-22%2B-3776ab?style=flat-square" alt="Node.js 22+">
  <img src="https://img.shields.io/badge/%E7%89%88%E6%9C%AC-0.1.0-16a34a?style=flat-square" alt="版本 · 0.1.0">
</p>

<p><strong>简体中文</strong> &nbsp;·&nbsp; <a href="README.en.md" hreflang="en">English</a></p>

</div>
<!-- stack-readme:masthead:end -->

<!-- stack-readme:hero:start -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/stack-readme/hero-dark.svg">
    <img width="960" src="assets/stack-readme/hero.svg" alt="stack-agy-usage 全局用量看板与右侧实时会话上下文监控（含 AI 会话诊断、思考强度与 8 类上下文 Treemap）">
  </picture>
</p>
<!-- stack-readme:hero:end -->

## 核心能力

- **总览与趋势效率**：点击左侧栏 **「用量看板」**（英文界面为 **「Usage」**），查看桌面端 + CLI 跨端总览、53 周热力图、今日 24H / 近 7 天 / 近 30 天消费走势；趋势页下方衔接 **耗时分布与工具效率**（工具执行 / 模型等待 TTFT / 模型思考 / 模型回复四维环形图、Token 构成环形图，以及工具调用 TOP 10、终端命令 TOP 10、项目与技能排行）。使用 Antigravity 左上角后退箭头即可返回对话。
- **上下文与全部会话**：在右侧辅助栏 `+` 号打开 **「会话上下文」**（**「Session Context」**）可 3 秒轻量跟随当前活跃会话；宽屏看板提供 **当前会话 / 全部会话** 切换（支持标题、项目、模型检索与 4 维排序，点击直达详情）。完整展示 8 类官方语义树图（Treemap）、思考强度（`Low / Medium / High / XHigh`）调档记录、`/compact` 压缩后上下文即时回落与 `已压缩` 标记、每轮轨迹下钻、按模型软预算预警与基准会话对比。
- **模型费用与调用明细**：统计各模型费用与缓存节省收益；**调用明细**探索器支持关键词搜索、按模型筛选、4 维排序（最新 / 成本 / 首字 / 速度）与分页，点击会话标题直达上下文页。
- **共享额度与纯解码速度**：实时展示 5H / 7D 共享额度池与重置倒计时；各模型输出速度采用加权纯解码算法（扣除 TTFT，过滤 `<50 tok` / `<0.35s` 短步与 `>800 tok/s` 突刺），并展示中位数、平均首字与 **P95 首字延迟（TTFT）**。
- **AI 会话诊断**：侧栏顶部实时展示上下文水位、缓存命中、思考占比与本轮增量。在 **用量看板 → 设置** 配置 OpenAI 兼容模型（支持 DeepSeek / OpenAI / 硅基流动 / 本地 Ollama / 自定义网关，默认关闭思考以快速响应）后，可手动或按轮触发防漂移与省额度分析，结果按会话本地持久化。
- **输入框原生胶囊与上下文压缩（可选）**：内嵌于插件常驻进程，当 Antigravity 开启本地调试端口时，在聊天输入框底栏渲染默认透明、悬停浮现全圆角浅灰底的原生胶囊（仅展示上下文占比、Token 用量与 `t/s` 速率，不展示额度）；点击展开浮层查看当前轮次/步数与构成明细，支持 **立即压缩 / 预约压缩** 以及四层防重 **自动压缩**（50%–95% 阈值滑块，与设置页实时同步，页面 `Cmd+R` 刷新自动重挂，不修改 `app.asar`）。

## 安装与使用

### 让 Agent 一键安装（推荐）

把下面这段话发给你的 Agent：

```text
请帮我安装这个项目到 Antigravity：stack-agy-usage。
https://github.com/hzaeonai/stack-agy-usage
先核对安装说明和我当前的环境，保留已有配置。安装后验证是否可用，告诉我在哪里打开或怎么调用。
```

### 手动安装

需本机已安装 Node.js 22+（仓库已内置预构建单文件前端 `plugin/dist/app.html`，修改源码后才需重新构建）：

```bash
git clone https://github.com/hzaeonai/stack-agy-usage.git
cd stack-agy-usage
chmod +x install.sh
./install.sh
```

`install.sh` 会将 `~/.gemini/config/plugins/stack-agy-usage` 软链接到当前仓库的 `plugin/` 目录，在客户端右上角 **Plugins** 中启用即可打开左侧「用量看板」与右侧「会话上下文」。

### 启用输入框胶囊（macOS 可选）

看板全部功能开箱即用、无需调试端口。如需同时在聊天输入框底栏显示上下文胶囊与自动压缩，可在退出 Antigravity 后任选以下方式启动（零侵入，不改动原版 `Antigravity.app`）：

```bash
# 方式一：终端直接以本地调试端口启动
open -a "Antigravity" --args --remote-debugging-port=0

# 方式二：在 ~/Applications 生成可拖入 Dock 的快捷启动器（自动合成带右下角蓝紫用量角标的专属图标）
./scripts/create-mac-launcher.sh
```

## 开发与校验命令

```bash
# 重新构建前端单文件并运行全部单元测试
npm --prefix web install
npm run build
npm test

# 前端 TypeScript 类型检查 & 本机真实日志冒烟检查
./web/node_modules/.bin/tsc -p web/tsconfig.json --noEmit
npm run smoke
```

<a name="license"></a>

## 许可证

[MIT](LICENSE)
