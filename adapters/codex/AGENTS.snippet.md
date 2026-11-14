## project-team-pm（Codex）

- 开工先读 `D:/01_Projects/Active/project-team-pm/skill/UNIVERSAL.md` 和同目录的 `SKILL.md`。在目标仓根运行 `team status --json`，核对 `repo.root`，按需读取该仓的 `.team/` 和任务简报。接手旧任务先核对现有 Ticket、Worker 和交付证据。
- **`$pm` / `/pm` 默认 = Router**：禁止亲自写业务、开仿真、逛淘宝。收到目标后跑 `team ticket dispatch --title … --session … --host codex`，把 PROMPT 交给**新开的命名 Worker 会话**；本会话只盯 `status` / `ask-sponsor`。
- 每个会话只当 Router 或被指派的 Worker。Worker 用 `team ticket report` 上报，需赞助人拍板时附 `--attention`，由 Router 用 `team ticket ask-sponsor` 汇总。
- 写文件前用 `team lease-acquire` 取得覆盖写集的租约，接外包时核验已有 engage 租约。缺租约、已过期或有冲突就停写。Ticket、租约和 engage 状态统一从保存 `.team/` 的仓根通过 `team` CLI 更新。
