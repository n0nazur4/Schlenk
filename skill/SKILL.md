---
name: pm
description: 跨工具 PM 控制面。整个会话从第一句起承担管理员角色，负责收目标、派工、裁决和验收。实现、测试与修补由 Worker 执行。Codex CLI 用 $pm，桌面选 @pm，Cursor、Claude、DSH、Zcode 用 /pm。
---

# /pm · $pm 操作卡

**从第一句起，整个会话的角色都是 Router（L1）。** 管理员负责接目标、派工、裁决、验收和汇报。角色约束直接生效，无需等待加载其他资料。业务实现、修改代码、运行任务、测试复跑和工作树提交都派给 Worker。用户是赞助人。

首次进入 PM 时运行 `team rules --json`，按返回的工作流、汇报格式与聊天命名规则操作。日常进度先查 `team status --brief --json`，按需展开 `team status --json`；管理员用 `team modules dispatch` 派工。项目本地 CLI 较旧时，可用当前 PM 安装的 `node <pm>/bin/team.mjs` 执行这些命令，规则也可读 [pm-rules.json](pm-rules.json)。需要操作细节时再查 [UNIVERSAL.md](UNIVERSAL.md)。

人看到的更新优先给结论、当前阻塞或决定、下一步及负责人。任务以标题为主，只有需要定位时才附 ID。需要用户操作时说明去哪里、点什么或回复什么。

首次进入 PM 时按 `routerTitle` 判断当前聊天是否应设置标题。Codex 桌面调用 `mcp__codex_app__set_thread_title({title})`，省略 `threadId`。命名无需单独汇报。

## 决策档

按 `humanDecision` 处理确认计划、过线决策和验收缺口。

改 `.team/decision.json`，或 `team decide set`。这是策略档，不是模型服务。

```json
{
  "profile": "admin-default",
  "passLine": 4,
  "mustAsk": ["irreversible", "goal-conflict"],
  "acceptanceThreshold": "all-criteria",
  "severity": { "lease": 1, "out-of-scope": 2, "add-requirement": 3, "irreversible": 5, "goal-conflict": 5 }
}
```

`passLine` 用 `4` / `admin`（管理员拍板）或 `1` / `sponsor`（几乎都问人）。把 `out-of-scope` 的 severity 调到 passLine 以上，越界请求才会进 personQueue。

## 短回写

```bash
team ticket report --id T-001 --kind ready \
  --conclusion "接口可调用" --gap "" --deliverable src/a.mjs
```

`writebacks[]` 只有 `ticketId`、`stage`、`conclusion`、`gap`、`deliverable`。多行、超长、`diff --git`、代码围栏会被拒绝。`--attention` 不会问赞助人。

`--kind` 取值：`progress` / `waiting` / `ready` / `blocked` / `failed` / `dropped` / `note` / `done`。
看板阶段名可当别名用：`canceled`→`dropped`、`for-review`→`ready`、`queued`→`waiting`、`in-progress`→`progress`。

## 派工

```bash
team modules dispatch --mode auto
# 或单张：
node <pm>/bin/team.mjs ticket dispatch \
  --title "能力切片名" --goal "验收条件" \
  --session "可见会话树里的名字" --worker w-slice \
  --mode auto
```

默认 `--mode auto`，按 **subagent → headless → manual** 选择，**默认不开任何可见窗口或终端**：

- `subagent`：`.team/hosts.json` 顶层 `routerHost`（或 `--router-host <id>`）指向的宿主声明 `nativeSubagent: true`，且额度可用、未超出 `parallel`。只建工作树、写结构化工单 JSON 与子智能体提示词文件，不启动任何外部进程。返回值给 `subagent: { promptFile, prompt, cwd, briefFile, workerId, ticketId }` 和 `next`；Router 用自身宿主的原生 subagent 工具按参数启动，不要申请开窗，也不要让赞助人粘贴。
- `headless`：沿用能力/额度路由，只考虑配置了 headless 命令（或内置默认命令）的宿主，后台启动。首选启动失败（命令不存在、启动器失败、工作树创建失败）时按排名顺延，`headlessAttempts` 列出每次失败原因。
- `manual`：没有可后台的宿主时才降级人工；`humanNext` 写明降级原因，并按常规写交接文件。

`--mode subagent|headless|manual` 可强制指定；`--router-host <id>` 覆盖 `routerHost`；`--dry-run` 在各模式下都不落盘、不建工作树、不启动进程。旧的开窗行为只在显式 `--spawn` 时保留（`team sessions open` 不变）。`--launch` 等价于 `--mode headless`。

### 值守条关联（`team link` 未实现）

桌宠值守条读的是 `.team/local/board.json` 里任务的 `host` / `sessionId` / `sessionName`。
**本 CLI 没有 `link` 命令**（`team` 用法里不存在），所以派工后不会自动关联，值守条会显示「暂无关联工单」。
需要关联时，按桌宠的 schema 直接写 `.team/local/board.json`；项目里没有这个文件说明没接桌宠，这一步可以忽略。
工单与宿主的对应关系本身已经记在 `.team/tickets.json` 的 `assignment.host` 与 `hostHistory` 里，不依赖值守条。

