# Install pm skill into ~/.cursor/skills via junction
$ErrorActionPreference = "Stop"
$Pm = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
& node (Join-Path $Pm "adapters\_install.mjs") --host cursor --skill pm
if ($LASTEXITCODE -ne 0) { throw "cursor skill install failed" }

$dest = Join-Path $env:USERPROFILE ".cursor\skills\pm"
Write-Host "Cursor skill at $dest (slash: /pm)"
Write-Host "Bootstrap: node $Pm\bin\team.mjs init | plan | status"
Write-Host "OK install-cursor"
