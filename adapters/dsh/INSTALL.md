# DSH 安装（Phase A）

## Skill junction

```powershell
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host dsh --skill
```

或手动：

```bat
mklink /J "%USERPROFILE%\.dsh\skills\project-team" "D:\01_Projects\Active\project-team-pm\skill"
```

## 产品仓冒烟

```powershell
cd <产品仓>
node D:\01_Projects\Active\project-team-pm\bin\team.mjs init
node D:\01_Projects\Active\project-team-pm\bin\team.mjs plan "目标"
node D:\01_Projects\Active\project-team-pm\bin\team.mjs status --json
```

装好后对 DSH 说：「用 project-team 接管并做 &lt;目标&gt;」。Agent 应自行 `init`/`plan`，不要让用户粘贴。

完整命名会话树接线见 Phase B。
