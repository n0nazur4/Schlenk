# Install project-team skill into DeepSeek Harness (Windows)
param(
  [string]$Repo = "D:\01_Projects\Active\project-team-pm",
  [string]$SkillLink = "$env:USERPROFILE\.dsh\skills\project-team"
)
$ErrorActionPreference = "Stop"
$target = Join-Path $Repo "skill"
if (-not (Test-Path $target)) { throw "skill dir missing: $target" }
$skillsParent = Split-Path $SkillLink -Parent
New-Item -ItemType Directory -Force -Path $skillsParent | Out-Null
if (Test-Path $SkillLink) {
  cmd /c rmdir "$SkillLink" 2>$null
  Remove-Item $SkillLink -Force -Recurse -ErrorAction SilentlyContinue
}
cmd /c mklink /J "$SkillLink" "$target"
if ($LASTEXITCODE -ne 0) { throw "mklink failed" }
Write-Host "OK junction: $SkillLink -> $target"
& node (Join-Path $target "scripts\team.mjs") --help
