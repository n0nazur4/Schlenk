<h1 align="center">Schlenk</h1>

<p align="center"><strong>让多个 AI 编程助手在同一个 Git 项目里分工，换工具也能接着做。</strong></p>

<p align="center">
  <a href="https://github.com/n0nazur4/Schlenk/actions/workflows/test.yml"><img alt="Windows 测试" src="https://github.com/n0nazur4/Schlenk/actions/workflows/test.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/n0nazur4/Schlenk/releases"><img alt="GitHub 发行版" src="https://img.shields.io/github/v/release/n0nazur4/Schlenk?label=release&amp;color=0969da"></a>
  <a href="package.json"><img alt="需要 Node.js 20 或更高版本" src="https://img.shields.io/badge/Node.js-20%2B-397746"></a>
</p>

<p align="center">
  <a href="#协作示例">协作示例</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#架构原理">架构原理</a> ·
  <a href="#技术栈">技术栈</a> ·
  <a href="docs/walkthrough.md">命令行实战</a> ·
  <a href="#开发与反馈">开发与反馈</a>
</p>

Schlenk 是协调 Codex、Cursor、Claude Code 等编程助手的本地 CLI 和 `pm` 技能。你在主会话里确定目标和验收标准，各个助手在独立的 Git 工作树中实现。进度保存在项目里，换个会话也能查到谁在做什么、哪些结果等你验收。

## 协作示例

订单页有 10 条记录，筛选后只剩 2 条。导出文件应当只有这 2 条，字段里的逗号、引号和换行也要保留。管理员先约定页面把筛选后的订单传给 `toCsv(rows)`，再拆成两张工单。

![订单导出的两张工单从同一基线出发，分别在独立工作树开发。管理员按工单验收，运行项目检查，逐项合入本地 main。](docs/assets/order-workflow.svg)

| 工单 | 允许修改的文件 | 验收证据 |
| --- | --- | --- |
| `csv` · 编码 | `src/csv.mjs`、`test/csv.test.mjs` | 导出的特殊字符能原样读回 |
| `orders` · 页面 | `src/orders.mjs`、`test/orders.test.mjs` | 导出结果跟随筛选条件，空列表禁用按钮 |

如果负责编码的工具遇到限流，管理员可以改派原工单，页面任务继续。两个模块都合入后，再下载一次文件，核对导出的订单编号。即使编码和页面测试都通过了，页面也可能把全部 10 条记录传给编码器。

[跟着示例走一遍，从预演到本地合入 →](docs/walkthrough.md)

## 快速开始

准备好 **Node.js 20+、npm 和 Git**。以下以 PowerShell 和 Codex 为例。只想试试任务拆分和派工预演，可以先跳过技能安装，直接看[无需模型的命令行练习](docs/walkthrough.md)。

### 1. 安装命令行和技能

```powershell
git clone https://github.com/n0nazur4/Schlenk.git
cd Schlenk
npm install --global .
node adapters/_install.mjs --host codex --skill pm
```

安装后可以运行 `slk` 或 `schlenk`。最后一行把技能链接到本地源码，请保留这个目录。

<details>
<summary><strong>其他编程工具</strong> · Cursor、Claude Code、Antigravity、Zcode、DSH</summary>

把安装命令中的 `codex` 替换为对应的 `--host` 值。运行 `npm run install:pm` 可一次为所有支持的工具创建技能链接。

| 工具 | `--host` | 技能目录 |
| --- | --- | --- |
| [Codex](adapters/codex/README.md) | `codex` | `~/.codex/skills/pm` |
| [Cursor](adapters/cursor/README.md) | `cursor` | `~/.cursor/skills/pm` |
| [Claude Code](adapters/claude-code/README.md) | `claude-code` | `~/.claude/skills/pm` |
| [Antigravity](adapters/antigravity/README.md) | `antigravity` | `~/.agents/skills/pm` |
| [Zcode](adapters/zcode/README.md) | `zcode` | `~/.zcode/skills/pm` |
| [DSH](adapters/dsh/README.md) | `dsh` | `~/.dsh/skills/pm` |

技能让主会话知道如何管理任务。要在后台执行任务，还需安装相应工具、完成登录并[配置执行环境](docs/worker-validation.md)。

</details>

<details>
<summary><strong>从 GitHub Releases 安装</strong> · 校验发行包</summary>

