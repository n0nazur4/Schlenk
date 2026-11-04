---
name: project-team
description: 项目化多会话协作：把需求深拆成可独立验收的任务和互斥写入域，用 git worktree + 租约把一个任务交给一个子会话并行实现；内置公告栏、仲裁条款、集成门禁和需求变更（CR）最小改动重排。Use when the user asks to 新建工程、开新项目、开工、拆任务、分工、多会话/多 agent 并行开发、多个会话同时改代码、需求变更、加需求不改架构、架构调整、重排、冲突仲裁、项目进度、验收、给项目配管理层.
---

# project-team：像管团队一样管多会话

## 这个技能解决什么

一个会话负责一个任务，多个子会话并行；每个任务独占 git worktree 和写入域；交接写公告栏，冲突走仲裁，集成过门禁；后期加需求只重排受影响任务。

**核心事实：**

- 一个 `subagent` = 一个执行会话：独立上下文、独立 `cwd`、独立会话 id；可并行、可 `send_message` 返工。
- 子会话不能再开子会话（`maxDepth=1`）。并行由管理层一次扇出。
- 写同一个文件的双任务默认不允许并行；真需要就 `--override-overlap` 并留 ARB。
- 公告栏（`.team/BULLETIN.md`）是唯一人读交接渠道，但**只能由 CLI 写**，防止并发覆盖。

## 0. 先判定模式（每次触发先做这一步）

| 现状 / 用户在说什么 | 模式 | 你的动作 |
|---|---|---|
| 项目里没有 `.team/`，用户说"新建/开工/做个 X" | 新模式 | 走 §1 需求深拆，**先别写代码** |
| 有 `.team/`，用户问进度/验收/派活/改需求 | 管理层 | `status` → `bulletin` → `doctor`，再按 §4/§7/§8 |
| 用户给你一个 `T-00x` 或让你在某个工作树里干活 | 执行者 | 走 §5，只碰任务写集 |
| 两个任务抢文件 / 合并冲突 / 阻塞 | 仲裁 | 走 §7，先停写重叠路径 |
| 用户说"架构要改/加需求/重排" | 变更 | 走 §8，先 CR 再动任务 |

> 默认当前会话就是管理层。管理层**不写业务代码**；要写代码就派子会话，或自己切到某个任务工作树并按执行者规则做。

## 1. 新模式：需求深拆（先规格，后编码）

目标：把"用户想要的东西"变成可验收任务，并在拆任务前就把并发冲突消灭掉。

1. **读项目现状**：`README`、`AGENTS.md`、目录、构建/测试命令、git 状态。不要先假设技术栈。
2. **按 `references/intake.md` 问问题**，补齐：目标、用户/场景、输入输出、非目标、约束、验收、未知项、风险、里程碑。
3. **把未知项列成问题问用户**；不能问就写"默认假设 + 影响"，不要默默猜。
4. **产出 `.team/CHARTER.md`**，让用户确认；没确认前不实现。
5. 给出**并行计划**：哪几个模块、哪些任务可并行、哪些必须串行、公共文件谁改。

需求深拆的最低标准：

- 每条验收都能用命令/路径/界面复核，且标明是否需要人工。
- 非目标写清楚（防止执行者"顺手"扩范围）。
- 每个未知项有默认假设或待确认标记。

## 2. 架构与拆任务（写集决定并行度）

按 `references/decompose.md` 做：

1. 划模块（路径 glob），写 `.team/ARCHITECTURE.md`，同步 `.team/OWNERSHIP.json` 的 `modules`。
2. 定接口契约（`CONTRACTS/`），接口只增不改；破坏性变更走 v2 + adapter。
3. 拆任务：
   - 一个任务 = 一个可验收结果；≤ 8 个文件 / ≤ 400 行；30–90 分钟。
   - 每个任务声明 `--write`（写集）与 `--verify`（验收命令）。
   - **写集两两不重叠**的任务才能并行；重叠的排依赖/优先级。
   - 公共文件（`package.json`、lockfile、入口、DI、schema、迁移、生成物）归集成者，任务只能提 CR。
4. 任务书必须自包含：背景、边界、写集、依赖、验收、回报格式。执行者不继承你的上下文。

任务粒度反例：*"实现整个后端"*、*"重构项目"*、*"修一下所有问题"*——不可验收、写集不可控。
正例：*"给 `src/core/cache.js` 加 TTL 过期，补 3 个单测，`npm test` 通过"*。

## 3. 初始化项目

在项目根目录（要求：git 仓库且至少一个提交）：

