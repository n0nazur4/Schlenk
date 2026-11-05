# Phase B smoke: empty fixture → init → plan → confirm → claim → submit (CLI only, no paste)
$ErrorActionPreference = "Stop"
$Pm = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Cli = Join-Path $Pm "skill\scripts\team.mjs"
$Check = Join-Path $Pm "scripts\smoke-check-status.mjs"
$fixture = Join-Path $env:TEMP ("pt-b-smoke-" + [guid]::NewGuid().ToString("n").Substring(0, 8))
New-Item -ItemType Directory -Path $fixture | Out-Null
Push-Location $fixture
try {
  git init -q
  Set-Content -Path README.md -Value "# fixture`n" -Encoding utf8
  git add README.md
  git -c user.email=t@t -c user.name=t commit -qm init

  function team {
    param([Parameter(ValueFromRemainingArguments = $true)]$a)
    & node $Cli @a
    if ($LASTEXITCODE -ne 0) { throw "team failed: $($a -join ' ') (exit $LASTEXITCODE)" }
  }

  team init
  team plan "Phase B smoke goal"
  if (-not (Test-Path .team\sessions.json)) { throw "sessions.json missing after plan" }
  team confirm
  team add --id ex-readme --title "readme-line" --role L3_executor --parent ws-select --write README.md
  team claim --node ex-readme --paths README.md
  Add-Content -Path README.md -Value "fixture ok`n" -Encoding utf8
  team submit --node ex-readme --gate "node -e `"process.exit(0)`""
  & node $Check $Cli
  if ($LASTEXITCODE -ne 0) { throw "status json check failed" }
  Write-Host "fixture=$fixture"
} finally {
  Pop-Location
}
