<h1 align="center">Schlenk</h1>

<p align="center"><strong>多个 AI 编程助手同时改一个仓库，不互相覆盖、不因限流断档、不靠「我做完了」就合入。</strong></p>

<p align="center">
  <a href="https://github.com/n0nazur4/Schlenk/actions/workflows/test.yml"><img alt="Windows 测试" src="https://github.com/n0nazur4/Schlenk/actions/workflows/test.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/n0nazur4/Schlenk/releases"><img alt="GitHub 发行版" src="https://img.shields.io/github/v/release/n0nazur4/Schlenk?label=release&amp;color=0969da"></a>
  <a href="package.json"><img alt="需要 Node.js 20 或更高版本" src="https://img.shields.io/badge/Node.js-20%2B-397746"></a>
  <img alt="零运行时依赖" src="https://img.shields.io/badge/runtime%20deps-0-8250df">
</p>

<p align="center">
  <a href="#为什么需要它">为什么需要它</a> ·
  <a href="#它怎么工作">它怎么工作</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#核心机制">核心机制</a> ·
  <a href="#边界与已知限制">边界与限制</a> ·
  <a href="docs/README.md"><strong>技术手册</strong></a>
</p>

Schlenk 是一个本地命令行工具，也是 Codex、Cursor、Claude Code、Antigravity 等工具里的 `pm` 技能。你在主会话里定目标和验收标准，Schlenk 把任务拆成工单，派给各个编程助手，在独立的 Git 工作树里并行执行，最后由你验收、由检查命令把关后再合入。

整个控制面只是目标仓库里的 `.team/` 目录和一组 Node.js 脚本：没有常驻服务，没有数据库，没有第三方运行时依赖。

## 为什么需要它

同时开几个 AI 助手，很快会撞上下面这些问题。这是 Schlenk 要解决的事，每一行都对应仓库里的具体实现。

| 实际会发生的事 | 为什么难 | Schlenk 的做法 |
| --- | --- | --- |
| 两个助手改了同一个文件，后写的把先写的盖掉 | 助手之间互不知情，聊天记录也不共享 | 每张工单一个 Git 工作树和分支（[flasks](src/flasks.mjs)），工单登记可写路径（`--paths`），并行安排时用[路径租约](src/lease.mjs)协调写集 |
| 做到一半被限流，换个工具又从头开始 | 失败的工具还会被继续派单，换人的新助手不知道前面试过什么 | 按宿主[熔断](src/circuit-breaker.mjs)并指数退避，改派沿用原工单，已验证结果和失败尝试写入[交接账本](src/handoff-ledger.mjs) |
| 助手说「完成了」，其实测试被删了或跳过了 | 「测试通过」可以靠改测试得到 | 合入后对比差异：新增跳过标记、断言净减少、测试文件越出写集，都会被[标记](src/anti-tamper.mjs) |
| 没配检查命令，也「合入成功」 | 空检查和真检查在结果里长得一样 | 没有可用检查时返回 `gate-unchecked`，不当作通过；统计里「未验证」单独计数 |
| 新助手只拿到一句任务，不知道接口约束 | 通用上下文要么太少要么太多 | [Atlas](src/atlas.mjs) 按工单范围挑出相关文件的职责、接口和业务约束，过期的标成 `stale` |
| 四个助手同时回报，主会话被连续打断 | 每次回调都插队，审批被冲掉 | 有待审批项时，[收件箱](src/inbox.mjs)把回报按工单合并缓冲，最后一次性消费 |
| 多个进程同时改 `.team/*.json`，状态丢失或写坏 | 读-改-写不是原子的 | [文件锁](src/store-lock.mjs)：排他锁文件、死进程自动解锁、临时文件加原子重命名 |
| 助手进程崩了，工单永远停在「进行中」 | 没人替它回报 | [看门狗](src/windows-background.mjs)发现进程退出而工单未终结时，补写 `blocked` 或 `failed` 回报 |

## 它怎么工作

```mermaid
flowchart LR
  M["主会话<br/>目标 · 拆分 · 验收"] -->|"计划与工单"| S["Schlenk CLI<br/>slk"]
  S <-->|"状态读写（加锁）"| T[".team/<br/>工单 · 决策 · 账本 · Atlas"]
  S -->|"选宿主 · 建工作树 · 生成工作包"| W1["执行会话 A<br/>flask: team/w-csv"]
  S --> W2["执行会话 B<br/>flask: team/w-orders"]
  W1 -->|"ready + 证据"| S
  W2 -->|"ready + 证据"| S
  S -->|"待验收"| M
  M -->|"decide accept"| S
  S -->|"git land：先跑检查，再合入"| G["本地 main"]
```

