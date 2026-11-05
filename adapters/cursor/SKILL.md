---
name: project-team
description: 跨工具项目管理（Cursor 薄适配）。自举 init/plan/status/run；看板+租约+合入。Use when 新建工程、开工、plan、status、team run。
---

# project-team · Cursor

你在 Cursor 里只当赞助人的执行面；真相在产品仓 `.team/`。

## 自举

```bash
node <pm>/bin/team.mjs init
node <pm>/bin/team.mjs plan "目标"
node <pm>/bin/team.mjs confirm          # 等人一次
node <pm>/bin/team.mjs status
node <pm>/bin/team.mjs status --json
node <pm>/bin/team.mjs run --once       # claim + 工作提示
```

`<pm>` = `project-team-pm` 仓库根（本机常见 `D:/01_Projects/Active/project-team-pm`）。

## 约束

- 写文件前必须有租约（`claim` / `run` / `parallel arrange`）
- 只有决策者会话汇总问赞助人
- 不要求 Cursor IDE 深集成；分会话靠 Agent 工作区 + `SESSIONS.md` / `prompts/`
- 并行：`team parallel arrange`（租约证明）

## 安装

见 `INSTALL.md` · `install-cursor.ps1`
