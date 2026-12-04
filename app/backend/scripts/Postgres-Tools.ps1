function Resolve-PostgresBin {
    param([string]$PgBin)

    if (-not $PgBin) {
        $psqlCommand = Get-Command psql.exe -ErrorAction SilentlyContinue
        if ($psqlCommand) {
            $PgBin = Split-Path -Parent $psqlCommand.Source
        } else {
            $odooInstall = Get-ChildItem -LiteralPath $env:ProgramFiles -Directory -Filter 'Odoo *' |
                Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'PostgreSQL/bin/psql.exe') } |
                Sort-Object Name -Descending | Select-Object -First 1
            if ($odooInstall) {
                $PgBin = Join-Path $odooInstall.FullName 'PostgreSQL/bin'
            }
        }
    }
    if (-not $PgBin -or -not (Test-Path -LiteralPath (Join-Path $PgBin 'psql.exe'))) {
        throw 'Cannot find psql.exe. Pass -PgBin with the PostgreSQL bin directory.'
    }
    return $PgBin
}

function New-DatabasePassword {
    $randomBytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($randomBytes) } finally { $rng.Dispose() }
    return [Convert]::ToBase64String($randomBytes)
}
