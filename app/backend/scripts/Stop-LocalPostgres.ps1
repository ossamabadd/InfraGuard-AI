[CmdletBinding()]
param([string]$PgBin)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Postgres-Tools.ps1')
$PgBin = Resolve-PostgresBin $PgBin
$dataDirectory = Join-Path $env:LOCALAPPDATA 'InfraGuard/postgres/data'
if (-not (Test-Path -LiteralPath (Join-Path $dataDirectory 'PG_VERSION'))) {
    Write-Host 'No InfraGuard PostgreSQL cluster has been initialized.'
    return
}
$pgCtl = Join-Path $PgBin 'pg_ctl.exe'
$statusOutput = & $pgCtl -D $dataDirectory status 2>&1
if ($LASTEXITCODE -eq 0) {
    & $pgCtl -D $dataDirectory -m fast -w -t 20 stop
    if ($LASTEXITCODE -ne 0) { throw 'Could not stop the InfraGuard PostgreSQL cluster.' }
} else {
    Write-Host 'InfraGuard PostgreSQL is already stopped.'
}
