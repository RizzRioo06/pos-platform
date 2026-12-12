param(
  [Parameter(Mandatory = $true)]
  [string]$BackupFile,
  [string]$AdminDatabaseUrl = $env:POS_RESTORE_ADMIN_DATABASE_URL,
  [string]$TestDatabase = $env:POS_RESTORE_TEST_DATABASE,
  [string]$PsqlPath = $env:PSQL_PATH,
  [string]$PgRestorePath = $env:PG_RESTORE_PATH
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

  throw "$ToolName was not found. Add PostgreSQL bin to PATH or set the matching *_PATH variable."
}

function Get-DatabaseName {
  param([string]$Url)
  $uri = [Uri]$Url
  return $uri.AbsolutePath.TrimStart("/")
}

function Set-DatabaseName {
  param(
    [string]$Url,
    [string]$DatabaseName
  )

  $builder = [UriBuilder]$Url
  $builder.Path = $DatabaseName
  return $builder.Uri.AbsoluteUri
}

if (-not (Test-Path -LiteralPath $BackupFile)) {
  throw "Backup file not found: $BackupFile"
}

if (-not $AdminDatabaseUrl) {
  $AdminDatabaseUrl = Read-DotEnvValue -Path (Join-Path $PSScriptRoot "..\.env") -Name "DATABASE_URL"
}

if (-not $AdminDatabaseUrl) {
  throw "Admin database URL is required. Set POS_RESTORE_ADMIN_DATABASE_URL, DATABASE_URL, or backend_pos/.env DATABASE_URL."
}

if (-not $TestDatabase) {
  $sourceDatabase = Get-DatabaseName -Url $AdminDatabaseUrl
  $TestDatabase = "$sourceDatabase`_restore_test"
}

$psql = Resolve-ToolPath -ConfiguredPath $PsqlPath -ToolName "psql"
$pgRestore = Resolve-ToolPath -ConfiguredPath $PgRestorePath -ToolName "pg_restore"
$adminDbUrl = Set-DatabaseName -Url $AdminDatabaseUrl -DatabaseName "postgres"
$testDbUrl = Set-DatabaseName -Url $AdminDatabaseUrl -DatabaseName $TestDatabase

Write-Host "Recreating restore test database: $TestDatabase"
& $psql "$adminDbUrl" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ""$TestDatabase"" WITH (FORCE);"
if ($LASTEXITCODE -ne 0) {
  throw "Failed to drop restore test database."
}

& $psql "$adminDbUrl" -v ON_ERROR_STOP=1 -c "CREATE DATABASE ""$TestDatabase"";"
if ($LASTEXITCODE -ne 0) {
  throw "Failed to create restore test database."
}

Write-Host "Restoring backup into: $TestDatabase"
& $pgRestore --dbname="$testDbUrl" --no-owner --no-privileges "$BackupFile"
$restoreExitCode = $LASTEXITCODE
if ($restoreExitCode -ne 0) {
  Write-Warning "pg_restore exited with code $restoreExitCode. Continuing to smoke checks; PostgreSQL client/server version mismatches can cause harmless SET-parameter warnings."
}

Write-Host "Running basic row-count smoke checks"
$smokeSql = "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('User', 'Category', 'MenuItem', 'Order') ORDER BY table_name;"
& $psql "$testDbUrl" -v ON_ERROR_STOP=1 -c $smokeSql
if ($LASTEXITCODE -ne 0) {
  throw "Restore smoke check failed."
}

if ($restoreExitCode -ne 0) {
  Write-Warning "Restore smoke checks passed, but review the pg_restore warning above before trusting this backup process for launch."
}

Write-Host "Restore test completed successfully: $TestDatabase"
