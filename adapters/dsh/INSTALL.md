# DSH 安装（Phase B）

## 一键 junction

```powershell
powershell -ExecutionPolicy Bypass -File D:\01_Projects\Active\project-team-pm\adapters\dsh\install-dsh.ps1
```

等价：

```powershell
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host dsh --skill
```

期望：`%USERPROFILE%\.dsh\skills\project-team` → `project-team-pm\skill`

## 会话命名与降级

- 契约见 skill `SKILL.md`
- CLI 在 `init`/`plan`/`add` 后写 `.team/sessions.json`
- DSH 若能按标题开子会话：用 `sessions[].label`
- 若不能：决策者会话读 `sessions.json` 扇出/对齐，**勿让用户粘贴**

## 冒烟（无粘贴）

```powershell
powershell -ExecutionPolicy Bypass -File D:\01_Projects\Active\project-team-pm\scripts\smoke-fixture.ps1
```