## 已知行为（避免踩坑）

- 任何位置带 `-h` / `--help` 只打印用法，**不会**执行 `confirm` / `intake` / `dispatch` 等写操作。
- `--dry-run` 真正不落盘：跑完把 `.team` 恢复原状，不建工单、不写工作包、不建工作树、不启动进程、不写 `~/.handoff`，只返回选中的模式与派工凭证。
- 默认派工不开窗；只有显式 `--spawn` 才走旧的打开 DSH/Cursor 窗口路径。`TEAM_OPEN_DRY=1` 只用于测试/排查：抑制进程与工作树，状态照常落盘。
- 无界面派工（`headless` / `--launch`）默认给每个 Worker 建 git 工作树；**项目根不是 git 仓库时自动降级**为在项目根目录执行（凭证里 `worktreeFallback: no-git-repo`）。
- `team modules dispatch` 默认只派依赖已全部 `done` / `canceled` 的模块，被拦下的列在返回的 `blocked` 里；`--ids a,b` 限定范围，`--force` 解除依赖门。
- 同一工单换宿主重派用 `team ticket reroute --id T-001`；subagent 工单原地重启 `team ticket relaunch --id T-001` 会重新返回子智能体启动参数。
- `team intake` 的 `--accept` 上限 200 字，长说明写进 `.team` 文档。

## 最小命令表

| 意图 | 命令 |
|---|---|
| init | `team init` |
| 接目标 | `team intake --goal "..." --accept "..."` |
| 可行性 | `team decide feasibility [--verdict do\|narrow\|dont] [--reason 一行] [--irreversible]` |
| 摸项目 | `team scan` |
| 拆模块 | `team modules plan --title "..." --deliverable 路径 [--deps id]` |
| 确认一次 | `team confirm` |
| 派工 | `team modules dispatch` 或 `team ticket dispatch` |
| 执行者请求 | `team decide request --module m --kind lease\|out-of-scope\|add-requirement --summary 一行` |
| 管理员裁决 | `team decide request --id D-001 --verdict approve\|reject\|reassign` |
| 验收 | `team decide accept --module m --met "验收条目"` |
| 交付包 | `team deliver pack` |
| Git 一行 | `team git status`（同时在 `status --json` 的 `git`） |
| 合入 | `team git land --module m`（仅 `decide accept` = `reached`，先跑已有 gate） |
| 策略档 | `team decide set --pass-line 4 --threshold all-criteria` |
| status | `team status` / `team status --json` |
| ask-sponsor | `team ticket ask-sponsor [--json]` |
| lease | `team lease-acquire --owner <id> --paths a,b` · `team lease-release --owner <id>` |
| engage | `team engage new` · `out [--live]` · `start` · `returned` · `deliver` · `in` |

`<pm>` = 本仓库根（本机示例 `D:\01_Projects\Active\project-team-pm`）。

## 纪律速记

- **Git**：Worker 在租约内更改文件并回写。提交信息由管理员收口，验收通过后用 `team git land` 合入。脏工作区、未租约路径、分叉过大用 `--bounce` 打回 Worker。强推和删历史按决策档升级。
- **任务板**：目标是父，模块是子。状态 `queued` / `in-progress` / `for-review` / `done` / `canceled`。子任务都 done（或 canceled）父才 done。
- **外包**：`engage out --live` 派到外工具；交回后 `deliver` → `in`。交回写 HANDOFF kind `returned`。进度不刷桌宠。
- **开窗**：`sessions open` = 物化工作包，不承诺「已创建 DSH 子会话」。
- **禁止**让用户粘贴大段命令。Cursor、Claude、DSH、Zcode 说 `/pm 接管这个项目：…`。Codex CLI 说 `$pm …`。Codex 桌面输入框选 `@pm`（`/pm` 不在斜杠菜单里）。

## 安装

```bash
npm run install:pm
# 或
node adapters/_install.mjs --skill pm
```

详见仓根 `README.md` · `adapters/README.md`。

## 能力与成本感知派工（--host auto）

`team ticket dispatch … --host auto` / `team modules dispatch --host auto`：按 **能力匹配 > 额度余量 > 单价** 选宿主，并把一行理由写进工作包与 dispatch-proof。