```bash
node <技能目录>/scripts/team.mjs init --gate "npm test"
# 现有项目若测试需要依赖、又不想每个工作树重装：
# node <技能目录>/scripts/team.mjs init --gate "npm test" --link "node_modules"
```

（源在 `lab/skills/project-team/`，部署在 `~/.dsh/skills/project-team/`；项目内之后统一用 `node .team/tools/team.mjs`。）

它会生成：

- `.team/`：`PROTOCOL.md`、`CHARTER.md`、`ARCHITECTURE.md`、`OWNERSHIP.json`、`BULLETIN.md`、`TASKS/`、`CONTRACTS/`、`DECISIONS/`、`CHANGES/`、`ARBITRATIONS/`、`local/`、`tools/`
- 集成分支 `team/integration` 与独立工作树（仓库同级 `<repo>.team-worktrees/integration`）
- `AGENTS.md` 受管块（硬规则，后续会话即使没加载本技能也会遵守）
- `.gitignore` 追加 `.team/local/`

然后：

1. 填 `CHARTER.md`、`ARCHITECTURE.md`、`OWNERSHIP.json`。
2. 建任务：`node .team/tools/team.mjs task add ...`。
3. **提交 `.team/` 与 `AGENTS.md`**（任务书不提交，`dispatch` 会拒）。
4. `doctor` 过一遍。

## 4. 派单：一个会话开多个子会话（主路径）

**一个任务一个 worktree，一个 worktree 一个子会话。**

### 4.1 派单

```bash
node .team/tools/team.mjs dispatch --id T-001
```

输出里有：工作树路径、分支、会话简报路径、token、以及一段可直接作为 prompt 的文本。

### 4.2 开子会话（并行）

一次 assistant 消息里发多个 `subagent`，每个 `cwd` 指向自己的任务工作树：

```text
subagent(
  description="T-001 实现 core 缓存",
  cwd="<repo>.team-worktrees/T-001",
  prompt=<dispatch 输出的 prompt 全文 + 会话简报全文>
)
```

要点：

- `cwd` 必须传任务工作树，否则子会话会在主检出里改代码。
- prompt 用 `.team/local/sessions/T-001.md` 的全文（含 token、写集、验收命令、停止条件）。
- 并行上限建议 ≤ 6；写集重叠的任务**不要**同时派。
- 不要用 `workflow` 跑实现（它不传 `cwd`）；`workflow` 只适合审计/调研。

### 4.3 记录子会话 id

```bash
node .team/tools/team.mjs link T-001 --session <subagent 返回的 id>
```

之后返工用 `send_message(<id>, "<反馈>")`，不要重开。

### 4.4 用户想亲自接手

```bash
node .team/tools/team.mjs handoff T-001
```

让用户在 DSH 里新开一个会话，工作目录选该任务工作树，粘贴简报。租约用同一 token `claim`；若被占且已过期，`claim --takeover`。

## 5. 执行者会话：只认任务书

开场顺序（缺一不可）：

1. 读 `.team/PROTOCOL.md`、`.team/BULLETIN.md`、`.team/TASKS/T-00x.md`、`.team/local/sessions/T-00x.md`。
2. `node <控制面绝对路径>/.team/tools/team.mjs claim T-00x --token <token>`（必须在任务工作树内）。
   > 工作树里的 `.team/tools/team.mjs` 是基线副本，可能落后；一律用简报里的控制面绝对路径。
3. 只在写集内改；小步提交 `task(T-00x): ...`；不碰 `.team/`；不开子会话；不扩范围。
4. 完成：`submit T-00x --token <token>`；需要人工验收加 `--needs-human`。
5. 卡住：`report T-00x --token <token> --status blocked --note "..."`，然后停，等管理层。

执行者自检：

- 改的文件全部在写集内？`git diff --name-only <base> HEAD`。
- 工作树干净？`git status --porcelain`。
- 验收命令真的跑过、退出码 0？不要写"应该没问题"。
- 有没有碰 `.team/`、保护文件、别人任务？

## 6. 验收与集成

```bash
node .team/tools/team.mjs status
node .team/tools/team.mjs integrate T-00x
node .team/tools/team.mjs accept T-00x        # 需人工的加 --human-ok
node .team/tools/team.mjs reject T-00x --reason "..."
node .team/tools/team.mjs reopen T-00x --reason "..."   # 已完成后发现问题
```

