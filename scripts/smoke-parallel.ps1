# Phase E: parallel arrange + lease proof (fixture)
$ErrorActionPreference = "Stop"
$Pm = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Cli = Join-Path $Pm "skill\scripts\team.mjs"
$Check = Join-Path $Pm "scripts\smoke-check-parallel.mjs"
$fixture = Join-Path $env:TEMP ("pt-e-par-" + [guid]::NewGuid().ToString("n").Substring(0, 8))
New-Item -ItemType Directory -Path $fixture | Out-Null
Push-Location $fixture
try {
  git init -q
  foreach ($p in @('mod-a','mod-b','mod-c')) {
    New-Item -ItemType Directory -Path $p | Out-Null
    Set-Content (Join-Path $p "x.js") "1`n" -Encoding utf8
  }
  Set-Content README.md "# parallel`n" -Encoding utf8
  git add .
  git -c user.email=t@t -c user.name=t commit -qm init

  function team {
    param([Parameter(ValueFromRemainingArguments = $true)]$a)
    & node $Cli @a
    if ($LASTEXITCODE -ne 0) { throw "team failed: $($a -join ' ') exit=$LASTEXITCODE" }
  }

  team init
  team plan "parallel smoke"
  team confirm
  team add --id ex-a --title "A" --role L3_executor --parent ws-select --write "mod-a/**"
  team add --id ex-b --title "B" --role L3_executor --parent ws-req --write "mod-b/**"
  team add --id ex-c --title "C" --role L3_executor --parent ws-sched --write "mod-a/**"

  $base = Join-Path $fixture "_wt"
  & node $Cli parallel arrange --base $base --nodes "ex-a,ex-b,ex-c"
  if ($LASTEXITCODE -ne 0) { throw "arrange failed" }
  & node $Check (Join-Path $fixture ".team\parallel\proof.json") $base
  if ($LASTEXITCODE -ne 0) { throw "parallel check failed" }
  Write-Host "SMOKE PARALLEL OK fixture=$fixture"
} finally {
  Pop-Location
}
