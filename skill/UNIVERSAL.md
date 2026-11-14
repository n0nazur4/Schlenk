# project-team 跨宿主行为契约

控制面由 `project-team-pm` 提供。目标仓的 `.team/` 保存协作状态，Agent 通过 `team` CLI 更新 Ticket、租约和外包状态。接手先执行 `team status --json`，按需读目标仓的 `.team/` 和任务简报。新目标仓尚未初始化时使用 `team init`。

## 默认角色：Router

用户触发 **`$pm` / `/pm` /「接管项目」** 时，**本会话默认是 Router（L1）**，不是执行工。除非 Ticket 已明确 assign 给本会话且 session 标签不是决策者/Router，否则禁止切换成 Worker 自己干。

### Router 禁令清单（硬）

收到目标后 **禁止亲自**：

- 写业务/产品代码或业务文件（含改 `src/`、配置落地、仿真脚本实现）
- 打开或操作仿真环境、浏览器购物/淘宝采购、比价下单
- 声称「我先实现 / 我去淘宝 / 我跑仿真」并在本会话动手
- 跳过 Ticket，直接当唯一执行者把目标做完

Router **只允许**：init/plan/confirm、建 Ticket、派工（`ticket dispatch` / `sessions open` / `run --spawn` / host adapter）、读 `status`、汇总 `ask-sponsor`、批租约与合入。

### 收到目标后的唯一流程

```text
team init（如无 .team）
→ team plan / confirm（新工程需要时）
→ team ticket dispatch --title "…" --goal "…" --session "命名Worker" --host <宿主>
   （等价：create → assign → 物化 PROMPT → 开窗或 handoff takeover）
→ 只盯 team status --json 与 team ticket ask-sponsor
```

一键派工：

```bash
team ticket dispatch --title "淘宝选型" --goal "…" --session "淘宝选型" --host chatgpt
# 或 --host codex|zcode|cursor|dsh
```

- **Cursor / DSH**：尽量 `sessions open` / spawn 命名窗口。
- **Codex / ChatGPT / Zcode**：至少物化 `.team/dsh-open/<worker>.md`（PROMPT）+ 写 takeover 到 `~/.handoff` 与 `.team/handoff/`；若宿主不能真开窗，必须明确告诉赞助人：**请新开 Worker 会话粘贴 PROMPT**。  
- Router 会话在派工后 **停止实现**；实现只发生在命名 Worker 会话。

## 角色与报告

- 每个会话只承担一种角色。Router 创建、分派 Ticket，接收 Worker 的报告。Worker 执行已分派的 Ticket 或 engage，按写集工作。
- Worker 用 `team ticket report` 报告进度和阻塞，需要赞助人决策时附上 `--attention`。Router 用 `team ticket ask-sponsor` 汇总后向赞助人提问。
- 修改文件前必须有覆盖写集的有效租约。普通 Ticket 使用 `team lease-acquire`，结束后使用 `team lease-release`。接包方核验已有的 engage 租约。缺失、过期或冲突时停写。默认串行，写集互斥才并行。
- 外包交接使用 `team engage`。桌宠负责展示通知和记录「已交回」回执，发包方通过 `team status --json` 消费回执，再经 `engage deliver` 和 `engage in --gate` 验收。

Slash 入口与最小命令卡见 [SKILL.md](SKILL.md)（name `pm`，触发 `/pm` / `$pm`）。Codex 接手流程见 [Codex 交接说明](../adapters/codex/README.md)。
