# Generic / CLI-only

不绑定任何 IDE。流程：

1. 产品仓 `init` 后，所有状态在 `.team/`。
2. 开一个「Manager」对话：粘贴 `.team/MANAGER.md` 开场词。
3. 对每个 `dispatch` 输出，再开一个「执行者」对话，cwd = 任务 worktree，prompt = `sessions/T-00x.md`。
4. 需要近实时提醒时启动 `managerd`；仍由 Manager 会话做决定。
