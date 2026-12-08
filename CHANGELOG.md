# 发布记录

## 0.5.1 — 已有项目双 CLI 非破坏升级

- **`project-upgrade`**：把 legacy `.team/tools/team.mjs` 保存为 `team.legacy.mjs`（保留 D-024/D-025），安装按命令族桥接的入口；PM 族（`rules`/`ticket`/`modules`…）走 Schlenk，legacy 族（`task`/`bulletin`/`link`…）走旧 CLI。
- **`status` 歧义**：桥接入口要求 `--pm` 或 `--local`（`--board pm|local`）；不迁移、不覆盖双看板 JSON；支持幂等刷新与 `--rollback`。
- **安装入口**：`adapters/_install.mjs --upgrade --repo <仓>`；文档去掉「从 skill 复制覆盖 tools」的危险指引。

## 0.5.0 — 工单元数据契约与熔断/交接账本

- **Codex GPT 工单 host/model/session/parent 契约**：`status --json` 的 `workers[]` 暴露 `sessionLabel` / `sessionId` / `parentSessionId`（及 `parentSession` 别名）；结构化工单 brief 写入实际 `assignment.model`；`ticket report --session-id` / `--parent-session-id` 与 live 流解析写入 ledger，供桌宠读取方对齐真实父子会话。
- **电路熔断、认知交接账本、dormant wake、fanout、防篡改与遥测**：见主仓 v0.5 合并说明；发行包清单补入 `services/`。
- **不发布**：本条目只更新源码与 `package.json`/`files` 清单，不执行 npm publish。

## 0.4.0 — Schlenk（施兰克双排管升级版）

- **品牌升级为 Schlenk**：新增 `schlenk` / `slk` CLI 主入口与实验室概念子命令（`flasks` 反应瓶管理、`distill` 精馏合入、`siphon` 虹吸换届、`inbox` 回调收件箱），同时 100% 保留 `team` / `bin/team.mjs` 与 `status --json` 向后兼容 `ToolPerch`。
- **集中式 `.flasks` 反应瓶工作树与自动抽真空 GC**：统一 `.wt` 与 `.team-worktrees` 到集中式 `.flasks/<项目名>/<反应瓶ID>`（`Active\` 下项目自动收纳至上层 `.flasks\`），支持主仓溯源防套娃、纯 ASCII 分支/目录名，以及 `git land`（`distill`）合入后自动卸载干净工作树与 `flasks prune` 存量清理。
- **`.team/` 跨进程原子文件锁（`store-lock`）**：为 `tickets.json`、`leases.json`、`decisions.json`、`ask-sponsor.json`、`inbox.json` 提供排他锁、死锁自动破除与 `.tmp` 原子替换，消除多 Worker 并发回写覆盖竞态。
- **防冲刷审批屏障与回调攒批队列（`inbox`）**：存在未决赞助人审批时自动激活屏障锁死置顶项，同工单多次回写原位合并，空闲或解除屏障后通过 `inbox drain` 单批消费。
- **进程级看门狗与实时心跳流（`live-workers.json`）**：后台包装器旁路解析 JSONL / stream-json / 文本流维护实时阶段与 Token 心跳，毫秒级 PID 存活探测替代慢速全进程扫描，并在 Worker 崩溃或漏报退出时自动补写兜底报告。
- **三维路由硬门禁与 Antigravity 宿主接入**：新增 `canRun=false` 命令任务一票否决、`routerHost` 15% 保底额度水位、60 分钟内临期额度套利加权，以及 `antigravity` 宿主适配器。

## 0.3.1

- 将 PM 命令行和 `pm` 技能作为可独立安装的 GitHub 发行包分发。
- 提供 Node.js 20+ 安装说明和供 ToolPerch 使用的外部 CLI 配置。
- 技能链接和项目接入说明使用真实安装路径，保留已有的普通技能目录。
- 保留任务、路径租约、交接和 `status --json` 接口。
