[CmdletBinding()]
param(
    [string]$PgBin,
    [string]$AdminUser = 'openpg',
    [System.Security.SecureString]$AdminPassword,
    [ValidateRange(1, 65535)]
    [int]$Port = 5432
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Postgres-Tools.ps1')
$backendRoot = Split-Path -Parent $PSScriptRoot
$localConfig = Join-Path $backendRoot 'application-local.properties'

$PgBin = Resolve-PostgresBin $PgBin
$psql = Join-Path $PgBin 'psql.exe'
$connectionArgs = @('-X', '-w', '-h', '127.0.0.1', '-p', "$Port", '-v', 'ON_ERROR_STOP=1')

if (-not $AdminPassword) {
    $AdminPassword = Read-Host "PostgreSQL administrator password for $AdminUser" -AsSecureString
}

$savedPgPassword = $env:PGPASSWORD
$savedConnectTimeout = $env:PGCONNECT_TIMEOUT
$savedSetupPassword = $env:INFRAGUARD_SETUP_DB_PASSWORD
$passwordPointer = [IntPtr]::Zero
try {
    $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($AdminPassword)
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
    $env:PGCONNECT_TIMEOUT = '5'

    $preflightSql = @'
SELECT
    EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'infraguard'),
    NOT EXISTS (
        SELECT 1 FROM pg_database
        WHERE datname = 'infraguard_db' AND pg_get_userbyid(datdba) <> 'infraguard'
    ),
    NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'infraguard'
        AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR NOT rolcanlogin)
    );
'@
    $state = & $psql @connectionArgs -U $AdminUser -d postgres -A -t -c $preflightSql
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL administrator login or preflight failed.' }
    $flags = ($state -join '').Trim().Split('|')
    if ($flags.Count -ne 3 -or $flags[1] -ne 't' -or $flags[2] -ne 't') {
        throw 'Existing InfraGuard objects have unexpected ownership or privileges. No changes made.'
    }

    if (Test-Path -LiteralPath $localConfig) {
        $settings = Get-Content -LiteralPath $localConfig -Raw | ConvertFrom-StringData
        $appPassword = $settings['spring.datasource.password']
        if (-not $appPassword -or $appPassword -notmatch '^[A-Za-z0-9+/=]+$') {
            throw 'The local configuration does not contain a setup-generated password. Configure it manually.'
        }
    } else {
        if ($flags[0] -eq 't') {
            throw 'The infraguard role already exists but no local password file is available. No changes made.'
        }
        $appPassword = New-DatabasePassword
        @(
            '# Local development credentials; ignored by Git.'
            "spring.datasource.url=jdbc:postgresql://127.0.0.1:$Port/infraguard_db"
            'spring.datasource.username=infraguard'
            "spring.datasource.password=$appPassword"
        ) | Set-Content -LiteralPath $localConfig -Encoding ASCII
    }

    # psql reads the generated password from this process environment, not its command line.
    $env:INFRAGUARD_SETUP_DB_PASSWORD = $appPassword
    & $psql @connectionArgs -U $AdminUser -d postgres -f (Join-Path $PSScriptRoot 'init-local-db.sql')
    if ($LASTEXITCODE -ne 0) { throw 'Database setup failed. The local password file is retained for a retry.' }

    $env:PGPASSWORD = $appPassword
    & $psql @connectionArgs -U infraguard -d infraguard_db -c 'SELECT current_user, current_database();'
    if ($LASTEXITCODE -ne 0) { throw 'The InfraGuard database login could not be verified.' }
    Write-Host 'InfraGuard database and local Spring configuration are ready.'
} finally {
    if ($passwordPointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
    }
    $env:PGPASSWORD = $savedPgPassword
    $env:PGCONNECT_TIMEOUT = $savedConnectTimeout
    $env:INFRAGUARD_SETUP_DB_PASSWORD = $savedSetupPassword
}
