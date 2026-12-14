# Run on a dedicated Android emulator after queuing a test inspection with both radios off.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^emulator-[0-9]+$')][string]$Serial,
    [Parameter(Mandatory)][ValidateSet('Wifi','Cellular')][string]$Network
)

$ErrorActionPreference = 'Stop'
$app = 'ma.infraguard.terrain'
$adb = (Get-Command adb -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (!$adb -and $env:ANDROID_HOME) { $adb = Join-Path $env:ANDROID_HOME 'platform-tools/adb.exe' }
if (!$adb -or !(Test-Path -LiteralPath $adb)) { throw 'Add Android platform-tools to PATH or set ANDROID_HOME.' }

function Invoke-TestDevice {
    $output = & $adb -s $Serial @args
    if ($LASTEXITCODE) { throw "ADB failed on $Serial." }
    return ($output -join "`n").Trim()
}

function Assert-Offline {
    if ((Invoke-TestDevice shell settings get global wifi_on) -ne '0' -or
        (Invoke-TestDevice shell settings get global mobile_data) -ne '0') {
        throw 'Disable Wi-Fi and mobile data on the test emulator first.'
    }
}

function Wait-ForMessage([string]$Pattern, [int]$Seconds) {
    $end = [DateTime]::UtcNow.AddSeconds($Seconds)
    do {
        # A terminal keeps the hierarchy in memory. Never print or save the user's screen.
        $screen = Invoke-TestDevice shell -tt uiautomator dump /dev/tty
        if ($screen.Contains('package="' + $app + '"') -and $screen -match $Pattern) { return }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $end)
    throw "Expected message not found in InfraGuard within $Seconds seconds. Check the test emulator."
}

if ((Invoke-TestDevice shell getprop ro.kernel.qemu) -ne '1') { throw 'This test requires an Android emulator.' }
Assert-Offline
Wait-ForMessage '([1-9][0-9]* envois? en attente|Envois terrain en attente)' 10
$before = Invoke-TestDevice shell pidof $app
Invoke-TestDevice shell am force-stop $app | Out-Null
Assert-Offline
$launch = Invoke-TestDevice shell am start -W -n "$app/.MainActivity"
if ($launch -notmatch 'Status: ok' -or $launch -notmatch 'LaunchState: COLD') { throw 'Expected a cold launch.' }
Wait-ForMessage 'Envois terrain en attente' 45
$after = Invoke-TestDevice shell pidof $app
if (!$before -or !$after -or $before -eq $after) { throw 'Process restart unconfirmed.' }
Assert-Offline
Write-Output "PASS  Queued field work survived a cold start ($before -> $after) without network access."

$radio = if ($Network -eq 'Wifi') { 'wifi' } else { 'data' }
try {
    Invoke-TestDevice shell svc $radio enable | Out-Null
    Wait-ForMessage 'Le portail a reçu les envois terrain' 120
    $wifi = Invoke-TestDevice shell settings get global wifi_on
    $data = Invoke-TestDevice shell settings get global mobile_data
    $expected = if ($Network -eq 'Wifi') { '1,0' } else { '0,1' }
    if ("$wifi,$data" -ne $expected) { throw 'Unexpected radio configuration.' }
    Write-Output "PASS  InfraGuard confirmed automatic delivery on $Network. Verify the photo and submission in the portal."
} finally {
    Invoke-TestDevice shell svc $radio disable | Out-Null
    Start-Sleep -Seconds 2
    Assert-Offline
}
