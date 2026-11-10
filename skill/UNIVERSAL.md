# project-team 跨宿主行为契约

控制面由 `project-team-pm` 提供。目标仓的 `.team/` 保存协作状态，Agent 通过 `team` CLI 更新 Ticket、租约和外包状态。接手先执行 `team status --json`，按需读目标仓的 `.team/` 和任务简报。新目标仓尚未初始化时使用 `team init`。

- 每个会话只承担一种角色。Router 创建、分派 Ticket，接收 Worker 的报告。Worker 执行已分派的 Ticket 或 engage，按写集工作。
- Worker 用 `team ticket report` 报告进度和阻塞，需要赞助人决策时附上 `--attention`。Router 用 `team ticket ask-sponsor` 汇总后向赞助人提问。
- 修改文件前必须有覆盖写集的有效租约。普通 Ticket 使用 `team lease-acquire`，结束后使用 `team lease-release`。接包方核验已有的 engage 租约。缺失、过期或冲突时停写。默认串行，写集互斥才并行。
- 外包交接使用 `team engage`。桌宠负责展示通知和记录「已交回」回执，发包方通过 `team status --json` 消费回执，再经 `engage deliver` 和 `engage in --gate` 验收。

Slash 入口与最小命令卡见 [SKILL.md](SKILL.md)（name `pm`，触发 `/pm`）。Codex 接手流程见 [Codex 交接说明](../adapters/codex/README.md)。
