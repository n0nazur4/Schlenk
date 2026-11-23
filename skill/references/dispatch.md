# 派单与会话（dispatch）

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
| Codex | 本仓不调用 `spawn_agent`。若要生成 spawn，必须传 `fork_turns: "none"`（缺省 `all` 会带上父对话，不要用 `all`）。`message` 就是该文件正文。 |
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
- Codex `spawn_agent` 不写 `fork_turns`（缺省是 `all`）。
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

写下 Worker 的 `model` 时，目标仓生成 `.zcode/agents/pm-worker.md`。frontmatter 含 `model`；有 `thoughtLevel` 才写上。清掉 Worker 模型时删掉这个文件，派工回到不指定 `subagent_type`。

Agent 工具只有 `description`、`prompt`、`subagent_type`（缺省 general-purpose）、`run_in_background`，单次调用传不了 model。有 `pm-worker.md` 时，`subagent_type` 用 `pm-worker`，prompt 仍是 `.team/dsh-open/<worker>.md`，禁止 `forkAssistant`。没有该文件就不传 `subagent_type`，Worker 继承父会话当前模型。

Router 的 `model` 只记录。活着的父会话切不了模型。`team router handoff --host zcode` 把该模型写进给下一任的一行，不要热切换。PM 继续用 Agent 工具，不改成工作流。
