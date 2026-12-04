[CmdletBinding()]
param(
    [string]$PgBin,
    [ValidateRange(1, 65535)]
    [int]$Port = 5433
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Postgres-Tools.ps1')
$PgBin = Resolve-PostgresBin $PgBin
$stateDirectory = Join-Path $env:LOCALAPPDATA 'InfraGuard/postgres'
$dataDirectory = Join-Path $stateDirectory 'data'
$passwordFile = Join-Path $stateDirectory 'admin-password.txt'
$logFile = Join-Path $stateDirectory 'postgres.log'
$pgCtl = Join-Path $PgBin 'pg_ctl.exe'

if (-not (Test-Path -LiteralPath (Join-Path $dataDirectory 'PG_VERSION'))) {
    if ((Test-Path -LiteralPath $dataDirectory) -and
        (Get-ChildItem -LiteralPath $dataDirectory -Force | Select-Object -First 1)) {
        throw 'The local data directory is not empty and is not an initialized cluster. No files changed.'
    }
    New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
    if (-not (Test-Path -LiteralPath $passwordFile)) {
        New-DatabasePassword | Set-Content -LiteralPath $passwordFile -Encoding ASCII -NoNewline
    }
    & (Join-Path $PgBin 'initdb.exe') -D $dataDirectory -U infraguard_admin `
        "--pwfile=$passwordFile" --auth=scram-sha-256 --encoding=UTF8 --locale=C
    if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the InfraGuard PostgreSQL cluster.' }
}
if (-not (Test-Path -LiteralPath $passwordFile)) {
    throw 'The local administrator password file is missing. Existing cluster preserved.'
}

$statusOutput = & $pgCtl -D $dataDirectory status 2>&1
if ($LASTEXITCODE -ne 0) {
    & $pgCtl -D $dataDirectory -l $logFile -o "-h 127.0.0.1 -p $Port" -w -t 20 start
    if ($LASTEXITCODE -ne 0) { throw "PostgreSQL could not start. Check $logFile" }
}

$adminPassword = ConvertTo-SecureString (Get-Content -LiteralPath $passwordFile -Raw).Trim() -AsPlainText -Force
& (Join-Path $PSScriptRoot 'Initialize-LocalDatabase.ps1') `
    -PgBin $PgBin -AdminUser infraguard_admin -AdminPassword $adminPassword -Port $Port
Write-Host "InfraGuard PostgreSQL is ready on 127.0.0.1:$Port."