- `integrate`：在集成工作树 `merge --no-commit` → 跑门禁 → 成功才 commit；冲突/门禁失败自动 abort，留 ARB 或证据。
- 集成冲突后：裁决为"后到者改"时，执行者在任务工作树 `git rebase team/integration`，解决后 `reopen`（若已关闭）+ `submit`；`submit` 会自动以集成分支为基线，只核对本任务写集。
- 只认证据：提交号 + 命令 + 退出码 + 文件清单。
- `accept` 前看清：任务是否 `已完成` 的全部验收项；`needsHuman` 必须人工点头。
- 驳回要写"重做条件"，不要只说"不行"。

## 7. 冲突与仲裁

先按 `references/conflict.md` 判断层次：

1. **写集重叠**：默认不能并行；按 依赖 → 优先级 → 认领时间 排。
2. **租约冲突**：等释放/过期；不要抢写。
3. **集成冲突**：`integrate` 会 abort + 生成 `ARB-###`；按条款裁决，默认"后到者改"。
4. **语义冲突/范围争议**：管理层 `arbitrate`，必要时升级用户（`等人`），不做静默取舍。

```bash
node .team/tools/team.mjs arbitrate --task T-001 --issue "..."
node .team/tools/team.mjs arbitrate --task T-001 --decide \
  --decision "按条款 5：T-002 rebase 并适配" --result 进行中
```

裁决必须引用 `PROTOCOL.md` 第 5 节条款号；未决定前双方不得继续写重叠路径。

## 8. 需求变更 / 架构优化（最小改动）

用户加需求、改架构时，**先 CR，后动任务**：

```bash
node .team/tools/team.mjs cr new --title "..." --need "..." --touches "src/core/**;src/shared/**"
node .team/tools/team.mjs cr impact --id CR-001
node .team/tools/team.mjs cr apply --id CR-001 --mode additive|modify|structural --tasks T-001,T-002
```

- **additive**：新增任务；现有任务零改动；接口只增不改。
- **modify**：给受影响任务追加 addendum，重跑该任务门禁。
- **structural**：必须 `--adr ADR-001`；冻结受影响任务；契约 v2 + adapter + 迁移任务；先打 `git tag pre-CR-001`。
- 重排只碰受影响任务；其余任务的分支、租约、状态**保持不动**。
- 新增任务：`task add --cr CR-001 ...`，再按 §4 派单。

管理层的架构优化会话：读 `ARCHITECTURE.md` + 最近 ADR/CR + `doctor` → 出 CR/ADR → 只重排受影响任务 → 公告栏通知。

## 9. 日常节奏与收尾

- 每轮开始：`status` + `bulletin` + `doctor`。
- 派单前：确认任务书写集、依赖、验收命令；确认没有写集重叠。
- 每轮结束：公告栏更新；子会话 id 记录；未完成项写清"卡在哪、下一步谁做"。
- 里程碑：把 `team/integration` 合回基线前，跑全量门禁；提交 `.team/` 规格与 `BULLETIN.md`。
- 交付：`accept` 后 `clean T-00x --delete-branch`（可选）清理工作树。

## 10. 命令速查

```text
init / doctor / status / bulletin / note
task add|list|show
dispatch / link / handoff
claim / renew / release / report / submit
integrate / accept / reject / reopen / close / clean
cr new|impact|apply
arbitrate
```

退出码：`0` 成功；`2` 用法/状态；`3` 冲突/越权；`4` 门禁/合并失败。

## 11. 硬规则（违反任何一条就停下）

1. 管理层不写业务代码；执行者只写任务写集。
2. 不改 `.team/` 控制面；不改别人的任务；不删公告栏行。
3. 先 `claim` 再干活；写集冲突未裁决前不写重叠路径。
4. 状态/证据/交接只认 CLI 与公告栏，不认对话记忆。
5. 需要人工验收的，不许自勾完成。
6. 范围/优先级/结构变更走 CR；执行者不自行扩范围。
7. 门禁失败不许改验收命令绕过。
8. 合并冲突不静默解；先 abort，再 ARB。

## 12. 参考文件

本技能目录（源 `lab/skills/project-team/`，部署 `~/.dsh/skills/project-team/`）下：

- `references/intake.md`：需求深拆清单与提问法
- `references/decompose.md`：模块/契约/任务颗粒度/并行规划
- `references/dispatch.md`：`subagent` 派单配方与续聊/返工/回收
- `references/conflict.md`：三层防冲突、条款、仲裁记录、常见场景
- `references/change.md`：CR 三级、影响分析、迁移顺序、回滚
- `references/acceptance.md`：证据标准、门禁、人工验收、收尾
- `templates/`：协议、任务书、CR、ADR、ARB、会话简报模板
- `scripts/team.mjs`：自包含 CLI（init 时复制进 `.team/tools/`）
