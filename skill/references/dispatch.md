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
node <pm>/bin/team.mjs ticket dispatch \
  --title "切片名" --goal "验收条件" --session "会话名" \
  --mode auto
# 或批量
node <pm>/bin/team.mjs modules dispatch --mode auto
```

默认 `--mode auto`，按 `subagent → headless → manual` 选择，**默认不开可见窗口或终端**。
产物：Ticket + 命名 Worker、`.team/dsh-open/<worker>.md` 工作包、`.team/dsh-open/worker-*.json` 结构化工单；headless/subagent 还会建工作树与 `.team/runs/` 提示词。

- `--mode subagent`：仅当 `hosts.json` 的 `routerHost` 宿主声明 `nativeSubagent: true`。只建工作树 + brief JSON + 提示词文件，不启动外部进程；Router 用原生 subagent 工具按返回的 `subagent.promptFile` / `cwd` 启动。
- `--mode headless`：后台 CLI，默认模板见 `src/host-launch.mjs` 的 `DEFAULT_HEADLESS`；首选启动失败按排名顺延。
- `--mode manual`：没有可后台宿主才降级人工，`humanNext` 写降级原因。
- `--dry-run`：不落盘、不建工作树、不启动进程，只返回模式与凭证。
- `--spawn`：显式保留旧的打开 DSH/Cursor 窗口路径；`team sessions open` 行为不变。

## 3. 开子会话（并行）

subagent 模式返回值：

```json
{
  "mode": "subagent",
  "subagent": {
    "promptFile": "<repo>/.team/runs/<worker>.subagent.md",
    "prompt": "（完整提示词）",
    "cwd": "<repo>.wt/<worker>",
    "briefFile": "<repo>/.team/dsh-open/worker-xxxx.json",
    "workerId": "w-xxx",
    "ticketId": "T-001"
  },
  "next": "用宿主原生 subagent 工具启动：cwd=…，prompt 读取 …"
}
```

在同一 assistant 消息里发多个 `subagent` 时，`cwd` 用各自返回值，`prompt` 用 `subagent.prompt`（或读 `subagent.promptFile`）。

规则：

- `cwd` 必须是任务工作树；否则子会话会改主检出。
- prompt 里已有 brief JSON 路径、写集、回写命令；不要扩范围、不要再开子会话。
- 写集重叠的任务不要同时发；`parallel` 与全局并发上限仍要留余量。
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

### 派工执行模式（--mode）

所有派工入口（`ticket dispatch`、`modules dispatch`、`ticket relaunch`、`ticket reroute`）统一支持 `--mode auto|subagent|headless|manual`，默认 `auto`。

1. **subagent**：`hosts.json` 顶层 `routerHost`（或 `--router-host <id>`）指向的宿主声明 `nativeSubagent: true`，额度可用、未超出 `parallel`。只建工作树、写 brief JSON 与提示词文件；不启动进程、不写“请新开 Worker 会话粘贴”交接。
2. **headless**：沿用现有能力/额度路由，只考虑配置了 `hosts.<id>.headless` 或 `DEFAULT_HEADLESS` 默认命令的宿主，后台启动。命令不存在、启动器失败、工作树创建失败时按排名顺延，`headlessAttempts` 返回每次失败原因。
3. **manual**：没有可后台宿主时才提示人工新开会话；`humanNext` 写明降级原因。

```json
{
  "routerHost": "dsh",
  "hosts": {
    "dsh": { "nativeSubagent": true, "headless": ["dsh", "--profile", "headless", "{prompt}"] },
    "codex": { "nativeSubagent": false, "headless": ["codex", "exec", "--ignore-user-config", "--ephemeral", "-C", "{cwd}", "-"] }
  }
}
```

- `routerHost` 默认空，不自动假设宿主；`nativeSubagent` 默认 `false`。旧 `hosts.json` 缺字段时按默认值补齐。
- Codex 走 `codex exec` 后台执行，不需要专用窗口；提示词走 stdin 避免 Windows cmd 截断。
- 工单记录 `assignment.host` / `assignment.mode` 与 `execution`；`team status --json` 的 `dispatch` 字段给出 `routerHost` 与 `nativeSubagentHosts`。
- `relaunch` 对 subagent 工单重新返回 `subagent` 启动参数；`reroute`（额度失败自动改派）沿用同一选择顺序并排除用过的宿主。
- `--dry-run` 在所有模式下都不落盘、不建工作树、不启动进程；只有显式 `--spawn` 才走旧开窗路径。
