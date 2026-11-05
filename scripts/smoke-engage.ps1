# Phase D: engage new → out → deliver → in (fixture; ai-pet handoff dry-run only)
$ErrorActionPreference = "Stop"
$Pm = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Cli = Join-Path $Pm "skill\scripts\team.mjs"
$fixture = Join-Path $env:TEMP ("pt-d-engage-" + [guid]::NewGuid().ToString("n").Substring(0, 8))
New-Item -ItemType Directory -Path $fixture | Out-Null
Push-Location $fixture
try {
  git init -q
  Set-Content README.md "# d`n" -Encoding utf8
  New-Item -ItemType Directory -Path vendor | Out-Null
  Set-Content vendor\x.js "module.exports=1`n" -Encoding utf8
  git add .
  git -c user.email=t@t -c user.name=t commit -qm init

  function team {
    param([Parameter(ValueFromRemainingArguments = $true)]$a)
    & node $Cli @a
    if ($LASTEXITCODE -ne 0) { throw "team failed: $($a -join ' ') exit=$LASTEXITCODE" }
  }

  team init
  team plan "engage smoke"
  team confirm
  team engage new --id E-001 --title "vendor slice" --host codex --write "vendor/**"
  team engage out --id E-001
  if (-not (Test-Path .team\engagements\E-001\BRIEF.md)) { throw "brief missing" }
  team engage deliver --id E-001
  team engage in --id E-001 --gate "node -e `"process.exit(0)`""

  $tmp = Join-Path $env:TEMP "pt-d-status.json"
  & node -e "const {spawnSync}=require('child_process');const r=spawnSync(process.execPath,[process.argv[1],'status','--json'],{encoding:'utf8'});require('fs').writeFileSync(process.argv[2], r.stdout);" $Cli $tmp
  & node -e "const j=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')); if(j.schemaVersion!==1) throw new Error('schema'); if(j.engagements[0].state!=='accepted') throw new Error(j.engagements[0].state); if(j.engagements[0].handoffVia!=='ai-pet') throw new Error('via'); console.log('SMOKE ENGAGE OK');" $tmp
  if ($LASTEXITCODE -ne 0) { throw "json check failed" }
  Write-Host "fixture=$fixture"
} finally {
  Pop-Location
}
