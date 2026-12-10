# Downloads the newest backups from the VPS to this PC (see deploy/DATABASE.md). Run by hand, or with -Install to run at every month-end.
param(
  [Parameter(Mandatory)][string]$Server,   # ssh login, e.g. dev3@your-vps
  [string]$Dest = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'FinanceBackups'),
  [string]$RemoteApp = '/var/www/AlaEhFinance',
  [string]$RemoteAppBackups = '',          # defaults to <RemoteApp>/shared/app-backups
  [int]$Keep = 12,
  [switch]$Install,
  [switch]$Force                           # pull even if this month-end was already pulled
)
$ErrorActionPreference = 'Stop'
if (-not $RemoteAppBackups) { $RemoteAppBackups = "$RemoteApp/shared/app-backups" }

if ($Install) {
  $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Server $Server -Dest `"$Dest`" -RemoteApp $RemoteApp -RemoteAppBackups $RemoteAppBackups -Keep $Keep"
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
  # Daily, but a run does nothing unless the latest month-end has no copy yet: that also catches up after the PC was off.
  $trigger = New-ScheduledTaskTrigger -Daily -At 9am
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries
  Register-ScheduledTask -TaskName 'Finance backup pull' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Write-Host "Scheduled: checks daily at 09:00, pulls once per month-end -> $Dest"
  return
}

New-Item -ItemType Directory -Force $Dest | Out-Null
# Start of the latest month-end day (the last day of a month) that has begun.
$first = Get-Date -Day 1 -Hour 0 -Minute 0 -Second 0 -Millisecond 0
$thisLast = $first.AddMonths(1).AddDays(-1)
$monthEnd = if ((Get-Date) -ge $thisLast) { $thisLast } else { $first.AddDays(-1) }
$newest = Get-ChildItem $Dest -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -ne ".log" } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $Force -and $newest -and $newest.LastWriteTime -ge $monthEnd) { return }
$log = Join-Path $Dest 'pull.log'
function Say($m) { "$(Get-Date -Format s) $m" | Tee-Object -FilePath $log -Append | Write-Host }
function Remote($cmd) { $out = & ssh -o BatchMode=yes -o ConnectTimeout=20 $Server $cmd; if ($LASTEXITCODE -ne 0) { throw "ssh failed: $cmd" }; "$out".Trim() }

# What to fetch: where it is on the server, a filter for the newest file, and how it is named here.
$wanted = @(
  @{ Label = 'database dump';   Find = "ls -t $RemoteApp/backups/*-nightly.sql.gz" },
  @{ Label = 'receipt photos';  Find = "ls -t $RemoteApp/backups/*-uploads.tar.gz" },
  @{ Label = 'full app backup'; Find = "ls -t $RemoteAppBackups/*.zip | grep -v no-accounts" }
)

$failed = 0
foreach ($w in $wanted) {
  try {
    $remotePath = (Remote "$($w.Find) 2>/dev/null | head -1")
    if (-not $remotePath) { throw 'nothing found on the server' }
    $name = $remotePath.Split('/')[-1]
    $target = Join-Path $Dest $name
    if (Test-Path $target) { Say "$($w.Label): $name already here"; continue }
    & scp -q -o BatchMode=yes "${Server}:$remotePath" "$target.part"
    if ($LASTEXITCODE -ne 0) { throw 'download failed' }
    $want = (Remote "sha256sum $remotePath | cut -d' ' -f1").ToLower()
    $got = (Get-FileHash "$target.part" -Algorithm SHA256).Hash.ToLower()
    if ($want -ne $got) { Remove-Item "$target.part"; throw 'checksum mismatch, file discarded' }
    Move-Item "$target.part" $target
    Say "$($w.Label): saved $name"
  } catch {
    $failed++
    Say "$($w.Label): FAILED - $($_.Exception.Message)"
  }
}

# Keep the newest $Keep of each kind so the folder cannot grow without end.
foreach ($pattern in '*-nightly.sql.gz', '*-uploads.tar.gz', '*.zip') {
  Get-ChildItem $Dest -Filter $pattern | Sort-Object LastWriteTime -Descending | Select-Object -Skip $Keep | Remove-Item
}
if ($failed) { exit 1 }
