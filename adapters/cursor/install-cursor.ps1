# Install project-team skill into ~/.cursor/skills via junction
$ErrorActionPreference = "Stop"
$Pm = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
# Prefer adapters/cursor/SKILL.md wrapper + shared skill scripts via _install
& node (Join-Path $Pm "adapters\_install.mjs") --host cursor --skill
if ($LASTEXITCODE -ne 0) { throw "cursor skill install failed" }

# Also drop a thin pointer next to the junction for Cursor-specific INSTALL
$dest = Join-Path $env:USERPROFILE ".cursor\skills\project-team"
Write-Host "Cursor skill at $dest"
Write-Host "Bootstrap: node $Pm\bin\team.mjs init | plan | status"
Write-Host "OK install-cursor"
