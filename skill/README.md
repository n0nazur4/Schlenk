# pm skill（`/pm`）

> 跨工具控制面：Ticket Router 主路径；board 为组织/租约底盘；外包走 engage + ai-pet 转接。

**入口：** Cursor、Claude、DSH、Zcode 说 `/pm`。Codex CLI 说 `$pm`，桌面输入框选 `@pm`（斜杠菜单没有 `/pm`）。**默认角色=Router**：禁止亲自实现，必须 `ticket dispatch` 开命名 Worker。操作卡见 [SKILL.md](SKILL.md)；完整契约见 [UNIVERSAL.md](UNIVERSAL.md)。桌面显示名在 `agents/openai.yaml`。

**控制面独立仓：** GitHub `akane-503/project-team-pm`（本目录即该仓的 `skill/`，安装名 `pm`）。  
跨工具适配、Manager 守护见仓根 `README.md` / `adapters/` / `services/`。

## 安装（推荐）

```bash
npm run install:pm
# 等价：node adapters/_install.mjs --skill pm
```

把本目录 junction/symlink 到宿主 skills 路径（文件夹名 `pm`）：Cursor `~/.cursor/skills/pm`、Codex `~/.codex/skills/pm`、DSH `~/.dsh/skills/pm` 等。通用做法：链到该工具自己的 skills 目录即可。

## 主路径与外包纪律（必读）

1. **对外主推 Ticket**：`ticket dispatch`（create+assign+物化 Worker）或 `create → assign → report → ask-sponsor`；board `claim/submit` 保留但不双主。`$pm`/`/pm` 会话是 Router，禁令见 UNIVERSAL。
2. **开窗诚实命名**：`sessions open` / dispatch = **工作包/物化**。Worker 包保持短：不要读 UNIVERSAL.md / SKILL.md，不要 fork，不要复制父转录。Codex 的 `spawn_agent` 必须带 `fork_turns: "none"` 和管理员选定的 worker `model`。Zcode 用 Agent 工具的 prompt（`executeTurn`）和 `pm-worker`，不要 fork，不要退回 general-purpose。没选执行模型就不要派工。Cursor / DSH / Claude 用同一份短包。Codex/ChatGPT/Zcode 不能真开窗时必须提示「请新开 Worker 会话粘贴」。
3. **派工默认后台优先**：`--mode auto` 按 `subagent → headless → manual` 选，默认不打开可见窗口或终端。`hosts.json` 顶层 `routerHost` 声明 `nativeSubagent: true` 且额度可用时走原生子智能体；否则后台 CLI；只有在没有可后台宿主时才 `manual` 提示人工新开会话。旧开窗行为只在显式 `--spawn` 时保留；`sessions open` 仍是工作包/物化，不承诺已创建 DSH 子会话。Codex 经 `codex exec` 后台执行，不需要专用窗口。
4. **外包协调**：
   - 派工：`engage out --live`（HANDOFF 带 host / engageId / BRIEF / takeover）
   - 交回：`handoff in --live --repo .` 或 `engage returned` → 再 `deliver` / `in`
   - 要赞助人拍板时：**Router 汇总后** `ticket ask-sponsor`；接包方与 L3 **禁止直聊赞助人**
5. **桌宠边界**：只转接 IPC + 读 `status --json`；不写看板、不做第二套 PM。

## 派工执行模式（`--mode`）

`ticket dispatch`、`modules dispatch`、`ticket relaunch`、`ticket reroute` 统一支持 `--mode auto|subagent|headless|manual`，默认 `auto`。

```bash
team modules dispatch --mode auto
team ticket dispatch --title "..." --mode headless --router-host dsh --dry-run
```

- 配置在 `.team/hosts.json`：顶层 `routerHost`（默认空，不自动假设宿主）与每个宿主的 `nativeSubagent`（默认 `false`）。旧文件无需迁移。
- `routerHost` 宿主声明 `nativeSubagent: true` 且额度/并发允许时，`auto` 选 subagent：只建工作树、brief JSON、提示词；返回值 `subagent: { promptFile, prompt, cwd, briefFile, workerId, ticketId }` 供 Router 用原生子智能体工具启动。
- 否则选 headless：只考虑有 `headless` 模板或 `DEFAULT_HEADLESS` 默认命令的宿主，后台启动；失败按排名顺延。
- 没有可后台宿主才 manual，`humanNext` 写明降级原因。
- `--dry-run` 不落盘、不建工作树、不启动进程；默认不开窗，只有 `--spawn` 保留旧开窗行为。

### 指定模型（`--model`）

