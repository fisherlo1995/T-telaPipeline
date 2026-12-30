param(
  [Parameter(Mandatory=$true)][string]$Branch,
  [string]$Stage = 'second',
  [string]$Codes = ''
)
$ErrorActionPreference = 'Continue'
$scripts = 'D:\Los-TELA-WebUI-Windows\skills\T-telaPipeline\scripts'
$log = Join-Path $Branch "T-007\evidence-$Stage.log"
$q = Get-Content (Join-Path $Branch 'T-007\shotQueue.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$items = $q.items
if ($Codes) {
  $want = $Codes.Split(',') | ForEach-Object { $_.Trim() }
  $items = $items | Where-Object { $want -contains $_.code }
}
foreach ($it in $items) {
  $clip = $it.stages.$Stage.file
  if (-not $clip -or -not (Test-Path -LiteralPath $clip)) { "SKIP $($it.code) 無片" | Add-Content $log -Encoding UTF8; continue }
  $out = Join-Path $Branch "T-008\shots\$($it.code)_$Stage"
  $man = Join-Path $out 'auditManifest.json'
  if ((Test-Path -LiteralPath $man) -and ((Get-Item -LiteralPath $man).LastWriteTime -ge (Get-Item -LiteralPath $clip).LastWriteTime)) {
    "OK   $($it.code) 證據已新" | Add-Content $log -Encoding UTF8; continue
  }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  Push-Location $scripts
  & py -3 prepareAudit.py --video $clip --folder $Branch --projectDir $Branch --output $out --asr --asrModel small *> (Join-Path $Branch "T-008\shots\..\evidence-$($it.code)_$Stage.out.log")
  $code = $LASTEXITCODE
  Pop-Location
  $ok = ($code -eq 0) -and (Test-Path -LiteralPath $man)
  "DONE $($it.code) exit=$code ok=$ok $([math]::Round($sw.Elapsed.TotalSeconds,1))s" | Add-Content $log -Encoding UTF8
}
"ALL-DONE $(Get-Date -Format 'HH:mm:ss')" | Add-Content $log -Encoding UTF8
