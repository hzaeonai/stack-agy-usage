<!-- stack-readme:masthead -->
<div align="center">

<h1>stack-agy-usage</h1>

<p><strong>Usage and context monitoring plugin for Antigravity: inspect session context breakdowns, per-request call logs, timing &amp; tool efficiency, 5H/7D shared quotas, and AI drift diagnostics in dual official views, plus an optional native-styled composer capsule with manual/auto compaction.</strong></p>

<!-- stack-readme:metadata -->
<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-eab308?style=flat-square" alt="License · MIT"></a>
  <img src="https://img.shields.io/badge/Node.js-22%2B-3776ab?style=flat-square" alt="Node.js 22+">
  <img src="https://img.shields.io/badge/Version-0.1.0-16a34a?style=flat-square" alt="Version · 0.1.0">
</p>

<p><a href="README.md" hreflang="zh-CN">简体中文</a> &nbsp;·&nbsp; <strong>English</strong></p>

</div>
<!-- stack-readme:masthead:end -->

<!-- stack-readme:hero:start -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/stack-readme/en-hero-dark.svg">
    <img width="960" src="assets/stack-readme/en-hero.svg" alt="stack-agy-usage global usage dashboard and live session context pane with AI diagnostics, thinking effort, and 8-category context treemap">
  </picture>
</p>
<!-- stack-readme:hero:end -->

## Key Capabilities

- **Overview, Trends & Efficiency**: click **Usage** (or **用量看板**) in the left sidebar to inspect Desktop + CLI combined totals, a 53-week activity heatmap, and 24H / 7D / 30D spend trends. Below the trend chart, review **Timing & Tool Efficiency**: active-time breakdown (tool execution / TTFT wait / thinking / reply), token composition, and Top 10 rankings for tools, shell commands, workspaces, and skills. Use Antigravity's top-left back arrow to return to your conversation.
- **Session Context & All-Sessions Explorer**: open **Session Context** (or **会话上下文**) from the right auxiliary pane `+` menu for lightweight 3s active-session auto-follow; in the wide dashboard, switch between **Current Session** and **All Sessions** (searchable by title, workspace, or model, sortable 4 ways, click-through to context details). Includes the 8-category Context Window Treemap, thinking effort (`Low / Medium / High / XHigh`) switch tracking, instant post-`/compact` context fallback with a `Compacted` badge, per-turn drill-down, per-model soft budgets, and baseline session comparison.
- **Models & Call Explorer**: per-model cost and cache savings breakdown, cache hit records, and a searchable **Recent Calls** explorer with model filters, 4-way sorting (latest / cost / TTFT / decode speed), pagination, and direct session jump.
- **Shared Quotas & Pure Decode Speed**: live 5H / 7D shared quota pools with reset countdowns, plus weighted pure decode speed benchmarks (excluding TTFT, filtering `<50 tok` / `<0.35s` short tool steps and `>800 tok/s` buffered bursts) alongside median speed, mean TTFT, and **P95 TTFT**.
- **AI Session Diagnostics**: displays live context utilization, cache hit rate, thinking share, and per-turn delta at the top of the side pane. Configure any OpenAI-compatible model in **Usage → Settings** (DeepSeek / OpenAI / SiliconFlow / local Ollama / custom gateway, with thinking effort defaulting to Off for fast responses) to run on-demand or automatic semantic drift and quota-saving checks with per-session persistence.
- **Native-Styled Composer Capsule & Auto-Compact (Optional)**: embedded in the plugin's persistent MCP server process. When Antigravity is launched with a local debugging port, renders a transparent pill in the composer footer that reveals a rounded hover background (displaying context ring, token usage, and `t/s` decode rate only—no quota clutter). Click to open a compact popover showing turn/step counts, token breakdown, **Compact Now / Queue Compact**, and four-layer deduplicated **Auto-Compact** (50%–95% threshold slider synced with Settings, auto-reattaching after `Cmd+R` reloads, without touching `app.asar`).

## Installation

### Ask your agent to install it (recommended)

Send this to your agent:

```text
Please install this project in Antigravity: stack-agy-usage.
https://github.com/hzaeonai/stack-agy-usage
Check the installation instructions against my setup and preserve my existing settings. Verify it works and show me how to open or invoke it.
```

### Manual installation

Requires Node.js 22+ (pre-built single-file UI `plugin/dist/app.html` is bundled; rebuild only after modifying frontend code):

```bash
git clone https://github.com/hzaeonai/stack-agy-usage.git
cd stack-agy-usage
chmod +x install.sh
./install.sh
```

`install.sh` symlinks `~/.gemini/config/plugins/stack-agy-usage` to `./plugin`. Enable `stack-agy-usage` in **Plugins** to open **Usage** in the left sidebar and **Session Context** in the right auxiliary pane.

### Enable the composer capsule (optional on macOS)

All dashboard views work out of the box without a debugging port. To also mount the composer footer capsule and auto-compact controls, quit Antigravity and launch it with either option below (non-invasive, leaves `Antigravity.app` untouched):

```bash
# Option 1: Launch directly with a local debugging port
open -a "Antigravity" --args --remote-debugging-port=0

# Option 2: Create a Dock-ready launcher in ~/Applications (auto-generates a badged usage icon to distinguish from stock app)
./scripts/create-mac-launcher.sh
```

## Development & Verification

```bash
# Rebuild single-file UI and run all unit tests
npm --prefix web install
npm run build
npm test

# TypeScript check & local transcript smoke test
./web/node_modules/.bin/tsc -p web/tsconfig.json --noEmit
npm run smoke
```

<a name="license"></a>

## License

[MIT](LICENSE)