`hosts.<id>.models[]` 给每个宿主配可选模型（`id`、`label`、可选 `provider` / `tier` / `tags` / `context` / `inPrice` / `outPrice`，没写的沿用宿主默认值）：

```bash
team hosts --task "修复配置脚本"                               # 每个宿主的可选模型及额度
team ticket dispatch --title "..." --mode headless --model glm-5 --dry-run
```

- `--model <id>` 优先于 `--tier`，只在提供该模型的宿主里选；不指定时按难度分档在各宿主的 `models` 里挑。
- 模型带 `provider` 时额度按该渠道快照判断，耗尽的模型不选。
- 后台启动：模板 `{model}` 占位、`models[].args` 追加参数、`models[].headless` 覆盖整条命令。Zcode、DSH 的 CLI 没有模型参数，见 [routing.md](references/routing.md) 的对照表。
- 凭证与工单记录实际模型；subagent 返回值带模型，但能否给子智能体单独绑定模型取决于 Router 所在宿主。

## 为什么是"技能 + 项目内 CLI"

| 方案 | 问题 |
|---|---|
| 纯 md 流程 | 多个会话同时改一个状态文件会互相覆盖；状态不可机检 |
| DSH 插件 | 要改 profile、可能要重启/重建客户端；换机器不可移植 |
| **技能 + 自包含 CLI** | 技能只做操作手册；状态与校验在项目内 `team.mjs`；克隆即可自解释，换会话也能用 |

不依赖第三方包，不联网；Node ≥ 20。

## 安装（旧 Copy-Item 路径，仅作参考）

推荐改用仓根 `npm run install:pm`。若需手动：

```powershell
# 示例：把本 skill 目录链到 DSH（目录名 pm）
cmd /c mklink /J "$env:USERPROFILE\.dsh\skills\pm" "D:\01_Projects\Active\project-team-pm\skill"
```

技能在**新会话**启动时被扫描；当前会话不会热加载。

## 接入现有项目

现有仓库直接 `init` 即可；`.team/` 是增量目录，不改代码、不迁移文件。

```bash
cd <existing-repo>          # 要求 git 仓库、工作树干净、至少一个提交
node <技能目录>/scripts/team.mjs init --base main --gate "npm test"
```

- 默认用当前分支作基线；当前在 feature 分支时用 `--base main`。
- 测试/运行依赖很重（如 Electron 的 `node_modules`）时，加 `--link "node_modules"`：
  dispatch 会把控制面的 `node_modules` 以 junction/symlink 链进任务工作树，避免每个工作树 400MB+ 重装。
  **任务工作树里禁止 `npm install` / 升级依赖**；改依赖走 CR 或集成者。
- `init` 只新增 `.team/`、`AGENTS.md` 受管块、`.gitignore` 一行、集成分支与集成工作树；不 commit、不改业务代码。
- 接入后先做一个小任务（窄写集）验证 gate 和 worktree，再扩大并行度。

## 快速开始

```bash
# 在项目根目录（git 仓库，至少一个提交）
node <技能目录>/scripts/team.mjs init --gate "npm test"

# 填 .team/CHARTER.md、ARCHITECTURE.md、OWNERSHIP.json

node .team/tools/team.mjs task add \
  --id T-001 --title "core 缓存加 TTL" --module m-core \
  --write "src/core/cache.js;src/core/cache.test.js" \
  --verify "npm test -- core"

git add .team AGENTS.md .gitignore
git commit -m "chore(team): bootstrap"

node .team/tools/team.mjs ticket dispatch --title "core 缓存加 TTL" --goal "npm test -- core" --session "core 缓存"
# 新会话只用 .team/dsh-open/<worker>.md。不要把简报全文放进 subagent 的 prompt。
```

## 目录

```text
.team/
  PROTOCOL.md          协议（角色/状态机/写集/租约/仲裁条款/CR）
  CHARTER.md           需求深拆、非目标、验收
  ARCHITECTURE.md      模块、契约、所有权、工作树
  OWNERSHIP.json       机器可读：模块 glob / 保护文件
  BULLETIN.md          公告栏（CLI 渲染，勿手改）
  TASKS/T-00x.md       自包含任务书（提交后 dispatch）
  CONTRACTS/           接口契约（带版本）
  DECISIONS/           ADR
  CHANGES/             CR
  ARBITRATIONS/        ARB
  tools/team.mjs       项目内 CLI + 模板副本
  local/               本机状态（gitignore）：board.json/租约/会话简报/证据/事件
```

仓库同级：`<repo>.team-worktrees/{T-001,...,integration}`。

## 关键设计

