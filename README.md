<h1 align="center">Schlenk</h1>

<p align="center"><strong>面向多 AI 编程助手的本地控制面：隔离执行、限流接力、门禁合入。</strong></p>

<p align="center">
  <a href="https://github.com/n0nazur4/Schlenk/actions/workflows/test.yml"><img alt="Windows 测试" src="https://github.com/n0nazur4/Schlenk/actions/workflows/test.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/n0nazur4/Schlenk/releases"><img alt="GitHub 发行版" src="https://img.shields.io/github/v/release/n0nazur4/Schlenk?label=release&amp;color=0969da"></a>
  <a href="package.json"><img alt="需要 Node.js 20 或更高版本" src="https://img.shields.io/badge/Node.js-20%2B-397746"></a>
  <img alt="零运行时依赖" src="https://img.shields.io/badge/runtime%20deps-0-8250df">
</p>

<p align="center">
  <a href="#为什么需要-schlenk">为什么需要 Schlenk</a> ·
  <a href="#工作流">工作流</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#核心机制">核心机制</a> ·
  <a href="#支持的工具">支持的工具</a> ·
  <a href="#边界与限制">边界与限制</a> ·
  <a href="docs/README.md"><strong>技术手册</strong></a>
</p>

借鉴化学「双排管（Schlenk line）」思路，Schlenk 用本地命令行（`slk`）和跨工具 `pm` 技能，让 Codex、Cursor、Claude Code、Antigravity 等助手在同一个 Git 仓库里分工协作——主会话负责定目标、拆模块与验收，执行会话在独立的 Git 反应瓶工作树（`.flasks`）里并行实现，最后经真实检查命令门禁后蒸馏合入（`distill`）。

整个控制面只依赖目标仓库内的 `.team/` 目录与 Git 状态：无需数据库、无需必装常驻后台服务（守护进程可选）、零第三方运行时依赖，也不绑定任何厂商的云端会话。

## 为什么需要 Schlenk

同时开多个 AI 助手写同一个项目，很快会遇到下面八类工程问题。每一项在 Schlenk 里都有对应的本地机制，而不是靠提示词约束：

| 常见故障 | 根因 | Schlenk 的处理 |
| --- | --- | --- |
| 并行改同一文件互相覆盖 | 助手间状态隔离、共享同一工作目录 | 每张工单独立 Git 工作树与分支（[flasks](src/flasks.mjs)），显式声明可写范围（`--paths`），并行编排通过[路径租约](src/lease.mjs)协调写集 |
| 做到一半限流，换工具被迫重来 | 故障工具继续吃单，接手者缺乏上下文 | 按宿主触发指数退避[熔断](src/circuit-breaker.mjs)；改派沿用原工单，已验证事实与死路写入[交接账本](src/handoff-ledger.mjs) |
| 口头汇报「已完成」，实际删测试过检 | 仅看测试退出码无法发现测试被弱化 | 合入后自动扫描测试 diff：新增 `.skip()`、断言净减少或越界改测试都会触发[反篡改告警](src/anti-tamper.mjs) |
| 未配检查命令却显示「合入成功」 | 空检查与真实检查在结果上混为一谈 | 缺少可执行检查命令时返回 `gate-unchecked` 并阻断；遥测中「未验证」单独归类，不冒充通过 |
| 新派助手冷启动盲扫全仓或接错接口 | 通用上下文过宽费 Token、过窄漏约束 | [Atlas](src/atlas.mjs) 按工单范围裁剪相关文件的职责、接口与业务不变量注入工作包，内容漂移标为 `stale` |
| 多助手并发回报，审批流被刷屏打断 | 异步回调直接抢占主会话上下文 | 存在待确认审批时激活[收件箱屏障](src/inbox.mjs)，同工单多次回报原位合并缓存，审批后再批量 `drain` |
| 多进程并发写 `.team/*.json` 导致状态丢失 | 普通读-改-写存在丢更新与半写崩溃 | [跨进程文件锁](src/store-lock.mjs)：`wx` 排他锁、死 PID 自动破锁、临时文件加原子重命名 |
| 后台进程异常退出，工单永久卡死 | 崩溃或漏报后无人终结工单状态 | [进程看门狗](src/windows-background.mjs)监听进程退出与流式心跳，对未终结工单自动补写 `blocked` / `failed` |

## 工作流

```mermaid
flowchart LR
  M["主会话<br/>拆解 · 验收"] -->|"计划与工单"| S["Schlenk CLI<br/>slk"]
  S <-->|"原子锁读写"| T[".team/<br/>工单 · 决策 · 账本 · Atlas"]
  S -->|"路由 · 建反应瓶"| W1["执行会话 A<br/>team/w-core"]
  S --> W2["执行会话 B<br/>team/w-api"]
  W1 -->|"ready + 证据"| S
  W2 -->|"ready + 证据"| S
  S -->|"收件箱汇总"| M
  M -->|"decide accept"| S
  S -->|"distill：检查后合入"| G["本地 main"]
```

一张工单的状态由三个信号依次推进，责任人各不相同：