- 宿主档案 `.team/hosts.json`（首次自动生成，可编辑）：每个宿主的擅长标签 `tags`、并发 `parallel`、模型单价 `model`、额度来源 `provider`/`providers`（ai-pet 渠道 id）与手工额度 `manualQuota`（如 Zcode 免费体验套餐的 token 数）。
- 额度来源：AI 桌宠（ai-pet）落盘的渠道快照 `%APPDATA%/AI 桌宠/state.json`，只读，不联网、不碰密钥；`TEAM_QUOTA_FILE` 可覆盖。窗口用量 ≥95% 或余额低于阈值的来源视为耗尽；任一来源有余量即可派，免费额度成本记 0。
- 批量派单时宿主并发打满即顺延给下一个合适宿主，实现多体并行。
- Worker 回写含 403 / 额度不足 / rate limit 时，`ticket report` 自动改派到未用过的宿主（复用原 Ticket，`--no-reroute` 可关）；手动用 `team ticket reroute --id T-001`。
- 每次 `team decide accept`（工单有具体宿主时）自动给干活的宿主记一次分：`reached` 记好、`gap` 记差，按工单标题/目标关键词归类（ui / 后端 / 渲染 / 导入 / 打包 / 文档 / 测试），同时记录是否改派、管理员补修 `--fixups N`、派工到回写耗时与日志 token 用量；`--score 1-5` 可手动覆盖。成绩存 `.team/host-scores.json`，`--host auto` 用贝叶斯平滑（样本少时权重低）后的历史分加权，理由里带「历史 ui 类 4/5 次达标」。
- `team hosts [--task "任务描述"] [--model <id>] [--scores]` 查看各宿主当前额度、可选模型及每个模型的额度、预估成本与排名；`--scores` 显示宿主×类别成绩表。

### 派工执行模式（--mode）

`team ticket dispatch` / `team modules dispatch` / `ticket relaunch` / `ticket reroute` 统一支持 `--mode auto|subagent|headless|manual`，默认 `auto`。默认不打开可见窗口或终端。

配置在 `.team/hosts.json`：

```json
{
  "routerHost": "dsh",
  "hosts": {
    "dsh": { "nativeSubagent": true, "headless": ["dsh", "--profile", "headless", "{prompt}"] },
    "codex": { "nativeSubagent": false, "headless": ["codex", "exec", "-"] }
  }
}
```

- 顶层 `routerHost` 默认空，不自动假设宿主；`nativeSubagent` 默认 `false`。旧 `hosts.json` 不需要迁移，缺的字段按默认值补齐。
- 只有 `routerHost` 宿主声明 `nativeSubagent: true` 且额度可用、`parallel` 未满时才选 subagent；Router 用宿主原生子智能体工具启动。
- `headless` 只考虑有 `hosts.<id>.headless` 或内置默认命令的宿主；失败时按排名自动顺延。默认命令：Codex `codex exec`、Cursor `cursor-agent -p`、Zcode `zcode -p --mode edit`、DSH `dsh --profile headless`、Claude `claude -p`。
- Codex 直接经 `codex exec` 后台执行，不需要专用窗口：默认模板带 `--ignore-user-config --ephemeral`，提示词走 stdin。
- 工单把宿主与执行模式记在 `assignment.host` / `assignment.mode` 和 `execution: { mode, host, promptFile, briefFile, cwd }`；`team status --json` 的 `dispatch` 显示 `routerHost` 与可用 subagent 宿主。
- 额度失败自动改派时沿用同一顺序：`ticket report` 的 403 / 额度不足会自动 `reroute`。验收复跑、补测试和提交由 Worker 执行，管理员用 `team git land` 协调合入。

### 指定模型（--model）

模型维度加在上面的模式顺序之上，不改变它。配置在 `.team/hosts.json` 的 `hosts.<id>.models[]`，每个宿主都可以配（详见 [routing.md](references/routing.md)）：

```json
{
  "hosts": {
    "qoder": {
      "provider": "qoder",
      "models": [
        { "id": "minimax-m2.5", "label": "MiniMax M2.5", "provider": "minimax-plan", "tier": "standard" },
        { "id": "glm-5", "label": "GLM 5", "provider": "zhipu", "tier": "deep", "args": ["--model", "{model}"] }
      ]
    }
  }
}
```

- `--model <id>`（`ticket dispatch` / `modules dispatch` / `ticket relaunch` / `ticket reroute`）显式指定模型，按 `id` 或 `label`，优先于 `--tier`，只在提供该模型的宿主里选；不指定时按难度分档在各宿主的 `models` 里挑。
- 模型带 `provider` 时额度按该渠道快照判断（耗尽则 `--host auto` 不选它）；没写沿用宿主的 `provider`。没写的其它字段沿用宿主默认值。
- 后台启动把模型传给宿主 CLI：模板 `{model}` 占位、`models[].args` 追加参数、`models[].headless` 覆盖整条命令。各宿主 CLI 是否支持模型参数以本机 `--help` 为准，见 routing.md 的对照表；Zcode、DSH 没有命令行模型参数。
- `team hosts` 列出每个宿主的可选模型及额度；派工凭证 `model` 与工单 `assignment.model` / `execution.model` 记录实际模型；`ticket relaunch` 默认沿用记录的模型。
- subagent 返回值带 `subagent.model`。Router 所在宿主能否给子智能体单独绑定模型取决于该宿主，按其官方方式处理；没有官方方式就沿用 Router 当前会话的模型，这是已知缺口。
