<!-- stack-readme:masthead -->
<div align="center">

<h1>stack-agy-usage</h1>

<p><strong>Native, non-invasive Antigravity usage &amp; context monitoring plugin with dual official views for context breakdown, AI drift diagnostics, 5H/7D shared quotas, and cost trends.</strong></p>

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

- **Global Usage Dashboard**: click **Usage** (or **用量看板**) in the left sidebar to inspect Desktop + CLI combined totals, 53-week activity heatmap, per-model costs and cache savings, 5H/7D shared quota pools, output speed / TTFT benchmarks, and 24H / 7D / 30D trends.
- **Live Session Context Pane**: open **Session Context** (or **会话上下文**) from the right auxiliary pane `+` menu for lightweight 3s active-session auto-follow, full model + thinking effort (`Low / Medium / High / XHigh`) and effort-switch tracking, the 8-category Context Window Treemap, per-turn drill-down, and custom per-model soft budgets.
- **AI Session Diagnostics**: displays live context utilization, cache hit rate, thinking share, and per-turn delta at the top of the side pane. Configure any OpenAI-compatible model in **Usage → Settings** (DeepSeek / OpenAI / SiliconFlow / local Ollama / custom gateway, with configurable thinking effort defaulting to Off for fast responses) to run on-demand or automatic semantic goal-drift and quota-saving analysis with per-session persistence.
- **Session Usage Comparison**: in **Usage → Context**, select a baseline session with similar scope to compare uncached input, recorded model calls, and total tokens.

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

`install.sh` symlinks `~/.gemini/config/plugins/stack-agy-usage` to `./plugin`. Enable `stack-agy-usage` in **Plugins** to start using it.

## Development & Verification

```bash
# Rebuild single-file UI and run all unit tests
npm --prefix web install
npm run build
npm test

# TypeScript check & local transcript smoke test
npx --prefix web tsc --noEmit
npm run smoke
```

<a name="license"></a>

## License

[MIT](LICENSE)
