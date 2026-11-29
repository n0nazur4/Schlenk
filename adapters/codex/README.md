# 给 Codex 的交接说明

`project-team-pm` 提供 CLI，产品仓的 `.team/` 保存协作状态。Cursor Project 的调研和周末清单可以按需查阅。桌宠负责通知和记录「已交回」。

## 接入

在本机的 PowerShell 安装 CLI，再给实际产品仓写入 [AGENTS 片段](AGENTS.snippet.md)。

```powershell
$pm = 'D:\01_Projects\Active\project-team-pm'
Push-Location $pm
npm link
Pop-Location

Set-Location 'D:\path\to\product'
node "$pm\adapters\_install.mjs" --host codex --repo (Get-Location).Path
team status --json
```

Codex 从 `%USERPROFILE%\.codex\skills\pm` 和 `%USERPROFILE%\.agents\skills\pm` 读取本技能（`name: pm`）。CLI 的触发词是 `$pm`；交互里的 `/skills` 只列出技能，`/pm` 会报 unrecognized command。桌面输入框用 `@` 选 PM，插入的仍是 `$pm` 提及。侧栏芯片来自 `skill/agents/openai.yaml`。首次安装运行 `npm run install:pm`，或 `node "$pm\adapters\_install.mjs" --host codex --skill pm`。已有指向源码 `skill/` 的 junction 时，新会话直接读该目录。Router 开工读一次 [UNIVERSAL.md](../../skill/UNIVERSAL.md) 和 [SKILL.md](../../skill/SKILL.md)。Worker 不要读这两份文件，只用 `.team/dsh-open/<worker>.md`。本仓不调用 `spawn_agent`。若要生成 spawn，必须是 `spawn_agent({ fork_turns: "none", model: <管理员选定的 worker 模型>, message: <短包正文> })`（缺省 `all` 会带上父对话，不要用 `all`）。禁止省略 model，禁止用父会话模型。没选执行模型就不要派工。

## 从 Cursor 接手已有项目

1. 确认任务对应的产品仓和分支，再在仓根运行 `team status --json` 与 `team ticket list`。以输出的 `repo.root`、现有 Ticket、`leases`、`engagements` 和 `personQueue` 核对交接。接手已有仓时沿用其 `.team/`；若仓里找不到应有的状态，先核对路径和分支。
2. 用 Cursor 项目记录补齐背景、验收条件和证据。MMW 是原看板编号，可记在本地 Ticket 的目标或报告里，便于追溯。只为未完成且本地没有对应卡片的工作建 Ticket。已完成的交回写回、收件箱节流和目录清理保留为历史证据。
3. 同一任务由一个 Router 派发。切换前核对旧 Worker、关联 PR 和租约；如果仍在执行，先交回，或让它沿原路径完成，再由 Codex 接后续工作。接手时把任务名称、Ticket、实际仓根、分支、写集和验收条件交给 Worker。

## 本仓派工

新目标仓用 `team init` 初始化。需要建立项目章程时，Router 用 `team plan "目标"` 生成计划，获赞助人确认后运行 `team confirm`。优先一键派工：`team ticket dispatch --title "任务" --goal "验收条件" --session "实现任务名" --host codex`（create+assign+物化 PROMPT+handoff）。Codex 不能真开子窗时，按输出的 `humanNext` **请新开 Worker 会话粘贴** PROMPT。这份 PROMPT 是短工作包：不要读 UNIVERSAL.md 或 SKILL.md，不要 fork，不要复制父会话转录。若调用 `spawn_agent`，必须 `fork_turns: "none"` 并带上管理员选定的 worker `model`，`message` 是短包正文。禁止省略 model。Router/`$pm` 会话禁止亲自实现，回复里不要粘贴整份 `status --json`；看 `.team/sponsor-handoff.json` 的 `seq` 和 `.team/handoff/SPONSOR-*.md`。亦可分步：`ticket create` → `assign` → 再交接。任期不按日历：`tickets.json` 里保留的 report 达到 24，或正要粘贴 status 时，运行 `team router handoff --host codex`（不调用摘要模型）。Codex 删不掉历史，把 `.team/dsh-open/router-next.md` 用 `fork_turns: "none"` 交给新 Router，旧 Router 停止。

Worker 在修改前执行 `team lease-acquire --owner w1:T-001 --paths src/example.mjs`，在写集内工作，完成后用 `team ticket report --id T-001 --kind ready --summary "改动和验证结果"` 回报并释放租约 `team lease-release --owner w1:T-001`。需要拍板时，用 `--kind blocked --attention "待决事项"` 报告，由 Router 运行 `team ticket ask-sponsor`。

默认串行。并行时先确认写集互斥，每个 Worker 用独立 worktree 改代码，Ticket 和租约命令从保存权威 `.team/` 的原仓根执行。恢复工作前核对 `expiresAt`；租约已过期时先重新取得覆盖写集的租约。Router 用 `team ticket ask-sponsor --peek --json` 预览待决项，在实际向赞助人汇报时再执行正式汇总。

## 跨工具交接

1. 发包方执行 `team engage new --title "任务" --host codex --write src/example.mjs`。使用返回的 ID 执行 `team engage out --id E-001 --live --host codex`。
2. 接包方读取 HANDOFF 指向的 BRIEF，在目标仓用 `team status --json` 核对写集及 `engage:codex:E-001` 租约，再执行 `team engage start --id E-001`。出站若遇到租约冲突，卡片保留原状态，由 Router 解决冲突后重试。
3. 交回时在桌宠点「已交回」或执行 `team engage returned --id E-001`。桌宠写入回执，发包方在原仓运行 `team status --json` 消费回执，核对 `returnedAt` 和 `personQueue` 中的 `engage-returned`。进度以 CLI 为准，桌宠通知按 engage 合并，只提示派出、交回和阶段变化。
4. 发包方核对提交或 PR、写集与验证结果，执行 `team engage deliver --id E-001 --note "提交或 PR、改动和验证结果"`，再运行 `team engage in --id E-001 --gate "npm test"`，门禁换成产品仓的实际验证命令。验收和 Git 合入分别核对，`accepted` 只表示外包卡通过验收。

若 `out --live` 报 HANDOFF 文件缺失，先检查 `team status --json`。卡片处于 `out` 且没有 `handoffFile` 时，修好桌宠转接后可用相同参数重试。CLI 会先校验已有租约，再补发 HANDOFF。
