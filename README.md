# project-team-pm

跨工具项目管理控制面（**Phase A**）。

```text
src/board.mjs          嵌套看板 parentId + L1/L2/L3
src/lease.mjs          路径租约 TTL
src/gate.mjs           合入队列 + 门禁
src/status-json.mjs    team status --json (schemaVersion 1)
src/engage-schema.mjs  外包 stub
bin/team.mjs           → skill/scripts/team.mjs
```

```bash
node bin/team.mjs init
node bin/team.mjs plan "做一个 demo"
node bin/team.mjs status --json
npm test
```

归档：`archive/v1-2026-11-05`。工作分支：`cursor/phase-a-control-plane-0be5`。
