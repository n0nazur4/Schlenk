# Phase C: pintu takeover smoke — prefers real pintu (.team only); else fixture mimic
$ErrorActionPreference = "Stop"
$Pm = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Cli = Join-Path $Pm "skill\scripts\team.mjs"
$Check = Join-Path $Pm "scripts\smoke-check-pintu.mjs"
$Pintu = "D:\01_Projects\Active\pintu"

$target = $null
if (Test-Path $Pintu) {
  $target = $Pintu
  Write-Host "using real pintu: $target (control plane .team only)"
} else {
  $target = Join-Path $env:TEMP ("pt-c-pintu-" + [guid]::NewGuid().ToString("n").Substring(0, 8))
  New-Item -ItemType Directory -Path $target | Out-Null
  foreach ($p in @('Host\vision','Host\puzzle_device','Host\GantryControl','Host\docs','tools')) {
    New-Item -ItemType Directory -Path (Join-Path $target $p) -Force | Out-Null
  }
  git -C $target init -q
  Set-Content (Join-Path $target README.md) "# pintu-fixture`n"
  git -C $target add README.md
  git -C $target -c user.email=t@t -c user.name=t commit -qm init
  Write-Host "using fixture mimic: $target"
}

Push-Location $target
try {
  if (-not (Test-Path .team)) {
    & node $Cli init
    if ($LASTEXITCODE -ne 0) { throw "init failed" }
  }
  & node $Cli takeover pintu --goal "优化 pintu：按能力线切开并行推进"
  if ($LASTEXITCODE -ne 0) { throw "takeover failed" }
  if (-not (Test-Path .team\sessions.json)) { throw "sessions.json missing" }
  & node $Cli confirm
  if ($LASTEXITCODE -ne 0) { throw "confirm failed" }

  & node $Cli claim --node ws-vision --paths "Host/vision/**"
  if ($LASTEXITCODE -ne 0) { throw "vision claim failed" }
  & node $Cli claim --node ws-gantry --paths "Host/GantryControl/**"
  if ($LASTEXITCODE -ne 0) { throw "gantry claim failed (should be parallel)" }

  & node $Cli claim --node ws-solver --paths "Host/vision/overlap.js"
  if ($LASTEXITCODE -eq 0) { throw "expected overlap conflict" }
  Write-Host "overlap conflict OK (exit=$LASTEXITCODE)"

  $tmpJson = Join-Path $env:TEMP "pt-c-status.json"
  & node -e "const {spawnSync}=require('child_process');const r=spawnSync(process.execPath,[process.argv[1],'status','--json'],{encoding:'utf8'});require('fs').writeFileSync(process.argv[2], r.stdout);" $Cli $tmpJson
  & node $Check $tmpJson
  if ($LASTEXITCODE -ne 0) { throw "status check failed" }
  Write-Host "SMOKE PINTU OK target=$target"
} finally {
  Pop-Location
}