| 信号 | 谁给出 | 含义 |
| --- | --- | --- |
| `ready` | 执行者 | 声称已交付，附改动清单与测试证据 |
| `reached` | 管理员 | 对照验收标准核对证据后认可 |
| `merged: true` | Git | 检查命令真实通过，已合入本地目标分支（推送远端为单独动作） |

执行者汇报完成不会直接合入——中间必须依次经过管理员验收和真实检查命令。

## 快速开始

### 1. 安装

需要 **Node.js 20+、npm 和 Git**。以下以 PowerShell 和已登录的 Codex 为例：

```powershell
git clone https://github.com/n0nazur4/Schlenk.git
cd Schlenk
npm install --global .
node adapters/_install.mjs --host codex --skill pm
slk --help
```

请保留该源码目录，`pm` 技能以目录链接指向此处。其他工具（Cursor、Claude Code、Antigravity、Zcode、DSH）及发行包安装方式见[安装指南](docs/installation.md)。

### 2. 在项目中启动（或先离线演练）

- **先离线演练**：[命令行实战](docs/walkthrough.md)演示如何拆解需求、规划模块写集、用 `--dry-run` 预演派工并检查生成的工作包，全程不调用任何模型。
- **直接接入仓库**：切换到目标 Git 仓库后新开会话，在 Codex 中输入 `$pm`（支持斜杠命令的工具用 `/pm`）：

> `$pm` 梳理这个项目的模块和测试入口，找出两个可以独立推进的改进。列出每项涉及的文件范围和验收标准，等我确认后再派工。

真实派工会启动本地助手并消耗模型额度，派工前请先[配置执行环境与模型](docs/worker-validation.md)。

### 3. 日常推进与交接

```powershell
slk status --brief                                     # 查看全局进度与阻塞项
slk inbox peek                                         # 查看并合并待处理的执行回报
slk flasks list                                        # 查看各工单独立工作树与分支
slk distill --module <id> --into main --gate "npm test" # 运行检查门禁并合入本地 main
slk siphon                                             # 生成跨工具交接材料，切换主会话继续
```

## 核心机制

每节只讲核心原理与边界约束；完整命令参数、源码行号与回归测试见[技术手册](docs/README.md)。

### 隔离：工作树、路径租约与文件锁

三套机制各司其职，避免并行协作互相踩踏：

- **集中式反应瓶（Worktree）**：每张工单拥有独立检出目录与分支，统一收拢在 `.flasks/<项目>/` 下；无论从主仓还是子工作树内派工，都通过 `--git-common-dir` 回溯主仓根路径，防止嵌套套娃。中文或含标点的模块名自动转为纯 ASCII 短标识加哈希。
- **路径租约（Lease）**：`parallel arrange` 和 `claim` 会用它协调写集分工；需注意声明范围不等同于运行时强隔离，最终仍以合入前的写集 diff 校验为准。
- **跨进程文件锁**：并发读写 `.team/*.json` 时采用 `wx` 排他锁、死 PID 探测破锁与临时文件原子重命名。上述隔离均不替代码解决逻辑冲突——两个各自测试通过的分支合并时仍可能冲突，因此合入前必须经过检查门禁。

### 调度：能力、额度与历史绩效

路由并非简单轮询，而是结合工具边界、当前余量与过往表现排序：

- **硬约束与显式指定**：先过滤能否运行命令、编辑文件等宿主能力，再看模型档位（`--tier`）；通过 `--model` 显式指定的模型优先级最高。
- **本地只读额度评估**：额度与消耗速率读取自本机快照文件，只读不联网、不触碰 API 密钥。
- **平滑历史评分**：同类任务过往绩效采用向均值收缩的平滑公式。该评分反映自动验收结果而非独立人工代码审查，样本较小时不应直接作为工具优劣的定论。

### 恢复：熔断、单探针与交接账本

遇到限流或中断时，优先保住已有进度并避免连续撞墙：

- **错误区分与指数退避**：仅对 429 或额度耗尽触发宿主冷却，时长按连续失败次数指数退避（上限 30 分钟）；裸 401/403 归类为权限故障，不触发额度熔断。
- **半开单探针**：冷却期满进入半开状态时，同一时刻只允许一张工单作为探针试探恢复，避免并发恢复再次雪崩。
- **原单接力**：改派沿用原工单编号，[交接账本](src/handoff-ledger.mjs)记录已验证事实、已知死路与最近动作并注入下一份工作说明。注意 `resumed` 仅表示成功构造了续接命令，不代表宿主已确认无缝接回原会话。

### 验收：门禁、反篡改与可信遥测

把执行者「声称完成」与仓库「确实可合入」严格拆成两段：

- **合入前门禁链**：先校验工单是否已获 `reached` 验收，再核对未提交改动、写集越界与分支差异，最后在对应工作树内执行检查命令。命令按 `--gate` > `.team/config.json` 中的 `gateCommand` > 符合条件的历史记录顺序解析；均无配置时返回 `gate-unchecked` 并拒绝假通过。
- **反篡改与真实计量**：合入后比对测试文件 diff，拦截或告警删断言、加 `.skip()` 等行为；[遥测统计](src/telemetry.mjs)严格区分通过、失败、异常与未验证，有效样本为 0 时 `firstPassCheckRate` 返回 `null` 而非 `0%`。

