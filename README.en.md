<!-- stack-readme:masthead -->
<div align="center">

<h1>stack-agy-usage</h1>

<p><strong>Native, non-invasive Antigravity usage &amp; context monitoring plugin providing dual official views for context breakdown, 5H/7D quotas, costs, and trends.</strong></p>

<p><a href="#quick-start"><strong>Quick start</strong></a></p>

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
    <img width="960" src="assets/stack-readme/en-hero.svg" alt="Diagram of stack-agy-usage turning local transcripts, SQLite metadata, and shared quotas into context and usage dashboards.">
  </picture>
</p>
<!-- stack-readme:hero:end -->

<a name="quick-start"></a>

## Quick start

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/stack-readme/en-quick-start-dark.svg">
    <img width="916" src="assets/stack-readme/en-quick-start.svg" alt="Build &amp; link plugin → Open Usage or Context → Inspect trends">
  </picture>
</p>

### Ask your agent to install it (recommended)

Send this to your agent:

```text
Please install this project in Antigravity: stack-agy-usage.
https://github.com/hzaeonai/stack-agy-usage
Check the installation instructions against my setup and preserve my existing settings. Verify it works and show me how to open or invoke it.
```

### Manual installation and usage

1. **Clone the repository and link the plugin** (requires Node.js 22+; pre-built `plugin/dist/app.html` is included, rebuild only after modifying frontend code):

```bash
git clone https://github.com/hzaeonai/stack-agy-usage.git
cd stack-agy-usage
chmod +x install.sh
./install.sh

# Optional: rebuild UI and run tests after modifying source
npm --prefix web install
npm run build
npm test
```

`install.sh` symlinks `~/.gemini/config/plugins/stack-agy-usage` to `./plugin` and verifies the Node launcher.

2. **Open in Antigravity**:
   - Confirm `stack-agy-usage` is enabled in **Plugins**.
   - **Global Dashboard**: click **Usage** (or **用量看板**) in the left sidebar to explore the overview, 53-week heatmap, model costs, 5H/7D quota pools, speed benchmarks, and 24H / 7D / 30D trends.
   - **Live Session Monitor**: open **Session Context** (or **会话上下文**) from the right auxiliary pane `+` menu to inspect the 8-category Context Window Treemap and per-turn drill-down; configure per-model soft budgets or switch `English / 简体中文 / 繁體中文` in Settings.
   - **Session usage diagnostics**: the sidebar flags cache-hit drops after model changes, sustained high input with long context, turns with many model calls, and large tool results. Open a flagged turn to inspect the details. Diagnostics use existing local records without calling a model; missing metrics and estimated tool usage are not treated as evidence.
   - **Compare session usage**: in **Usage → Context**, select a baseline session with similar scope to compare uncached input, recorded model calls, and total tokens. The delta is a difference between sessions, not an estimate of savings.

**What you get** · Inspect per-turn context composition and desktop + CLI token ledgers in real time without patching app.asar.

## Useful commands

**1. Local smoke check**

```sh
npm run smoke
```

**2. TypeScript check**

```sh
npx --prefix web tsc --noEmit
```

<a name="license"></a>

## License

[MIT](LICENSE)