一张工单的状态由三个信号推进，各有各的责任人：

| 信号 | 谁给出 | 含义 |
| --- | --- | --- |
| `ready` | 执行者 | 声称已交付，附测试和改动证据 |
| `reached` | 管理员 | 对照验收标准核对后认可 |
| `merged: true` | Git | 检查命令通过，已合入本地分支（推送是另一个动作） |

执行者的自述不会直接变成合入。中间必须有管理员的验收决策，和一次真实执行的检查命令。

## 快速开始

需要 **Node.js 20+、npm 和 Git**。以下以 PowerShell 和已登录的 Codex 为例。

```powershell
git clone https://github.com/n0nazur4/Schlenk.git
cd Schlenk
npm install --global .
node adapters/_install.mjs --host codex --skill pm
slk --help
```

保留这个源码目录，`pm` 技能会链接到这里。其他工具（Cursor、Claude Code、Antigravity、Zcode、DSH）和发行包安装见[安装指南](docs/installation.md)。

**先离线试一遍。** [命令行实战](docs/walkthrough.md)用一个 CSV 导出需求规划两个模块、预演派工并检查工作包，全程不调用任何模型。

**在自己的项目里用。** 切到目标 Git 仓库，新开会话，输入：

> `$pm` 梳理这个项目的模块和测试入口，找出两个可以独立推进的改进。列出每项改哪些文件、怎么验收，等我确认后再派工。

在支持斜杠命令的工具里用 `/pm`。真实派工会启动助手并消耗额度，先[配置执行环境和模型](docs/worker-validation.md)。进度用下面三条命令查看：

```powershell
slk status --brief   # 进度与阻塞
slk inbox peek       # 等待处理的回报
slk flasks list      # 各工单的工作树
```

## 核心机制

每一节只讲原理和边界。命令、源码行号和回归测试见[技术手册](docs/README.md)。

### 隔离：工作树 + 路径租约 + 文件锁

三者管三件不同的事。**工作树**隔离文件系统，每张工单有自己的检出目录，放在集中的 `.flasks/<项目>/` 下，且无论从哪个工作树发起，都回溯到主仓，不会套娃。工作树和分支名只含 ASCII，中文模块名会转成带哈希的短名。**路径租约**管任务分工：`parallel arrange` 和 `claim` 会用它协调写集，声明范围不等于实际排他，最终仍以合入前的写集校验为准。**文件锁**管 `.team/` 里的并发写。它们都不能替你解决合并冲突，两个各自通过测试的分支合到一起仍可能冲突，所以合入前还有检查这一步。

### 调度：按能力、额度和历史选工具

派工时综合每个工具的能力（能否运行命令、编辑文件）、模型档位（`--tier`）、额度余量与消耗速度、当前负载，以及同类任务过去的验收结果。`--model` 显式指定时优先。额度来自本机快照文件，只读，不联网。历史评分用平滑公式，样本少时向均值收缩。评分用的是自动验收结果，不是独立人工评价，样本小的时候别把它当成工具优劣的结论。

### 恢复：熔断、探针与交接账本

识别到 429 或额度耗尽后，该宿主进入冷却，时长按连续失败次数翻倍，上限 30 分钟。冷却结束进入半开状态，同一时刻只允许一张工单作为探针。裸 401/403 归为权限问题，不触发额度熔断。改派沿用原工单，交接账本记录已验证的结果、死路和最近动作，写进下一位执行者的工作说明。`resumed` 只说明构造了续接命令，不保证宿主确认接上了原会话。

### 验收：把「声称完成」和「确实有效」分开

合入前先查工单的验收结论，再查未提交改动、写集范围和分支差异，在工作树里运行检查命令。检查命令按显式 `--gate`、`.team/config.json` 的 `gateCommand`、符合条件的历史记录的顺序解析，都没有就返回 `gate-unchecked`。遥测区分通过、失败、异常和未验证。首次检查通过率在没有有效样本时是 `null`，不是 0%，也不会拿别的字段顶替。

### 上下文：Atlas

