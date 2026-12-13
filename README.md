# Schlenk

**让多个 AI 编程助手在同一个 Git 项目里分工，换工具时也能接着做。**

Schlenk 是一个本地命令行工具，也可以在 Codex、Cursor、Claude Code 等工具中作为 `pm` 技能使用。你在一个主会话里确定目标和验收标准，各个助手在独立的 Git 工作树中完成任务。换一个会话打开项目，仍能查到谁在改哪些文件、哪里卡住了、哪些改动还在等验收。

[快速开始](#快速开始) · [命令行示例](#命令行示例) · [协作机制](#协作机制) · [发行包](https://github.com/n0nazur4/Schlenk/releases)

## 一次协作是什么样的

以给订单页加一个「导出 CSV」按钮为例，你可以在项目里用一句话交代需求和验收标准。

> `$pm` 给订单页加 CSV 导出，只导出当前筛选结果。空列表时禁用按钮，含逗号和换行的字段要能正确读回。先给我看分工和验收办法，确认后再派工。

主会话担任管理员，先约定页面把筛选后的订单传给 `toCsv(rows)`。接口确定后，两个助手就可以同时工作。

| 执行者 | 可以改哪些文件 | 验收时看什么 |
| --- | --- | --- |
| 助手 A · CSV 编码 | `src/csv.mjs`、`test/csv.test.mjs` | 含逗号、引号和换行的字段导出后能原样读回 |
| 助手 B · 订单页 | `src/orders.mjs`、`test/orders.test.mjs` | 筛选后只导出命中的订单，空列表不能点击导出 |

如果助手 A 遇到限流，管理员可以把原工单和已有进度交给另一款工具，助手 B 继续做页面。两边交付后，管理员还要核对完整流程。比如列表里有十条订单，筛选后只剩两条，下载的文件里也应该只有这两条数据。

这类有明确分工、需要跨会话交接的任务最适合 Schlenk。只改一行文案时，直接在当前会话修改通常更快。

## 快速开始

需要 **Node.js 20+、npm 和 Git**。以下命令以 PowerShell 为例。要让助手实际执行任务，还需要在本机安装并登录相应的编程工具。

### 从主分支安装

```powershell
git clone https://github.com/n0nazur4/Schlenk.git
cd Schlenk
npm install --global .
node adapters/_install.mjs --host codex --skill pm
```

第三步安装全局命令 `slk` 和 `schlenk`，也保留了 `team` 兼容入口。最后一步把 `pm` 技能链接到 Codex。只用命令行可以跳过最后一步。请保留源码目录，技能链接会指向这里。

使用其他工具时，将 `codex` 换成 `cursor`、`claude-code`、`antigravity`、`zcode` 或 `dsh`。要为所有支持的工具创建技能链接，可在源码目录运行 `npm run install:pm`。

### 在你的项目里开始

切换到**要开发的 Git 仓库**，在编程工具里新开会话，选择 `pm` 技能并描述目标。可以直接用上面的订单示例，也可以先让管理员只做规划。

> `$pm` 先梳理这个仓库的结构和测试入口，列出可以独立推进的任务、涉及的文件和验收办法。等我确认后再派工。

在 Codex 中可用 `$pm` 调用。在支持斜杠命令的工具中可用 `/pm`。各工具的技能目录和项目配置见[适配说明](adapters/README.md)。

<details>
<summary>使用 GitHub 发行包安装</summary>

从 [GitHub Releases](https://github.com/n0nazur4/Schlenk/releases) 下载同一版本的压缩包和 `SHA256SUMS.txt`。以 `v0.5.1` 为例，在下载目录运行以下命令，核对哈希一致后再安装。

```powershell
Get-FileHash .\schlenk-0.5.1.tgz -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

```powershell
npm install --global .\schlenk-0.5.1.tgz
node "$(npm root -g)/schlenk/adapters/_install.mjs" --host codex --skill pm
```

本文描述的是 `main` 分支。下文的模块读写范围、限流处理和合入检查在 `v0.5.1` 发布后有过更新。要按示例体验这些改动，请使用主分支源码。

</details>

## 命令行示例

下面在一个已有提交和 `package.json` 的示例项目里，预演订单导出任务。请使用尚未初始化 Schlenk 的练习仓库。前几步会在当前仓库的 `.team/` 写入目标和计划，最后的 `--dry-run` 只预演派工，不启动助手。

```powershell
slk init
slk intake --goal "导出筛选后的订单" --accept "CSV 字段能原样读回，空列表禁用导出"
slk decide feasibility --verdict do --reason "可复用现有筛选逻辑，两个模块通过 toCsv(rows) 对接"
slk scan

slk modules plan --id csv --title "CSV 编码" --deliverable "src/csv.mjs" --paths "src/csv.mjs,test/csv.test.mjs" --read "package.json"
slk modules plan --id orders --title "订单页导出" --deliverable "src/orders.mjs" --paths "src/orders.mjs,test/orders.test.mjs" --read "package.json"
slk modules list
```

核对分工和验收标准后再确认。这里用通用的手动模式查看派工结果，无需配置模型。

```powershell
slk confirm
slk modules dispatch --host generic --mode manual --dry-run
```

预演成功后，`dispatched` 里应有 `csv` 和 `orders` 两个模块。预演中的工单号可能重复，请按 `moduleId` 核对分工。正式派工后再用实际的 `ticketId` 跟踪进度。

- `--paths` 指定允许改动的文件或路径模式。
- `--read` 指向仓库里已有的文件，为助手提供阅读起点。
- `--deps csv` 表示依赖编码模块。如果页面必须等编码模块完成才能开工，规划页面模块时加上这个参数。未满足的依赖会出现在派工结果的 `blocked` 中。

### 实际派工与验收

先用 `slk hosts` 查看可选工具，按[执行环境和并发配置](docs/worker-validation.md)准备模型和启动命令。以下派工命令可能启动真实助手并消耗额度。

```powershell
slk modules dispatch --host auto --mode auto
slk status --brief
slk inbox peek
```

助手报告 `ready` 后，管理员检查改动和测试证据。假设正式派工时 `csv` 对应的工单是 `T-001`，核实测试结果后就可以按工单记录验收结论。请把示例编号和验收依据换成实际值。

```powershell
slk decide accept --ticket T-001 --met "已核对逗号、引号和换行的往返测试"
```

验收结论为 `reached` 后，再按模块合入。下面的命令在合入本地 `main` 前运行 `npm test`，检查失败会阻止合入。请按项目实际情况替换检查命令。推送到远端是单独的操作。

```powershell
slk git land --module csv --into main --gate "npm test"
```

对 `orders` 重复验收和合入步骤，最后按最初的筛选场景验证整个导出流程。

## 协作机制

| 遇到的情况 | Schlenk 如何处理 |
| --- | --- |
| 多个助手同时改代码 | 用 Git 工作树隔离文件，按任务登记可写路径。用 `slk flasks list` 查看工作树，`slk flasks prune --dry-run` 预览可回收项。 |
| 新助手需要了解项目 | 工单带上目标、读写范围和交付物。项目有 Atlas 索引时，还可附上相关文件的职责、接口和约束。 |
| 某个工具限流或会话中断 | 路由会参考工具能力、可用额度和历史表现。识别到限流后可暂时避开受影响的工具。管理员可改派工单，也可用 `slk siphon` 生成主会话交接材料。 |
| 待验收的任务越积越多 | 待审批或待验收的任务数达到 `--max-wip` 设定的上限时，默认暂停派工。各工具能同时运行多少任务，由各自的 `parallel` 配置控制。 |
| 助手报告完成，但检查还没跑 | 管理员验收和 Git 合入分两步。合入时记录检查命令的执行结果，区分通过、失败、异常和未验证。可用 `slk distill` 代替 `slk git land`。 |

任务状态、决策和运行记录保存在项目的 `.team/` 中，可能包含本地路径、工作内容和日志。公开仓库前请检查提交范围。Git 工作树只隔离文件改动，助手仍会使用本机授予的权限。

## 进一步了解

- [架构概览](docs/architecture.md)介绍命令行、宿主适配器和项目状态之间的关系。
- [跨工具交接](docs/engagement.md)介绍如何将指定任务交给另一款工具、收回结果或要求返工。
- [Spectretta](https://github.com/n0nazur4/Spectretta) 可配合 `bin/team.mjs` 和 `status --json` 查看项目进度与助手状态。可用 `TEAM_PM_CLI` 指定入口文件，或用 `TEAM_PM_SRC` 指定源码目录。
- [更新记录](CHANGELOG.md)列出了各版本的主要改动。

### 开发与测试

在 Schlenk 源码目录运行 `npm test`。它使用隔离的用户目录和模拟的宿主命令，覆盖 `skill/tests` 和 `services`。真实工具的登录、模型调用和交付流程需要[单独验证](docs/worker-validation.md)。

```powershell
npm ci
npm test
```

其他冒烟检查可分别运行 `npm run smoke:run`、`npm run smoke:parallel` 和 `npm run smoke:engage`。需要打包时，在干净的工作树中执行 `npm pack --pack-destination <输出目录>`。
