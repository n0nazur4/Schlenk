# 派单与会话（dispatch）

> 本文件不改变角色：管理员会话不实现、不改代码、不自己跑任务。执行模型仍须另选，不能用本会话模型自己做。
> 主路径：`team ticket dispatch` 写出一份短工作包。父会话把这份文件交给新的独占 Worker 会话。
> 不要把简报全文放进 `subagent(prompt=...)`。不要 fork，不要复制父会话转录。

## 1. 派单前检查

- 章程已 `team confirm`。
- 写集没有和活跃租约重叠。
- 验收写在 `--goal` 或 `.team/CHARTER.md`。Worker 不会再读技能契约。

## 2. 派单命令

```bash
team ticket dispatch --title "任务" --goal "验收条件" --session "会话名" --worker w-slice --host cursor
```

产物是短工作包，不是父转录，也不是整份简报：

- `.team/dsh-open/<worker>.md`
- `~/.dsh/sessions/<workspaceKey>/project-team/<id>/PROMPT.md`（同一份正文）
- `.team/handoff/TICKET-*.md` 只写路径和一行 takeover，不嵌工作包正文

## 3. 交给 Worker（独占上下文）

父会话不要把 `.team/local/sessions/` 或任务书全文放进子会话 prompt。
Worker 只打开上面那份短工作包。包里写明：不要读 `UNIVERSAL.md` 或 `SKILL.md`。

| 宿主 | 怎么交这份短包 |
|---|---|
| Codex | 本仓不调用 `spawn_agent`。生成时必须 `spawn_agent({ fork_turns: "none", model: "<worker 模型>", message: "<该文件正文>" })`。禁止省略 `model`，禁止用父会话模型。没选执行模型就停。`reasoning_effort` 仅在管理员写了 thought 时带上。 |
| Zcode | 把该文件作为 Agent 工具的 prompt（新会话 / `executeTurn`）。不要 `forkAssistant`，不要 `forkStableConversationAtMessage`。 |
| Cursor / DSH / Claude | 新会话的首条消息就是同一份短包。Cursor、DSH 只按已有方式开窗口。不另造 spawn API。 |
| 不能开窗 | 按 `humanNext` 请新开 Worker 会话，粘贴该文件路径。 |

## 4. Worker 回写

```bash
team ticket report --id T-001 --kind ready --conclusion "一行" --gap "" --deliverable 路径
```

禁止把实现过程、长日志、代码 diff 回写给 Router。

## 5. Router 盯板

- 可以跑 `team status --json`。回复里不要粘贴整份 JSON。
- 要看变化，看 `.team/sponsor-handoff.json` 的 `seq` 和 `.team/handoff/SPONSOR-*.md`。
- 不要读 Worker 聊天记录。

## 6. 反模式

- 把简报全文放进子会话 prompt，或把 `.team/local/sessions/T-00x.md` 全文塞进去。
- Codex `spawn_agent` 不写 `fork_turns`（缺省是 `all`），或省略 `model`、用父会话模型当执行模型。
- 没选执行模型仍派工，或退回 general-purpose 继承父模型。
- 把同一宿主的 Router 模型和 Worker 模型写成同一个字符串。
- Zcode 走 `forkAssistant` 或 `forkStableConversationAtMessage`。
- Worker 去读 `UNIVERSAL.md` / `SKILL.md`，或复制父会话转录。
- Router 把 `status --json` 全文贴进回复。

## 7. Zcode 模型（管理员）

一条命令写进 `.team/decision.json` 的 `zcode.router` / `zcode.worker`。字段只有 `model`，可选 `thoughtLevel`。模型字符串原样保存，不要拆成 `providerId` 和 `modelId`。`model` 不能是 `inherit`、`main`、`sonnet`、`opus`、`haiku`。

```bash
team decide set --zcode-router "<model>" --zcode-router-thought <level> --zcode-worker "<model>" --zcode-worker-thought <level>
team decide set --clear-zcode-worker
team decide set --clear-zcode-router
```

写下 Worker 的 `model` 时，目标仓生成 `.zcode/agents/pm-worker.md`。frontmatter 含 `model`；有 `thoughtLevel` 才写上。清掉 Worker 模型时删掉这个文件。

Agent 工具只有 `description`、`prompt`、`subagent_type`（缺省 general-purpose）、`run_in_background`，单次调用传不了 model。有 `pm-worker.md` 时，`subagent_type` 用 `pm-worker`，prompt 仍是 `.team/dsh-open/<worker>.md`，禁止 `forkAssistant`。没有 worker 模型就停，先让管理员选执行模型。不要退回 general-purpose，不要继承父会话模型。

Router 与 Worker 的 `model` 不能是同一个字符串。Router 的 `model` 只记录。活着的父会话切不了模型。`team router handoff --host zcode` 把该模型写进给下一任的一行，不要热切换。PM 继续用 Agent 工具，不改成工作流。

## 8. Codex 模型（管理员）

同一份 `.team/decision.json` 的 `codex.router` / `codex.worker`。字段是 `model`，可选 `reasoning_effort`（命令上的 thought）。字符串原样保存，不要拆成 `providerId` 和 `modelId`。`model` 不能是 `inherit`、`main`、`sonnet`、`opus`、`haiku`。Router 与 Worker 不能是同一个字符串。不另写配置文件。

```bash
team decide set --codex-router "<model>" --codex-router-thought <level> --codex-worker "<model>" --codex-worker-thought <level>
team decide set --clear-codex-worker
team decide set --clear-codex-router
```

露娜和当前管理员会话模型只做管理员。派工停住，直到管理员写了 worker 模型。然后：

```text
spawn_agent({ fork_turns: "none", model: "<worker model>", message: "<短包正文>" })
```

有 thought 时再加 `reasoning_effort`。禁止省略 `model`。证明里的 `message` 是 `short-pack`，指 `.team/dsh-open/<worker>.md` 的现有正文。Router 模型只在 `team router handoff --host codex` 给下一任的一行，不要热切换。
