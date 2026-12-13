# 安装与工具配置

[返回首页](../README.md) · [命令行实战](walkthrough.md) · [执行环境与并发](worker-validation.md)

**环境要求**为 Node.js 20+、npm 和 Git。选择下面任意一种方式安装命令行。使用 `pm` 技能时，还需安装并登录对应的编程工具。

## 从主分支安装

```powershell
git clone https://github.com/n0nazur4/Schlenk.git
cd Schlenk
npm install --global .
node adapters/_install.mjs --host codex --skill pm
```

安装后可以运行 `slk` 或 `schlenk`。最后一行把技能链接到本地源码，请保留这个目录。 只用命令行可以跳过最后一步。安装后用 `slk --help` 检查命令是否可用。

## 从发行包安装

在 [Releases](https://github.com/n0nazur4/Schlenk/releases) 下载同一版本的压缩包和 `SHA256SUMS.txt`。以下以 `v0.5.1` 为例，在下载目录核对两处 SHA-256 值。

```powershell
Get-FileHash .\schlenk-0.5.1.tgz -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

确认一致后安装。

```powershell
npm install --global .\schlenk-0.5.1.tgz
node "$(npm root -g)/schlenk/adapters/_install.mjs" --host codex --skill pm
```

本文示例以 `main` 为准。`v0.5.1` 发布后，主分支更新了模块读写范围、限流处理和合入检查。要使用这些改动，请按上方的源码安装步骤操作。

## 选择编程工具

把安装命令中的 `codex` 替换为对应的 `--host` 值。在 Schlenk 源码目录运行 `npm run install:pm` 可一次为所有支持的工具创建技能链接。

| 编程工具 | 安装参数与技能目录 |
| --- | --- |
| [Codex](../adapters/codex/README.md) | `--host codex`<br>`~/.codex/skills/pm` |
| [Cursor](../adapters/cursor/README.md) | `--host cursor`<br>`~/.cursor/skills/pm` |
| [Claude Code](../adapters/claude-code/README.md) | `--host claude-code`<br>`~/.claude/skills/pm` |
| [Antigravity](../adapters/antigravity/README.md) | `--host antigravity`<br>`~/.agents/skills/pm` |
| [Zcode](../adapters/zcode/README.md) | `--host zcode`<br>`~/.zcode/skills/pm` |
| [DSH](../adapters/dsh/README.md) | `--host dsh`<br>`~/.dsh/skills/pm` |

技能让主会话知道如何管理任务。要在后台执行任务，还需安装相应工具、完成登录并[配置执行环境](worker-validation.md)。

## 验证安装

用 `slk --help` 查看子命令，在目标仓库新开会话，确认能找到 `pm`。如需在已有项目中保留旧的 `team` 命令，参见[兼容入口说明](dual-source.md)。
