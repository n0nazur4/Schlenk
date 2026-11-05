# project-team-pm

跨工具**项目管理控制面**（Phase A）：`.team/` 看板状态机 + 路径租约 + 合入队列 + `team` CLI。

- 三层指挥链：赞助人 → 项目经理(L1) → 能力线(L2) → 执行(L3)
- `team status --json`：ai-pet 只读契约 v1（`schemaVersion: 1`）
- 先 DSH；**不做** Cursor 适配；**不改** ai-pet 产品代码

## 要求

Node ≥ 20，零第三方依赖。

## 快速

```bash
# 空 git 仓
mkdir demo && cd demo && git init && echo "# d" > README.md && git add . && git commit -m init

node /path/to/project-team-pm/bin/team.mjs init --gate "node --version"
node .team/tools/team.mjs status
node .team/tools/team.mjs status --json
node .team/tools/team.mjs doctor
```

## 布局

```text
bin/team.mjs           CLI 入口
skill/                 操作手册 + scripts + tests
adapters/dsh/          DSH 安装路径（INSTALL.md）
docs/                  协议说明
```

v1 实现归档在分支/标签 `archive/v1-2026-11-05`。

## 测试

```bash
npm test
```
