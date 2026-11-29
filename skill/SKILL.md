---
name: pm
description: 跨工具 PM 控制面。Codex CLI 输入 $pm，Codex 桌面输入框选 @pm；Cursor、Claude、DSH、Zcode 用 /pm。默认角色=Router：长期协调者，只派工、收短回写、做决策，不亲手执行。用户说 $pm、@pm、/pm 或「接管项目」时启用。
---

# /pm · $pm 操作卡

Agent 先读本卡即可开工；完整跨宿主契约见 [UNIVERSAL.md](UNIVERSAL.md)。用户是赞助人。

**`$pm` / `/pm` 默认角色 = Router（L1）。** 长期会话只接目标、派工、收短回写、做决策、汇报。禁止在本会话写业务、读实现 diff、开仿真、逛淘宝。一模块一个命名 Worker。

## 编排门

1. 无 `.team/` → `team init`
2. `team status --json`（看 `modules` / `board` / `writebacks` / `personQueue` / `longform`）
3. `team intake` → `team decide feasibility` → `team scan` → `team modules plan`
4. **只一次** `team confirm`（赞助人确认计划）
5. `team modules dispatch` 后停止实现。进度只看 status。验收用 `team decide accept`，`reached` 后由管理员 `team git land`，再 `team deliver pack`

长说明在 `.team/*.md`。聊天里不要粘贴 diff、日志或这些文档的正文。

## 赞助人只问三次

| 打断 | 何时 | 不打断 |
|---|---|---|
| `plan-confirm` | 计划齐了还没 confirm | 扫描、拆模块、进度 |
| `decision-escalation` | 过了 `decision.json` 的线 | 租约、范围外、加需求（默认线下） |
| `accept-gap` | 验收未达预期 | for-review、reached、外包进行中 |

## 决策档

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

## 派工

```bash
team modules dispatch --host chatgpt
# 或单张：
node <pm>/bin/team.mjs ticket dispatch \
  --title "能力切片名" --goal "验收条件" \
  --session "可见会话树里的名字" --worker w-slice \
  --host chatgpt
```

宿主不能开窗时，告诉赞助人：`请新开 Worker 会话粘贴` + `humanNext` / PROMPT 路径。然后只盯 status。

### Router 禁令（速记）

| 禁止 | 正确做法 |
|---|---|
| 本会话写业务文件或读 diff | `modules dispatch` → Worker 短回写 |
| 本会话开仿真 / 逛淘宝 | 开命名 Worker 并 assign |
| 把日志贴进 Router 聊天 | 长文留在 `.team/`，聊天只报短卡 |
| Worker 直聊赞助人 | 线下 `decide request`；过线才 `ask-sponsor` |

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

```bash
node <pm>/bin/team.mjs init
node <pm>/bin/team.mjs intake --goal "可验收的目标" --accept "有一条可核对的结果"
node <pm>/bin/team.mjs decide feasibility
node <pm>/bin/team.mjs status --json
node <pm>/bin/team.mjs modules dispatch --host codex
node <pm>/bin/team.mjs ticket report --id T-001 --kind ready --conclusion "完成" --deliverable src/a.mjs
node <pm>/bin/team.mjs decide accept --module m-a --met "有一条可核对的结果"
node <pm>/bin/team.mjs git land --module m-a --message "land m-a: 验收达到预期"
node <pm>/bin/team.mjs deliver pack
node <pm>/bin/team.mjs lease-acquire --owner w1:T-001 --paths src/a.mjs
node <pm>/bin/team.mjs engage out --id E-001 --live
```

`<pm>` = 本仓库根（本机示例 `D:\01_Projects\Active\project-team-pm`）。

## 纪律速记

- **主路径**：编排门（intake → feasibility → scan → plan → 一次 confirm → dispatch → accept → git land → deliver）。board `claim`/`submit` 可用但不双主。
- **Git**：管理员持有。Worker 只在租约内改文件并 report，不 push、不合 main。提交信息由管理员收口。脏工作区、未租约路径、分叉过大由管理员处理或 `--bounce`；强推和删历史才问赞助人。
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
- `team hosts [--task "任务描述"] [--scores]` 查看各宿主当前额度、预估成本与排名；`--scores` 显示宿主×类别成绩表。

### 无界面自动开工（--launch）

`team ticket dispatch … --host auto --launch [--code-repo <代码仓>]` / `team modules dispatch --host auto --launch`：
每张工单建独立 git 工作树 `<代码仓>.wt/<worker>`（分支 `team/<worker>`），用宿主 headless CLI 后台执行，日志在 `.team/runs/`。
默认命令：Codex `codex exec`、Cursor `cursor-agent -p`、Zcode `zcode -p --mode edit`、DSH `dsh --profile headless`、Claude `claude -p`；可在 `.team/hosts.json` 的 `hosts.<id>.headless` 覆盖。
额度失败自动改派时沿用 `--launch`。管理员负责：在工作树复跑验收、提交（Worker 沙箱常写不了主仓 .git）、合并到集成分支。
已知环境坑：DSH 沙箱在部分目录 ACL 初始化失败；Cursor CLI 需能连 agentn.global.api5.cursor.sh；Zcode `edit` 模式不能执行命令（测试由管理员补跑）。
