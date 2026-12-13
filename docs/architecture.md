# 架构与数据流

[返回首页](../README.md) · [命令行实战](walkthrough.md) · [执行环境与并发](worker-validation.md)

Schlenk 将管理决策、代码执行和项目状态分开。主会话确定目标与验收标准，执行会话在任务工作树里修改代码，CLI 把工单与决策写进目标仓库的 `.team/`。换一个会话后，可以从项目文件和 Git 历史恢复进度。

## 一张工单的生命周期

以 [CSV 编码任务](walkthrough.md) 为例。下面画的是一次成功的独立工作树派工，实际执行工具取决于本机配置。

```mermaid
sequenceDiagram
    participant M as 主会话
    participant S as Schlenk CLI
    participant L as 项目记录 .team
    participant W as 执行会话
    participant G as Git 与检查命令
    M->>S: 确认计划，派发 csv
    S->>L: 读取模块依赖和可写路径
    S->>G: 准备分支与独立工作树
    S->>L: 保存工单和工作包
    S->>W: 交付任务上下文与工作目录
    W->>G: 实现功能，运行测试
    W->>S: 报告 ready 和交付证据
    S->>L: 更新工单与待办
    M->>S: 核对证据，记录验收结论
    alt 验收达到标准
        M->>S: 请求合入 csv
        S->>G: 检查工作树与分支，运行项目检查
        alt 检查通过且合并成功
            G-->>S: 返回本地合入提交
        else 检查失败或合并冲突
            S-->>M: 返回原因，保留分支处理
        end
    else 验收有缺口
        S->>L: 记录 gap，等待补交
    end
```

| 信号 | 能确定什么 | 接下来做什么 |
| --- | --- | --- |
| `ready` | 执行者报告已交付 | 对照工单、变更文件和测试证据验收 |
| `reached` | 管理员认为已经达到验收标准 | 请求合入，运行项目检查 |
| `merged: true` | Git 已在本地合并 | 核对目标分支，验证组合场景，按需推送 |

## 从命令到源码

### 1. 建立计划

[命令入口](../bin/schlenk.mjs) 保留调用者的工作目录，把参数交给 [team.mjs](../skill/scripts/team.mjs)。因此要在目标仓库里调用 `slk init`。同一份全局 CLI 可以管理多个仓库，每个仓库各自记录计划和工单。

[编排器](../src/orchestrator.mjs) 保存目标、验收项和模块依赖，拒绝循环依赖。派工前检查章程确认和可行性结论。没有满足依赖的模块会暂缓派发，并在 `blocked` 里列出原因。

### 2. 给执行者准备上下文

- `--paths` 声明本次任务可以修改的路径。对于订单页，页面和编码模块可以读同一份接口约定，同时各自维护不同的实现文件。
- `--read` 指定仓库内已经存在的普通文件。若存在 [Atlas 索引](../src/atlas.mjs)，[上下文生成器](../src/aoci-context.mjs) 可以带入相关文件的职责、接口与约束。
- [派工逻辑](../src/ticket-dispatch.mjs) 生成工作包。[工具选择](../src/host-router.mjs) 结合能力、额度和历史记录给候选工具排序。[启动器](../src/host-launch.mjs) 处理后台命令与工作目录。

`--host` 决定交给哪款工具，`--mode` 决定怎样启动。自动模式会视环境选择原生子助手、后台命令或手动交接。要确认某个任务是否真的开始，请同时核对派工结果、执行状态和回报。

### 3. 管理并行任务

[工作树管理](../src/flasks.mjs) 为任务提供独立的检出目录。[路径租约](../src/lease.mjs) 用于协调写入范围。[文件锁](../src/store-lock.mjs) 用于保护多个进程同时更新的状态。三者分别处理文件隔离、任务分工和并发写入。两个独立分支即使都能通过测试，合并时仍可能出现冲突。

| 需要控制的对象 | 对应选项 |
| --- | --- |
| 任务间的先后关系 | 规划模块时用 `--deps` 声明依赖 |
| 待审批、待验收任务的积压 | 派工时用 `--max-wip` 指定上限 |
| 单个工具并行执行的容量 | 在 `.team/hosts.json` 中配置对应工具的 `parallel` |
| 工作树的存放位置 | 用 `SCHLENK_FLASKS_DIR` 指定工作树根目录 |

### 4. 决定是否合入

[合入逻辑](../src/git-maint.mjs) 先查最近的验收结论，再检查未提交的改动、路径范围与分支差异。如果源分支已关联工作树，就在该工作树运行检查。检查命令依次参考显式的 `--gate`、`.team/config.json` 中的 `gateCommand` 和符合条件的历史记录。

没有可用检查命令时，默认流程会返回 `gate-unchecked`。命令通过代表这条命令成功执行，覆盖了哪些场景仍取决于测试本身。因此订单页还要验证筛选后下载的实际文件。

## 状态保存在什么地方

下列文件相对于目标仓库的 `.team/`，部分文件会在第一次执行相关操作时生成。

| 文件 | 用途 |
| --- | --- |
| `charter.json`、`modules.json` | 目标、验收项、模块依赖和工单关联 |
| `tickets.json`、`decisions.json` | 分派、回报与验收决策 |
| `dsh-open/`、`runs/` | 工作包及执行记录，可能包含敏感上下文 |
| `inbox.json` | 合并等待处理的回报，见[收件箱](../src/inbox.mjs) |
| `integrate-queue.json` | [检查队列](../src/gate.mjs)记录的命令与执行状态 |
| `atlas.jsonl`、`telemetry.jsonl` | 文件索引与运行事件 |

可选的[管理服务](../services/manager-daemon.mjs)负责通知和排队，验收决策仍由管理员作出。使用 [Spectretta](https://github.com/n0nazur4/Spectretta) 时，可通过 `TEAM_PM_CLI` 指定 `bin/team.mjs`，或通过 `TEAM_PM_SRC` 指向源码目录。需要兼容已有项目时，参见[双入口说明](dual-source.md)。

## 如何判断机制是否有效

```powershell
slk telemetry --json
slk hosts --scores
```

[事件统计](../src/telemetry.mjs)区分派工、改派、唤醒、合入和检查结果。评估时先确认记录覆盖了哪些任务。

- **质量**。用 `firstPassCheckRate` 看有记录的首次检查通过比例，同时看 `firstAttemptChecks` 的样本量。缺少有效样本时比例为 `null`。
- **恢复**。把改派记录与同一工单的最终交付结果对应起来。仅有 `reroutes` 次数，无法判断任务后来是否完成。
- **成本**。按相近任务比较从首次分派到验收的总耗时、返工次数和模型用量。缺失的 Token 记录应标记为未知，避免按零成本计算。