### 上下文：Atlas 轻量代码图谱

在不引入重型向量库或额外 LLM 开销的前提下，为工作包提供结构化锚点：

- **零成本结构扫描**：`.team/atlas.jsonl` 每文件一行，记录 import、export 与 CRLF 不敏感的内容指纹（Windows 检出不误报过期）。
- **惰性语义回填与漂移标记**：文件职责（`F`）与业务约束（`S`）由执行者回报时顺手补充或由管理员写入；源码变动而语义未同步时自动标为 `stale`。
- **受控上下文注入**：按工单读写范围裁剪注入最多 12 个范围内文件与 6 个关联文件（约 16 KiB 上限），减少冷启动盲扫。

## 支持的工具

| 工具 | 安装参数 | 技能目录 |
| --- | --- | --- |
| [Codex](adapters/codex/README.md) | `--host codex` | `~/.codex/skills/pm` |
| [Cursor](adapters/cursor/README.md) | `--host cursor` | `~/.cursor/skills/pm` |
| [Claude Code](adapters/claude-code/README.md) | `--host claude-code` | `~/.claude/skills/pm` |
| [Antigravity](adapters/antigravity/README.md) | `--host antigravity` | `~/.agents/skills/pm` |
| [Zcode](adapters/zcode/README.md) | `--host zcode` | `~/.zcode/skills/pm` |
| [DSH](adapters/dsh/README.md) | `--host dsh` | `~/.dsh/skills/pm` |
| [通用 CLI](adapters/generic/README.md) | `--host generic` | 无（纯命令行模式） |

在 Schlenk 源码目录运行 `npm run install:pm` 可一次为所有支持的工具创建技能链接；后台自动派工另需在本机安装并登录对应工具。

## 边界与限制

- **主验证环境为 Windows**：CI 仅覆盖 `windows-latest`，技能链接与后台执行包含 Windows 专有实现（如 junction 与进程包装），macOS / Linux 尚未完成同等回归验证。
- **`main` 领先于最新发行版**：`v0.5.1` 之后合入的读写范围校验、限流熔断修复与合入前检查细分尚未打新标签；本文以 `main` 为准，体验最新能力请从源码安装。
- **工作树隔离不等同于安全沙箱**：工作树仅隔离文件系统改动，执行者仍继承本机对应工具的全部权限；测试替身仅防止误启真实 CLI，不提供网络或凭据隔离。
- **多 Agent 净收益需结合任务场景评估**：并行协作的真实耗时与 Token 成本受任务粒度、限流改派和返工影响较大，目前尚未完成大规模对照实验；建议优先用于边界清晰、可独立验收的模块，计量口径与评估方法见[验收与收益评估](docs/quality.md)。
- **`.team/` 包含工作上下文与本机路径**：工单、工作包、交接账本与运行日志可能涉及私有代码片段或本地目录，公开仓库前请检查 `.gitignore` 与提交范围。

## 技术栈

核心 CLI 仅使用 Node.js 内置模块。

| 层次 | 实现与源码入口 |
| --- | --- |
| 命令行 | Node.js 20+、ES Modules · [入口](bin/schlenk.mjs) · [子命令](skill/scripts/team.mjs) |
| 编排与派工 | [编排](src/orchestrator.mjs) · [路由](src/host-router.mjs) · [派工](src/ticket-dispatch.mjs) · [熔断](src/circuit-breaker.mjs) |
| 状态存储 | 本地 JSON 与 JSONL · [项目记录](src/pm-files.mjs) · [文件锁](src/store-lock.mjs) · [收件箱](src/inbox.mjs) |
| 版本控制 | Git 分支与 worktree · [工作树](src/flasks.mjs) · [检查队列](src/gate.mjs) · [合入](src/git-maint.mjs) |
| 代码图谱 | [Atlas](src/atlas.mjs) · [上下文生成](src/aoci-context.mjs) |
| 测试 | `node:test`，隔离 HOME 与假宿主命令 · [隔离测试](scripts/test-isolated.mjs) · [工作流](.github/workflows/test.yml) |

## 开发与反馈

零第三方运行时依赖，克隆后可直接运行隔离回归测试：

```powershell
npm test
```

`npm test` 使用临时 `HOME`、离线环境与 8 种宿主替身，不会误启真实收费 CLI。真实登录、模型调用与任务交付需[另行验证](docs/worker-validation.md)。

- **报告问题**：到 [Issues](https://github.com/n0nazur4/Schlenk/issues) 附上系统、Node.js 与 Git 版本及最小复现步骤，注意隐去密钥和私有代码。
- **贡献改动**：在 [Pull Requests](https://github.com/n0nazur4/Schlenk/pulls) 说明解决的问题、验证方法及未覆盖场景。
- **相关文档**：[架构与数据流](docs/architecture.md) · [跨工具交接](docs/engagement.md) · [更新记录](CHANGELOG.md) · [发行包](https://github.com/n0nazur4/Schlenk/releases) · 配套看板 [Spectretta](https://github.com/n0nazur4/Spectretta)
