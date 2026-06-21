param(
  [string]$TaskName = "InvoiceAward-NewExcelImport-1230",
  [string]$ProjectRoot = "",
  [string]$PythonPath = "",
  [string]$ConfigPath = "",
  [string]$RunTime = "12:30"
)

$ErrorActionPreference = "Stop"

function Join-UnicodeChars([int[]]$Codes) {
  return -join ($Codes | ForEach-Object { [char]$_ })
}

$WxMiniProgramDir = Join-UnicodeChars @(0x5FAE, 0x4FE1, 0x5C0F, 0x7A0B, 0x5E8F, 0x5F00, 0x53D1)
$InboxName = Join-UnicodeChars @(0x65B0, 0x83B7, 0x53D6, 0x540D, 0x5355)
$ArchiveName = Join-UnicodeChars @(0x5B9A, 0x671F, 0x4E2D, 0x5956, 0x540D, 0x5355)
$BaseDir = Join-Path (Join-Path $env:USERPROFILE "Desktop") $WxMiniProgramDir

if (-not $ConfigPath) {
  $ConfigPath = Join-Path $BaseDir "new_excel_import_config.local.json"
}

if (-not $ProjectRoot) {
  $ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}

$ScriptPath = Join-Path $ProjectRoot "scripts\import_new_winning_excels.py"
if (-not (Test-Path -LiteralPath $ScriptPath)) {
  throw "Import script not found: $ScriptPath"
}

if (-not $PythonPath) {
  $BundledPython = Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
  if (Test-Path -LiteralPath $BundledPython) {
    $PythonPath = $BundledPython
  } else {
    $PythonCommand = Get-Command python -ErrorAction SilentlyContinue
    if (-not $PythonCommand) {
      throw "Python was not found. Pass -PythonPath with the full path to python.exe."
    }
    $PythonPath = $PythonCommand.Source
  }
}

$InboxDir = Join-Path $BaseDir $InboxName
$ArchiveRoot = Join-Path $BaseDir $ArchiveName
New-Item -ItemType Directory -Force -Path $InboxDir | Out-Null
New-Item -ItemType Directory -Force -Path $ArchiveRoot | Out-Null

if (-not (Test-Path -LiteralPath $ConfigPath)) {
  & $PythonPath $ScriptPath --config $ConfigPath --init-config
  Write-Host "Config template created: $ConfigPath"
  Write-Host "Edit setup_token and Feishu webhook before relying on the scheduled task."
}

$ActionArgs = "`"$ScriptPath`" --config `"$ConfigPath`" --once"
$Action = New-ScheduledTaskAction -Execute $PythonPath -Argument $ActionArgs -WorkingDirectory $ProjectRoot
$Trigger = New-ScheduledTaskTrigger -Daily -At ([datetime]::ParseExact($RunTime, "HH:mm", [System.Globalization.CultureInfo]::InvariantCulture))
$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 2) `
  -MultipleInstances IgnoreNew `
  -StartWhenAvailable

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description "Import newly collected invoice award Excel files every day." `
  -Force | Out-Null

Write-Host "Scheduled task installed: $TaskName"
Write-Host "Run time: daily $RunTime"
Write-Host "Inbox: $InboxDir"
Write-Host "Config: $ConfigPath"
Write-Host "Dry-run command:"
Write-Host "`"$PythonPath`" `"$ScriptPath`" --config `"$ConfigPath`" --dry-run"
