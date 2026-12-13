<h1 align="center">Schlenk</h1>

<p align="center"><strong>跨编程工具的多 Agent 协作与任务管理</strong></p>

<p align="center">
  <a href="https://github.com/n0nazur4/Schlenk/actions/workflows/test.yml"><img alt="Windows 测试" src="https://github.com/n0nazur4/Schlenk/actions/workflows/test.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/n0nazur4/Schlenk/releases"><img alt="GitHub 发行版" src="https://img.shields.io/github/v/release/n0nazur4/Schlenk?label=release&amp;color=0969da"></a>
  <a href="package.json"><img alt="需要 Node.js 20 或更高版本" src="https://img.shields.io/badge/Node.js-20%2B-397746"></a>
</p>

<p align="center">
  <a href="docs/README.md"><strong>技术手册</strong></a> ·
  <a href="#项目概览">项目概览</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#架构原理">架构原理</a> ·
  <a href="#技术栈">技术栈</a> ·
  <a href="#开发与反馈">开发与反馈</a>
</p>

## 项目概览

**Schlenk 让 Codex、Cursor、Claude Code 等编程助手在一个 Git 仓库里协作。** 你只需在主会话里说明目标和验收标准。Schlenk 用工单记录分工，用独立工作树隔离改动，并在合入前运行项目检查。

![主会话向 Schlenk 提交计划，Schlenk 把工单派给执行会话。执行者回报结果，主会话验收。任务记录保存在 .team，代码改动保存在 Git 工作树。](docs/assets/schlenk-architecture.svg)

### 一张工单背后的五个决定

假设订单页筛选后只剩 2 条，导出的 CSV 却包含全部 10 条。你可以把页面和编码器交给不同助手。要让两份改动合在一起解决问题，从派工到验收都得有人核对。

| 要解决的问题 | Schlenk 怎么处理 |
| --- | --- |
| [哪些代码需要一起看？](docs/context.md) | Atlas 追踪依赖、接口与业务约束，用 Git 文件指纹标记过期说明，按工单范围生成工作包。 |
| [哪个工具适合接单？](docs/routing.md) | 结合执行能力、模型档位、额度、负载与同类任务的验收历史，给管理会话保留余量。 |
| [哪些改动能同时做？](docs/parallel.md) | 模块依赖决定先后，工作树和路径租约隔离写入。可以分片协作，也可以比较多个候选实现。 |
| [写到一半被限流怎么办？](docs/recovery.md) | 暂停向故障工具派工，记录已验证结果、失败尝试和下一步，让接手者沿用原工单。 |
| [怎么知道改动有效？](docs/quality.md) | 分开记录交付、验收和合入检查，追踪首次通过、重试与异常，再核对实际下载内容。 |

**[阅读完整技术手册 →](docs/README.md)**　从同一个案例看设计取舍、命令、源码与回归测试。

## 快速开始

### 1. 安装 Schlenk

需要 **Node.js 20+、npm 和 Git**。以下以 PowerShell 和已登录的 Codex 为例。

```powershell
git clone https://github.com/n0nazur4/Schlenk.git
cd Schlenk
npm install --global .
node adapters/_install.mjs --host codex --skill pm
slk --help
```

看到命令列表后，保留这个源码目录，`pm` 技能会链接到这里。使用 Cursor、Claude Code、Antigravity、Zcode、DSH 或发行包时，请看[安装指南](docs/installation.md)。

### 2. 在自己的项目里调用 `pm`

切换到**你要开发的 Git 仓库**，新开一个 Codex 会话，输入下面的请求。支持斜杠命令的工具可用 `/pm`。

> `$pm` 梳理这个项目的模块和测试入口，找出两个可以独立推进的改进。列出每项会改哪些文件、如何验收，等我确认后再派工。

你应该先收到分工计划。若准备实际派工，请先[配置执行工具与模型](docs/worker-validation.md)。真实派工可能消耗模型额度。

### 3. 查看任务进度

在已初始化的项目目录运行以下命令。

```powershell
slk modules list     # 模块和依赖
slk status --brief   # 进度与阻塞
slk inbox peek       # 等待处理的回报
```

**想先离线试用？** [命令行实战](docs/walkthrough.md) 用一个 CSV 导出需求演示如何拆分两张工单、预演派工并检查工作包。预演无需模型。

## 架构原理

### 谁决定任务怎么做

主会话负责拆分目标和验收。Schlenk 根据依赖关系、可写路径和工具能力安排执行顺序。执行会话拿到工单后，在自己的工作树里修改代码、运行测试、提交证据。

### 换工具后如何继续

目标仓库的 `.team/` 保存工单、决策和执行记录，Git 保存分支与提交。接手时可以用 `slk flasks list` 定位工作树，用 `slk siphon` 生成主会话交接材料。

### 什么算完成

| 信号 | 谁负责 | 含义 |
| --- | --- | --- |
| `ready` | 执行者 | 已交付，等待核对 |
| `reached` | 管理员 | 验收达标，可以请求合入 |
| `merged: true` | Git | 已合入本地分支，远端推送另行执行 |

> [!NOTE]
> 工作树隔离文件改动，助手仍拥有本机授予的权限。`.team/` 可能包含私有任务、路径与日志，公开仓库前请检查提交范围。

[查看架构时序图和状态文件](docs/architecture.md) · [跨工具交接流程](docs/engagement.md)

## 技术栈

核心 CLI 使用 Node.js 内置模块，无第三方 npm 运行时依赖，无需单独部署数据库。

| 层次 | 实现与源码入口 |
| --- | --- |
| 命令行 | Node.js 20+、JavaScript ES Modules<br>[命令入口](bin/schlenk.mjs) · [参数与子命令](skill/scripts/team.mjs) |
| 任务编排 | 模块依赖图、工单、执行工具选择<br>[编排](src/orchestrator.mjs) · [路由](src/host-router.mjs) · [派工](src/ticket-dispatch.mjs) |
| 状态存储 | 本地 JSON、JSONL、跨进程文件锁<br>[项目记录](src/pm-files.mjs) · [文件锁](src/store-lock.mjs) · [事件统计](src/telemetry.mjs) |
| 版本控制 | Git 分支、worktree、合入前检查<br>[工作树](src/flasks.mjs) · [检查队列](src/gate.mjs) · [合入](src/git-maint.mjs) |
| 测试 | `node:test`、GitHub Actions、Windows<br>[隔离测试](scripts/test-isolated.mjs) · [工作流](.github/workflows/test.yml) |

## 开发与反馈

在 Schlenk 源码目录运行隔离测试。测试会模拟外部编程工具，真实登录、模型调用和任务交付需要[另行验证](docs/worker-validation.md)。

```powershell
npm ci
npm test
```

- **报告问题** · 在 [Issues](https://github.com/n0nazur4/Schlenk/issues) 附上系统、Node.js 和 Git 版本、最小复现步骤及预期结果。请隐去密钥和私有项目内容。
- **贡献改动** · 在 [Pull Requests](https://github.com/n0nazur4/Schlenk/pulls) 说明解决了什么问题、如何验证，以及哪些场景尚未覆盖。
- **项目维护** · [n0nazur4](https://github.com/n0nazur4) · [更新记录](CHANGELOG.md) · [发行包](https://github.com/n0nazur4/Schlenk/releases)
