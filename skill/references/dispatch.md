# 派单与会话（dispatch）

> 本文件不改变角色：管理员会话不实现、不改代码、不自己跑任务。subagent、补测试、提交都派给 Worker。
> 主路径：管理层在一个 turn 里开多个 `subagent`，每个 `cwd` 指向自己的任务工作树。
> 兜底：用户亲自接手时用 `handoff` + 顶层会话。

## 1. 派单前检查

- 任务书已提交（`dispatch` 会检查；不提交直接拒）。
- 写集没有和活跃任务重叠（有就串行，或 `--override-overlap --reason` 留 ARB）。
- 验收命令真能跑、退出码可判。
- 基线分支没有未提交改动（控制面例外）。

## 2. 派单命令

```bash
node .team/tools/team.mjs dispatch --id T-001
```

产物：

- 分支 `task/T-001`（基于基线当前 HEAD）
- 工作树 `<repo>.team-worktrees/T-001`
- 简报 `.team/local/sessions/T-001.md`（含 token、写集、命令、停止条件）
- 可直接复制的 prompt

## 3. 开子会话（并行）

同一 assistant 消息里发多个 `subagent`：

```text
subagent(
  description="T-001 core 缓存",
  cwd="<repo>.team-worktrees/T-001",
  prompt=<dispatch 打印的 prompt + 简报全文>
)
```

规则：

- `cwd` 必须是任务工作树；否则子会话会改主检出。
- prompt 必须包含 token 与"不要改 .team/、不要开子会话、不要扩范围"。
- 写集重叠的任务不要同时发。
- 建议同时 ≤ 6 个；工具上限 10，留余量。
- 不要用 `workflow` 跑实现（不传 `cwd`）；`workflow` 只适合审计/调研/批量读。

## 4. 记录与续聊

```bash
node .team/tools/team.mjs link T-001 --session <返回的 agent id>
```

- 返工：`send_message(<id>, "<驳回原因 + 重做条件>")`，任务 `reject` 后状态回到 `进行中`。
- 追问/补充：同样 `send_message`，不要重开子会话浪费上下文。
- 子会话完成后仍可用 `send_message` 继续（会启动新 turn）。

## 5. 掉线 / 卡死 / 换人

| 情况 | 做法 |
|---|---|
| 子会话卡住但还活着 | `send_message` 问进度；或 `report --status blocked` 后由管理层裁决 |
| 子会话死了，租约未过期 | 等 TTL，或管理层 `release T-001 --manager` 后新会话用同一 token `claim` |
| 租约已过期 | 新会话直接 `claim`（或 `claim --takeover`） |
| 用户要亲自接手 | `handoff T-001`，新顶层会话选工作树，粘简报 |
| 工作树坏了 | `clean T-001 --force` 后重新 `dispatch`（任务书未改可复用分支 `--reuse`） |

## 6. 会话 prompt 骨架

```text
你是项目执行会话，负责任务 T-001（标题）。
工作目录必须是 <worktree>（不要在主检出里改代码）。
第一步：读 <control>/.team/PROTOCOL.md、BULLETIN.md、TASKS/T-001.md、local/sessions/T-001.md。
然后：node .team/tools/team.mjs claim T-001 --token <token>。
只在写集内改；不碰 .team/；不开子会话；不扩范围。
完成：submit T-001 --token <token>。
卡住：report T-001 --token <token> --status blocked --note "..."，然后停。
```

## 7. 派单后管理层做什么

- `status` / `bulletin` 看进度。
- 子会话回报后：`integrate` → `accept`，或 `reject` + `send_message`。
- 不要替子会话改代码；不要绕过 `submit` 自己提交。
- 记录证据与下一步；公告栏是唯一交接。

## 8. 反模式

- 所有子会话 `cwd` 都是主仓库。
- 一个任务开两个子会话（租约会拦，但别试）。
- 子会话改 `.team/` 或提交任务书。
- 用对话汇报代替 `submit`。
- 子会话失败了不 release，直接重开导致双租约。

## 能力与成本感知派工（--host auto）

`team ticket dispatch … --host auto` / `team modules dispatch --host auto`：按 **能力匹配 > 额度余量 > 单价** 选宿主，并把一行理由写进工作包与 dispatch-proof。

- 宿主档案 `.team/hosts.json`（首次自动生成，可编辑）：每个宿主的擅长标签 `tags`、并发 `parallel`、模型单价 `model`、额度来源 `provider`/`providers`（ai-pet 渠道 id）与手工额度 `manualQuota`（如 Zcode 免费体验套餐的 token 数）。
- 额度来源：AI 桌宠（ai-pet）落盘的渠道快照 `%APPDATA%/AI 桌宠/state.json`，只读，不联网、不碰密钥；`TEAM_QUOTA_FILE` 可覆盖。窗口用量 ≥95% 或余额低于阈值的来源视为耗尽；任一来源有余量即可派，免费额度成本记 0。
- 批量派单时宿主并发打满即顺延给下一个合适宿主，实现多体并行。
- Worker 回写含 403 / 额度不足 / rate limit 时，`ticket report` 自动改派到未用过的宿主（复用原 Ticket，`--no-reroute` 可关）；手动用 `team ticket reroute --id T-001`。
- `team hosts [--task "任务描述"]` 查看各宿主当前额度、预估成本与排名。

### 无界面自动开工（--launch）

`team ticket dispatch … --host auto --launch [--code-repo <代码仓>]` / `team modules dispatch --host auto --launch`：
每张工单建独立 git 工作树 `<代码仓>.wt/<worker>`（分支 `team/<worker>`），用宿主 headless CLI 后台执行，日志在 `.team/runs/`。
默认命令：Codex `codex exec`、Cursor `cursor-agent -p`、Zcode `zcode -p --mode edit`、DSH `dsh --profile headless`、Claude `claude -p`；可在 `.team/hosts.json` 的 `hosts.<id>.headless` 覆盖。
额度失败自动改派时沿用 `--launch`。验收复跑、补测试和提交都另派 Worker。管理员只用 `team git land` 收口，不在本会话改代码或跑任务。
已知环境坑：DSH 沙箱在部分目录 ACL 初始化失败；Cursor CLI 需能连 agentn.global.api5.cursor.sh；Zcode `edit` 模式不能执行命令（测试另派 Worker）。
