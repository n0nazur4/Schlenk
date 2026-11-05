# project-team-pm

跨工具**项目管理控制面**：与具体 AI IDE / Agent 宿主解耦。  
技能是操作手册；真相在产品仓的 `.team/` + `team.mjs`；可选本地 Manager 守护只做事件队列。

> 产品试验场（如 ai-pet 桌宠）≠ 本控制面。本仓是愿景本体。

## 仓库布局

```text
bin/team.mjs              CLI 入口（转到 skill/scripts）
skill/                    可被各宿主引用的技能包（原 dsh lab project-team）
services/manager-daemon   文件事件 + 派单/决策队列骨架（不自动决策）
adapters/                 generic / cursor / codex / claude-code / zcode / dsh
docs/                     协议加深与架构说明
examples/                 adopt / 双任务演示脚本
```

需要 **Node ≥ 20**，无第三方依赖。

## 快速：空仓 adopt

```bash
# 0) 准备一个空 git 仓（至少一个提交）
mkdir demo-app && cd demo-app
git init && echo "# demo" > README.md && git add README.md && git commit -m "init"

# 1) 用本仓 CLI 接入（把路径换成你的 project-team-pm）
node D:/01_Projects/Active/project-team-pm/bin/team.mjs init --base main --gate "node -e \"process.exit(0)\""

# 2) 填章程与架构（可先最小）
#    编辑 .team/CHARTER.md / ARCHITECTURE.md / OWNERSHIP.json

# 3) 提交控制面
git add .team AGENTS.md .gitignore
git commit -m "chore(team): bootstrap control plane"
```

## 演示：Manager 决策 + 两个并行任务

假设已 `init` 且 ARCHITECTURE 里有模块 `m-docs`（写集 `docs/**`），或用下方 example 脚本自动搭：

```bash
node D:/01_Projects/Active/project-team-pm/examples/demo-adopt.mjs
# 脚本会：建临时仓 → init → 两个不重叠写集任务 → commit → dispatch 两次 → 打印 worktree
```

手动版：

```bash
node .team/tools/team.mjs task add \
  --id T-001 --title "写模块 A 说明" --module m-docs \
  --write "docs/a.md" --verify "node -e \"process.exit(0)\""

node .team/tools/team.mjs task add \
  --id T-002 --title "写模块 B 说明" --module m-docs \
  --write "docs/b.md" --verify "node -e \"process.exit(0)\""

git add .team && git commit -m "team: add T-001 T-002"

node .team/tools/team.mjs dispatch --id T-001
node .team/tools/team.mjs dispatch --id T-002
# 用两次输出的 cwd + .team/local/sessions/T-00x.md 开两个执行会话
```

**Manager 如何决策**

1. 开 Manager 会话，读 `.team/MANAGER.md`，跑 `status` / `doctor`。
2. 执行者有全局疑问时，**只写** `.team/DECISIONS.md`（不直接问用户选项）。
3. Manager 填「决定 / 理由 / 决策者」，再让执行者继续；破坏性操作保持「等人」。
4. 可选：`node services/manager-daemon.mjs start --cwd <产品仓>`  
   → 监视 DECISIONS / board，写入 `.team/local/manager-notify.md` 与 `local/queue/`。  
   **daemon 不替你做决定。**

## 宿主适配

```bash
node adapters/_install.mjs --host cursor --repo <产品仓>
node adapters/_install.mjs --host codex --repo <产品仓>
node adapters/_install.mjs --host claude-code --repo <产品仓>
node adapters/_install.mjs --host zcode --repo <产品仓>
node adapters/_install.mjs --host dsh --repo <产品仓>
```

说明见 [`adapters/README.md`](adapters/README.md)。

## 跨宿主外包（engagement）

```bash
node examples/demo-engage.mjs   # new→out→start→deliver→accept --integrate + managerd
# 或在已 init 产品仓：
# node .team/tools/team.mjs engage new --title "..." --to codex --from cursor --task T-001
# node .team/tools/team.mjs engage out --id E-001 --dry-run
```

详见 `docs/engagement.md`。

## 测试

```bash
npm test
```

## 与 dsh lab 的关系

源技能自 `dsh/lab/skills/project-team` 迁出；lab 目录可保留副本或改 junction 指向本仓 `skill/`。  
产品仓（ai-pet 等）后续把文档/技能路径改指本仓即可，不必立刻改业务代码。

## 许可

MIT

## 挂远端（默认不 push）

本仓默认仅本地 commit。需要远端时：

`ash
cd D:/01_Projects/Active/project-team-pm
git remote add origin <your-git-url>
git push -u origin main   # 仅在你明确要求时执行
`

ai-pet / 产品仓同样：控制面协议规定不自动 push。