在 [Releases](https://github.com/n0nazur4/Schlenk/releases) 下载同一版本的压缩包和 `SHA256SUMS.txt`。以下以 `v0.5.1` 为例，在下载目录核对两处 SHA-256 值。

```powershell
Get-FileHash .\schlenk-0.5.1.tgz -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

确认一致后安装。

```powershell
npm install --global .\schlenk-0.5.1.tgz
node "$(npm root -g)/schlenk/adapters/_install.mjs" --host codex --skill pm
```

本文示例以 `main` 为准。`v0.5.1` 发布后，主分支更新了模块读写范围、限流处理和合入检查。要使用这些改动，请按上方的源码安装步骤操作。

</details>

### 2. 在目标仓库打开会话

进入你要开发的 Git 仓库，在 Codex 里调用 `$pm`。支持斜杠命令的工具可用 `/pm`。第一次使用时，可以先让它只做规划。

> `$pm` 看一下这个仓库的结构和测试入口。把订单导出拆成可以独立推进的任务，列出每项能改的文件、依赖和验收办法。等我确认后再派工。

### 3. 查看进度

在已初始化的目标仓库里运行以下命令。它们分别显示任务摘要、待处理的回报和关联工作树。

```powershell
slk status --brief
slk inbox peek
slk flasks list
```

## 架构原理

Schlenk 把协作过程分成三部分。**主会话做决策，执行会话改代码，项目目录保存协作记录。** 同一个项目可以更换编程工具，接手者通过工单找到交付物和上下文。

| 阶段 | 关键机制 | 如何检查 |
| --- | --- | --- |
| 规划 | 模块声明依赖、可写路径和阅读入口。存在 Atlas 索引时，工作包可补充相关文件的职责、接口和约束。 | `slk modules list` |
| 派工 | 自动选择工具时参考能力、额度和历史表现。依赖未完成的模块等待下一次派工。 | `slk hosts` |
| 执行 | 独立 Git 工作树分开保存改动。遇到限流时，路由可以暂时避开受影响的工具。 | `slk cooldowns list` |
| 验收 | 助手报告 `ready`，管理员核对证据并记录 `reached` 或 `gap`。达到标准后，合入命令再运行项目检查。 | `slk telemetry --json` |

> [!NOTE]
> `.team/` 可能包含任务描述、本机路径和运行日志，提交前请检查范围。工作树隔离的是文件改动，助手仍拥有本机授予的权限。合入本地分支和推送远端是两个独立操作。

[架构与数据流](docs/architecture.md) · [跨工具交接](docs/engagement.md) · [执行环境与并发](docs/worker-validation.md)

## 技术栈

| 层次 | 技术 | 源码入口 |
| --- | --- | --- |
| 命令行 | Node.js 20+、JavaScript ES Modules | [命令入口](bin/schlenk.mjs) · [参数与子命令](skill/scripts/team.mjs) |
| 任务编排 | 模块依赖图、工单、执行工具选择 | [编排](src/orchestrator.mjs) · [路由](src/host-router.mjs) · [派工](src/ticket-dispatch.mjs) |
| 状态存储 | 本地 JSON、JSONL、跨进程文件锁 | [项目记录](src/pm-files.mjs) · [文件锁](src/store-lock.mjs) · [事件统计](src/telemetry.mjs) |
| 版本控制 | Git 分支、worktree、合入前检查 | [工作树](src/flasks.mjs) · [检查队列](src/gate.mjs) · [合入](src/git-maint.mjs) |
| 测试与持续集成 | `node:test`、GitHub Actions、Windows | [隔离测试](scripts/test-isolated.mjs) · [工作流](.github/workflows/test.yml) |

核心 CLI 没有第三方 npm 运行时依赖，无需单独部署数据库。使用 [Spectretta](https://github.com/n0nazur4/Spectretta) 的用户可通过兼容入口 [bin/team.mjs](bin/team.mjs) 和 `status --json` 查看进度。

## 开发与反馈

在 Schlenk 源码目录运行隔离测试。测试会模拟外部编程工具，真实登录、模型调用和任务交付需要[另行验证](docs/worker-validation.md)。

```powershell
npm ci
npm test
```

- **报告问题** · 在 [Issues](https://github.com/n0nazur4/Schlenk/issues) 附上系统、Node.js 和 Git 版本、最小复现步骤及预期结果。请隐去密钥和私有项目内容。
- **贡献改动** · 在 [Pull Requests](https://github.com/n0nazur4/Schlenk/pulls) 说明解决了什么问题、如何验证，以及哪些场景尚未覆盖。
- **项目维护** · [n0nazur4](https://github.com/n0nazur4) · [更新记录](CHANGELOG.md) · [发行包](https://github.com/n0nazur4/Schlenk/releases)
