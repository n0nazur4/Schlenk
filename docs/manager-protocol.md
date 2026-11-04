# Manager 会话协议 + DECISIONS（加深版）

## 角色

| 角色 | 职责 |
|---|---|
| 用户 | 只定范围 / 预算 / 不可逆批准 |
| Manager | 拆派、验收、仲裁、写 DECISIONS；不写业务代码 |
| 执行者 | 单任务、单 worktree、单写集 |
| managerd | 监视文件、入队、写 notify；**从不**自动 `--decide` |

## 决策门（DECISIONS.md）

必须过门的动作（与 ai-pet 实践对齐，可按仓裁剪）：

1. 安装 / 卸载 / 静默安装 / 写注册表 / 改系统设置  
2. `taskkill` / 关闭用户正在用的 AI 客户端  
3. 删除用户数据、凭证、远程分支  
4. `git reset --hard` / `push --force` / 改写已推送历史  
5. 结构性契约变更、保护文件大批改  
6. 任何影响用户正在使用的实机的操作  

### 执行者流程

1. **停手**；不要 `ask_user_question` 绕过 Manager。  
2. 在 `DECISIONS.md` 追加一块：背景、选项、建议、影响、需要谁批。  
3. 状态标 `待决` / `等人`。  
4. Manager 写明「决定」后，按决定执行；默认选项仅在 Manager 授权后可用。

### Manager 流程

1. 读 notify / queue / `status`。  
2. 能判则判；不能判 → 升级用户（仍由 Manager 整理选项）。  
3. 记录决策者与时间；相关任务 `reject` / `reopen` / 继续。  
4. `managerd drain` 清已处理队列项。

## 事件模型（相对轮询）

优先顺序：

1. CLI 写 `local/events.jsonl`（dispatch/submit/integrate…）  
2. `fs.watch` + 短间隔兜底扫描 `DECISIONS.md` / `board.json`  
3. 显式 `managerd enqueue`

不采用「无事件瞎轮询 LLM」。daemon 只更新队列与通知板；LLM 仍在 Manager 会话里被唤醒时再读。

## 与 board 的关系

- 真相：`local/board.json`  
- 人读：`BULLETIN.md`（CLI 渲染）  
- 雷达：`local/manager-notify.md`（daemon 渲染）  
- 裁决原文：`DECISIONS.md` / `ARBITRATIONS/` / `DECISIONS/` ADR  
