# Phase E: team run claim→hook→submit loop (fixture)
$ErrorActionPreference = "Stop"
$Pm = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Cli = Join-Path $Pm "skill\scripts\team.mjs"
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

  function team {
    param([Parameter(ValueFromRemainingArguments = $true)]$a)
    & node $Cli @a
    if ($LASTEXITCODE -ne 0) { throw "team failed: $($a -join ' ') exit=$LASTEXITCODE" }
  }

  team init
  team plan "run smoke"
  team confirm
  team add --id ex-run --title "改 docs" --role L3_executor --parent ws-select --write "docs/**"

  $hook = 'node -e "require(''fs'').writeFileSync(''docs/a.md'',''done by run hook\n'');"'
  team run --auto --hook $hook --gate "node -e `"process.exit(0)`"" --json

  $status = & node $Cli status --json | ConvertFrom-Json
  $node = $status.org | Where-Object { $_.id -eq 'ex-run' }
  if (-not $node) { throw "ex-run missing from status" }
  if ($node.state -ne 'done') { throw "expected ex-run done, got $($node.state)" }
  if (-not (Test-Path .team\run\ex-run.md)) { throw "work hint missing" }
  $body = Get-Content docs\a.md -Raw
  if ($body -notmatch 'done by run hook') { throw "hook did not write" }
  Write-Host "SMOKE RUN OK fixture=$fixture"
} finally {
  Pop-Location
}