`.team/atlas.jsonl` 每个文件一行，包含 import、export 和内容指纹。结构扫描不调用模型，指纹对 CRLF 不敏感，Windows 检出不会误报过期。职责（`F`）和约束（`S`）等语义说明由执行者在回报时顺手补充，或由管理员手写。文件变了而说明没变，就标成 `stale`。工单带上最多 12 个范围内文件和 6 个关联文件，总量约 16 KiB。

## 支持的工具

| 工具 | 安装参数 | 技能目录 |
| --- | --- | --- |
| [Codex](adapters/codex/README.md) | `--host codex` | `~/.codex/skills/pm` |
| [Cursor](adapters/cursor/README.md) | `--host cursor` | `~/.cursor/skills/pm` |
| [Claude Code](adapters/claude-code/README.md) | `--host claude-code` | `~/.claude/skills/pm` |
| [Antigravity](adapters/antigravity/README.md) | `--host antigravity` | `~/.agents/skills/pm` |
| [Zcode](adapters/zcode/README.md) | `--host zcode` | `~/.zcode/skills/pm` |
| [DSH](adapters/dsh/README.md) | `--host dsh` | `~/.dsh/skills/pm` |
| [通用 CLI](adapters/generic/README.md) | `--host generic` | 无，只用命令行 |

在 Schlenk 源码目录运行 `npm run install:pm` 可一次为所有支持的工具创建技能链接。要在后台执行任务，还需要在本机安装并登录对应工具。

## 边界与已知限制

先说清楚不能做什么，比事后踩坑便宜。

- **主验证环境是 Windows。** 持续集成只跑 `windows-latest`，工作树和技能安装用到 junction，后台进程处理含 Windows 专用逻辑。macOS 和 Linux 的行为没有同等验证。
- **`main` 比最新发行版新。** `v0.5.1` 之后合入的读写范围、限流误判修复和合入检查改动还没发版。本文以 `main` 为准，要用这些能力请从源码安装。
- **隔离不是沙箱。** 工作树只隔离文件改动，助手仍拥有本机授予它的全部权限。测试用的假宿主只防止误启动真实工具，不是网络或凭据隔离。
- **目前没有证据说明它更快或更省。** 内部的小样本审计显示，首过率字段曾经算反、成本数据大面积缺失。收益需要先修好计量再评估，参见[验收与收益评估](docs/quality.md)。
- **`.team/` 可能含私有内容。** 工单、工作包、账本和日志里可能有本机路径与代码片段，公开仓库前先检查提交范围。

## 技术栈

核心 CLI 只用 Node.js 内置模块。

| 层次 | 实现与源码入口 |
| --- | --- |
| 命令行 | Node.js 20+、ES Modules · [入口](bin/schlenk.mjs) · [子命令](skill/scripts/team.mjs) |
| 编排与派工 | [编排](src/orchestrator.mjs) · [路由](src/host-router.mjs) · [派工](src/ticket-dispatch.mjs) · [熔断](src/circuit-breaker.mjs) |
| 状态存储 | 本地 JSON 与 JSONL · [项目记录](src/pm-files.mjs) · [文件锁](src/store-lock.mjs) · [收件箱](src/inbox.mjs) |
| 版本控制 | Git 分支与 worktree · [工作树](src/flasks.mjs) · [检查队列](src/gate.mjs) · [合入](src/git-maint.mjs) |
| 代码图谱 | [Atlas](src/atlas.mjs) · [上下文生成](src/aoci-context.mjs) |
| 测试 | `node:test`，隔离 HOME 与假宿主命令 · [隔离测试](scripts/test-isolated.mjs) · [工作流](.github/workflows/test.yml) |

## 开发与反馈

```powershell
npm ci
npm test
```

`npm test` 在临时目录里用假宿主命令运行，不会启动真实的编程工具。真实登录、模型调用和任务交付需要[另行验证](docs/worker-validation.md)。

- **报告问题** · 到 [Issues](https://github.com/n0nazur4/Schlenk/issues) 附上系统、Node.js 和 Git 版本、最小复现步骤。请隐去密钥和私有项目内容。
- **贡献改动** · 在 [Pull Requests](https://github.com/n0nazur4/Schlenk/pulls) 说明解决什么问题、如何验证、哪些场景尚未覆盖。
- **相关** · [架构与数据流](docs/architecture.md) · [跨工具交接](docs/engagement.md) · [更新记录](CHANGELOG.md) · [发行包](https://github.com/n0nazur4/Schlenk/releases) · 看板 [Spectretta](https://github.com/n0nazur4/Spectretta)
