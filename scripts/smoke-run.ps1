# Phase E: team run claim→hook→submit loop (fixture)
$ErrorActionPreference = "Stop"
$Pm = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Cli = Join-Path $Pm "skill\scripts\team.mjs"
$Check = Join-Path $Pm "scripts\smoke-check-run.mjs"
$fixture = Join-Path $env:TEMP ("pt-e-run-" + [guid]::NewGuid().ToString("n").Substring(0, 8))
New-Item -ItemType Directory -Path $fixture | Out-Null
Push-Location $fixture
try {
  git init -q
  Set-Content README.md "# run-smoke`n" -Encoding utf8
  New-Item -ItemType Directory -Path docs | Out-Null
  Set-Content docs\a.md "todo`n" -Encoding utf8
  git add .
  git -c user.email=t@t -c user.name=t commit -qm init

  $hookFile = Join-Path $fixture "hook-write.mjs"
  Set-Content $hookFile "import fs from 'node:fs';`nfs.writeFileSync('docs/a.md', 'done by run hook\n');`n" -Encoding utf8

  function team {
    param([Parameter(ValueFromRemainingArguments = $true)]$a)
    & node $Cli @a
    if ($LASTEXITCODE -ne 0) { throw "team failed: $($a -join ' ') exit=$LASTEXITCODE" }
  }

  team init
  team plan "run smoke"
  team confirm
  team add --id ex-run --title "改 docs" --role L3_executor --parent ws-select --write "docs/**"

  # --once: only advance the L3 task; do not auto-drain planning L2s
  $hookCmd = "node `"$hookFile`""
  team run --once --auto --hook $hookCmd --gate "node -e `"process.exit(0)`"" --json

  $tmp = Join-Path $env:TEMP "pt-e-run-status.json"
  & node -e "const {spawnSync}=require('child_process');const r=spawnSync(process.execPath,[process.argv[1],'status','--json'],{encoding:'utf8'});require('fs').writeFileSync(process.argv[2], r.stdout);" $Cli $tmp
  & node $Check $tmp (Join-Path $fixture "docs\a.md")
  if ($LASTEXITCODE -ne 0) { throw "run check failed" }
  if (-not (Test-Path .team\run\ex-run.md)) { throw "work hint missing" }
  Write-Host "SMOKE RUN OK fixture=$fixture"
} finally {
  Pop-Location
}
