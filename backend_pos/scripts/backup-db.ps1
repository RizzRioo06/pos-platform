param(
  [string]$DatabaseUrl = $env:DATABASE_URL,
  [string]$BackupDir = $env:POS_BACKUP_DIR,
  [string]$CopyToDir = $env:POS_BACKUP_COPY_DIR,
  [string]$PgDumpPath = $env:PG_DUMP_PATH
)

$ErrorActionPreference = "Stop"

function Read-DotEnvValue {
  param(
    [string]$Path,
    [string]$Name
  )

  if (-not (Test-Path -LiteralPath $Path)) {
    return $null
  }

  foreach ($line in Get-Content -LiteralPath $Path) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith("#")) {
      continue
    }

    $parts = $trimmed.Split("=", 2)
    if ($parts.Length -eq 2 -and $parts[0].Trim() -eq $Name) {
      return $parts[1].Trim().Trim('"').Trim("'")
    }
  }

  return $null
}

function Resolve-ToolPath {
  param(
    [string]$ConfiguredPath,
    [string]$ToolName
  )

  if ($ConfiguredPath) {
    return $ConfiguredPath
  }

  $command = Get-Command $ToolName -ErrorAction SilentlyContinue
  if ($command) {
    return $command.Source
  }

  $postgresRoot = "C:\Program Files\PostgreSQL"
  if (Test-Path -LiteralPath $postgresRoot) {
    $detected = Get-ChildItem -Path $postgresRoot -Recurse -Filter "$ToolName.exe" -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -like "*\bin\$ToolName.exe" } |
      Sort-Object FullName -Descending |
      Select-Object -First 1

    if ($detected) {
      return $detected.FullName
    }
  }

  throw "$ToolName was not found. Add PostgreSQL bin to PATH or set PG_DUMP_PATH."
}

function Get-DatabaseName {
  param([string]$Url)

  if (-not $Url) {
    return "database"
  }

  $uri = [Uri]$Url
  return $uri.AbsolutePath.TrimStart("/")
}

if (-not $BackupDir) {
  $BackupDir = Join-Path $PSScriptRoot "..\backups\local"
}

if (-not $DatabaseUrl) {
  $DatabaseUrl = Read-DotEnvValue -Path (Join-Path $PSScriptRoot "..\.env") -Name "DATABASE_URL"
}

if (-not $DatabaseUrl) {
  throw "DATABASE_URL is required. Set it in backend_pos/.env, in the environment, or pass -DatabaseUrl."
}

$BackupDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($BackupDir)
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$databaseName = Get-DatabaseName -Url $DatabaseUrl
$timestamp = Get-Date -Format "yyyy-MM-dd_HHmmss"
$backupFileName = "$databaseName`_$timestamp.dump"
$backupPath = Join-Path $BackupDir $backupFileName
$logPath = Join-Path $BackupDir "backup-status.jsonl"
$pgDump = Resolve-ToolPath -ConfiguredPath $PgDumpPath -ToolName "pg_dump"

$startedAt = Get-Date

try {
  & $pgDump --dbname="$DatabaseUrl" --format=custom --no-owner --no-privileges --file="$backupPath"

  if ($LASTEXITCODE -ne 0) {
    throw "pg_dump failed with exit code $LASTEXITCODE."
  }

  $fileInfo = Get-Item -LiteralPath $backupPath
  $checksum = (Get-FileHash -Algorithm SHA256 -LiteralPath $backupPath).Hash
  $copiedTo = $null

  if ($CopyToDir) {
    $copyTargetDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($CopyToDir)
    New-Item -ItemType Directory -Force -Path $copyTargetDir | Out-Null
    $copyTargetPath = Join-Path $copyTargetDir $backupFileName
    Copy-Item -LiteralPath $backupPath -Destination $copyTargetPath -Force
    $copiedTo = $copyTargetPath
  }

  $entry = [ordered]@{
    status = "success"
    database = $databaseName
    file = $backupPath
    copiedTo = $copiedTo
    sizeBytes = $fileInfo.Length
    sha256 = $checksum
    startedAt = $startedAt.ToString("o")
    completedAt = (Get-Date).ToString("o")
  }

  ($entry | ConvertTo-Json -Compress) | Add-Content -Path $logPath
  Write-Host "Backup created: $backupPath"

  if ($copiedTo) {
    Write-Host "Backup copied: $copiedTo"
  }

  Write-Host "SHA256: $checksum"
}
catch {
  $entry = [ordered]@{
    status = "failed"
    database = $databaseName
    file = $backupPath
    error = $_.Exception.Message
    startedAt = $startedAt.ToString("o")
    completedAt = (Get-Date).ToString("o")
  }

  ($entry | ConvertTo-Json -Compress) | Add-Content -Path $logPath
  throw
}