**控制面不跟任务分支走。** `.team/` 固定在主工作树（由 git common dir 推导）；任务 worktree 里的 `.team/` 只是基线副本。执行者不能提交 `.team/**`，`submit` 会拒。这样公告栏/状态永远不会在分支合并时打架。

**一任务一 worktree。** 分支 `task/T-00x` 从基线拉出；集成在独立工作树 `merge --no-commit` → 门禁 → 成功才 commit。冲突立即 abort，不留半合并。裁决后由后到者 `git rebase team/integration`，解决冲突再 `submit`；`submit` 会以集成分支为基线，只校验本任务写集（`reopen` 用于已关闭任务返工）。

**写入域 + 租约。** 任务写集两两不重叠才并行；`claim` 加 TTL 租约；`submit` 用分支 diff 逐文件核对写集；保护文件按实际改动拒绝。租约是建议性的，挡不住编辑器，靠 `AGENTS.md` + 门禁兜底。

**公告栏是唯一交接渠道。** `.team/BULLETIN.md` 由 CLI 原子更新；一行一任务，证据可复核；`board.json` 是并发安全的真相。

**仲裁。** 条款固定（契约优先、租约持有者优先、后到者改、保护文件归集成者、无法判定升级用户）。冲突生成 `ARB-###`，未裁决前保持 `待仲裁`。

**需求变更。** CR 三级（additive / modify / structural）；影响分析只命中写集/模块/依赖；重排只动受影响任务；结构变更强制 ADR + 契约 v2 + adapter + 回滚点。

## 与现有方案的关系

- [obra/superpowers](https://github.com/obra/superpowers)：借鉴"先规格、任务驱动、子代理 + worktree + 验收门禁"；本项目补了文件级写权、租约、仲裁和变更重排。
- [agentlocks](https://www.npmjs.com/package/agentlocks)：借鉴 TTL 租约、owner-only、原子互斥、冲突给出下一步；本项目不装全局包，任务独占 worktree，不需要 git index 锁。
- [BMAD](https://recruit.group.gmo/engineer/jisedai/blog/the-bmad-method-a-framework-spec-oriented-ai-driven-development/)：借鉴分析/架构/项目管理分层；本项目只保留管理层/执行者/集成者。
- 本工作区 `lab/MANAGEMENT.md` / `BULLETIN.md`：沿用仲裁者/执行者/公告栏与状态机；新增文件级写权、租约、CR，且改为每项目一套。

## 已知限制

- 并行模式要求 git 仓库且至少一个提交；没有 git 不能开 worktree。
- 租约/写集校验是**建议性**的：脚本能事后拒绝，不能阻止直接写文件。
- 子会话不能再开子会话（`maxDepth=1`）；并行由管理层扇出，建议 ≤ 6。
- 子会话在会话列表里是父子关系，是否能在 GUI 直接点开取决于界面；需要人长期接手时用 `handoff` + 顶层会话。
- 门禁命令通过 shell 执行；受限沙箱下避免依赖管道捕获（脚本已用文件重定向）。
- 不做跨机器锁、不做权限/认证；同机单仓使用。

## 测试

```bash
cd lab/skills/project-team
node --test tests/team.test.mjs
```

覆盖：init 幂等、写集/模块校验、dispatch 工作树、错目录/错 token、写集越界、`.team` 保护、门禁失败、集成冲突 abort + ARB、rebase 后重提、needsHuman、reject、租约过期、CR 最小改动、公告栏/doctor、clean。

## 升级

**已有产品仓（legacy `.team/tools` + 新 PM）** — 非破坏双 CLI 升级（保留 D-024/D-025，不覆盖双看板）：

```bash
slk project-upgrade --repo <产品仓>
# status 歧义：node .team/tools/team.mjs status --pm|--local
# 回滚：slk project-upgrade --repo <产品仓> --rollback
```

**不要**把 `skill/scripts/team.mjs` 复制覆盖到 `.team/tools/team.mjs`。

仅刷新 legacy 自身模板（不会获得 `rules`）：

```bash
node .team/tools/team.legacy.mjs init --tools-only
# 未升级前仍是：node .team/tools/team.mjs init --tools-only
```

技能自身更新：改本仓 `skill/`，再 `npm run install:pm`（或重链到各宿主 `skills/pm`）。

## 相关文件

- `SKILL.md`：`/pm` 短操作卡（frontmatter name `pm`）
- `references/`：需求深拆、拆分、派单、冲突、变更、验收
- `templates/`：协议、任务书、CR、ADR、ARB、会话简报
- `scripts/team.mjs`：CLI（init 时复制到项目）
