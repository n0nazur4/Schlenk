# DSH 安装（Phase A stub）

> 完整 skill 自举与命名会话树在 **Phase B**。本文件先留下安装路径，避免 Phase A 断档。

## 1. 部署 skill 到 DSH

```powershell
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host dsh --skill
```

期望：`%USERPROFILE%\.dsh\skills\project-team` → `project-team-pm/skill`（junction）。

## 2. 在产品仓初始化控制面

```powershell
cd <产品仓>
node D:\01_Projects\Active\project-team-pm\bin\team.mjs init --gate "npm test"
```

## 3. 可选：写入宿主 AGENTS 块

```powershell
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host dsh --repo <产品仓>
```

## 4. 冒烟

```powershell
node .team/tools/team.mjs status
node .team/tools/team.mjs status --json
node .team/tools/team.mjs doctor
```

## Phase B 将补

- 空仓 → 章程确认一次 → 左边 L1–L3 命名会话树
- 项目经理闭环跑通一小任务
- 禁止粘贴点窗开会话的默认路径
