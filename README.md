# project-team-pm

跨工具项目管理控制面。PM 会话负责收目标、派工、验收和协调交付。Worker 在任务工作树内执行，协作状态保存在目标项目的 `.team/`。

## 开始使用

需要 Node.js 20 或更高版本。运行 `npm run install:pm` 安装技能，或运行 `node adapters/_install.mjs --host codex --skill pm` 只安装到一个宿主。

- Codex CLI 输入 `$pm 接管这个项目：<目标或路径>`。
- Codex 桌面输入框选 `@pm`，再给出目标或路径。
- Cursor、Claude、DSH 和 Zcode 输入 `/pm 接管这个项目：<目标或路径>`。

新会话读取 [PM 技能](skill/SKILL.md)。在目标项目运行 `team status --brief` 查看项目进度和待处理事项。Agent 用 `team status --brief --json` 获取同一摘要，`team status` 和 `team status --json` 提供详情。没有全局 `team` 时，使用 `node <project-team-pm 路径>/bin/team.mjs`。

## 自动化与维护

- `team rules --json` 从 [PM 规则](skill/pm-rules.json) 读取工作流、汇报格式和聊天命名。命令无需初始化项目。
- `team --help` 查看控制面命令。宿主安装与能力见 [适配器说明](adapters/README.md)。
- [跨宿主契约](skill/UNIVERSAL.md)、[架构](docs/architecture.md)、[外部交接](docs/engagement.md) 和 [旧版控制面来源](docs/dual-source.md) 提供具体操作细节。
- `npm test` 运行测试。可用的冒烟测试见 [npm 命令](package.json)。
