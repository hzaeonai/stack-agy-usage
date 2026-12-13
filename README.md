<!-- stack-readme:masthead -->
<div align="center">

<h1>stack-agy-usage</h1>

<p><strong>原生无侵入的 Antigravity 用量与上下文监控插件，在官方双入口看板中查看会话上下文构成、AI 防漂移诊断、5H/7D 共享额度与消费趋势。</strong></p>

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

- **全局用量看板**：点击左侧栏 **「用量看板」**（英文界面为 **「Usage」**），查看桌面端 + CLI 跨端总览、53 周热力图、按模型费用与缓存节省收益、5H/7D 共享额度池、输出速度/TTFT 实测对比，以及今日 24H / 近 7 天 / 近 30 天流线趋势。
- **退出全局看板**：右上角「返回对话」向宿主请求关闭面板。若宿主未处理请求，使用 Antigravity 左上角的后退箭头。
- **右侧实时会话上下文**：点击右侧辅助栏 `+` 号选择 **「会话上下文」**（**「Session Context」**），支持 3 秒轻量自动跟随活跃会话，完整展示模型与思考强度（`Low / Medium / High / XHigh`）及调档切换、8 类官方语义树图（Treemap）与每轮轨迹下钻；支持按模型设置软预算预警。
- **AI 会话诊断**：侧栏顶部实时展示上下文水位、缓存命中、思考占比与本轮增量。在 **用量看板 → 设置** 配置 OpenAI 兼容模型（支持 DeepSeek / OpenAI / 硅基流动 / 本地 Ollama / 自定义网关，支持调节诊断模型思考强度且默认关闭思考以极速响应）后，可手动一键或按轮触发语义防漂移与省额度分析，结果按会话本地持久化保留。
- **会话用量对比**：在 **用量看板 → 上下文** 选择范围相近的基准会话，直接对比未缓存输入、模型调用次数与总 Token 差异。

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

`install.sh` 会将 `~/.gemini/config/plugins/stack-agy-usage` 软链接到当前仓库的 `plugin/` 目录，并在客户端右上角「Plugins」中启用即可使用。

## 开发与校验命令

```bash
# 重新构建前端单文件并运行全部单元测试
npm --prefix web install
npm run build
npm test

# 前端 TypeScript 类型检查 & 本机真实日志冒烟检查
npx --prefix web tsc --noEmit
npm run smoke
```

<a name="license"></a>

## 许可证

[MIT](LICENSE)
