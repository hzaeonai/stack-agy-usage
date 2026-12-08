<!-- stack-readme:masthead -->
<div align="center">

<h1>stack-agy-usage</h1>

<p><strong>原生无侵入的 Antigravity 用量与上下文监控插件，在官方双入口看板中查看会话上下文构成、5H/7D 共享额度、模型费用与趋势。</strong></p>

<p><a href="#quick-start"><strong>快速开始</strong></a></p>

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
    <img width="960" src="assets/stack-readme/hero.svg" alt="stack-agy-usage 将本地会话日志、SQLite 元数据与共享额度整理为上下文与用量看板的示意图">
  </picture>
</p>
<!-- stack-readme:hero:end -->

<a name="quick-start"></a>

## 快速开始

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/stack-readme/zh-CN-quick-start-dark.svg">
    <img width="916" src="assets/stack-readme/zh-CN-quick-start.svg" alt="构建并挂载插件 → 打开看板或上下文 → 查看趋势与额度">
  </picture>
</p>

### 让 Agent 安装（推荐）

把下面这段话发给你的 Agent。

```text
请帮我安装这个项目到 Antigravity：stack-agy-usage。
https://github.com/hzaeonai/stack-agy-usage
先核对安装说明和我当前的环境，保留已有配置。安装后验证是否可用，告诉我在哪里打开或怎么调用。
```

### 手动安装与使用

1. **克隆仓库并挂载插件**（需本机已安装 Node.js 22+；仓库已内置预构建单文件前端 `plugin/dist/app.html`，修改源码后才需重新打包）：

```bash
git clone https://github.com/hzaeonai/stack-agy-usage.git
cd stack-agy-usage
chmod +x install.sh
./install.sh

# 如修改了前端源码，可重新构建与测试：
npm --prefix web install
npm run build
npm test
```

`install.sh` 会将 `~/.gemini/config/plugins/stack-agy-usage` 软链接到当前仓库的 `plugin/` 目录，并自动校验 Node 启动器版本。

2. **在 Antigravity 中打开插件**：
   - 在客户端右上角「Plugins」中确认 `stack-agy-usage` 已启用。
   - **全局用量看板**：点击左侧栏 **「用量看板」**（英文界面下为 **「Usage」**），查看总览与 53 周热力图、按模型费用与缓存收益、5H/7D 共享额度与输出速度、近 7 天 / 今日 24H / 近 30 天流线趋势。
   - **当前会话监控**：点击右侧辅助栏 `+` 号选择 **「会话上下文」**（**「Session Context」**），支持 3 秒轻量自动跟随活跃会话，完整展示模型与思考强度（`Low / Medium / High / XHigh`）及调档切换、8 类官方语义树图（Treemap）与每轮轨迹下钻；可在「设置」中按模型自定义软预算或切换 `English / 简体中文 / 繁體中文`。
   - **AI 会话诊断**：侧栏顶部实时显示上下文水位、缓存命中、思考占比与本轮增量。在 **用量看板 → 设置** 配置 OpenAI 兼容模型（支持 DeepSeek / OpenAI / 硅基流动 / Ollama / 自定义网关，支持调节诊断模型思考强度且默认关闭思考以极速响应）后，可手动一键或按轮触发语义防漂移与省额度分析，诊断结果按会话本地持久化保留。
   - **会话用量对比**：在 **用量看板 → 上下文** 选择一条范围相近的基准会话，对比未缓存输入、已记录模型调用和总 Token。差值是两条会话的用量差，不是节省量。

**你会得到** · 不用修改 app.asar 或客户端签名，即可实时监控每轮上下文细分与跨端 Token 消费账本。

## 常用命令

**1. 本机真实日志冒烟检查**

```sh
npm run smoke
```

**2. 前端 TypeScript 类型检查**

```sh
npx --prefix web tsc --noEmit
```

<a name="license"></a>

## 许可证

[MIT](LICENSE)
