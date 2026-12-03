[CmdletBinding()]
param([Parameter(Mandatory)][ValidateSet('Enable','Disable','Status')][string]$Action)

$ErrorActionPreference = 'Stop'
if (-not $env:LOCALAPPDATA) { throw 'Windows LocalAppData is required.' }
$parent = Join-Path $env:LOCALAPPDATA 'Mirrage'
$store = Join-Path $parent 'Core'
if (-not (Test-Path -LiteralPath $store -PathType Container)) {
    throw 'Start Mirrage Core once and then stop it before configuring the camera.'
}
$lockPath = Join-Path $store 'household.lock'
$db = Join-Path $store 'core-preferences.sqlite3'
foreach ($path in @($parent, $store, $lockPath, $db)) {
    if (Test-Path -LiteralPath $path) {
        if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'Refusing redirected Core configuration.'
        }
    }
}
if ($Action -eq 'Enable') {
    Write-Host 'If enabled, the local camera can operate even when the display is closed.'
    Write-Host 'Mirrage does not record video. Tell other people. The physical shutter or stopping Core stops capture.'
    if ((Read-Host 'Type ENABLE CAMERA to opt in for this Windows profile') -cne 'ENABLE CAMERA') {
        Write-Host 'Camera preference unchanged.'
        return
    }
}
try {
    $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
} catch { throw 'Stop Mirrage Core before using its offline camera setup.' }
try {
    $python = (Get-Command python -ErrorAction Stop).Source
    Push-Location $PSScriptRoot
    try {
        $source = @(
            'import sqlite3, sys'
            'from contextlib import closing'
            'path, action = sys.argv[1:]'
            'with closing(sqlite3.connect(path, timeout=1)) as connection, connection:'
            '    connection.execute("CREATE TABLE IF NOT EXISTS sight (id INTEGER PRIMARY KEY CHECK (id = 1), enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)))")'
            '    if action != "Status":'
            '        connection.execute("INSERT OR REPLACE INTO sight VALUES (1, ?)", (int(action == "Enable"),))'
            '    state = connection.execute("SELECT enabled FROM sight WHERE id = 1").fetchone()'
            'print("Camera is enabled for the next launch." if state and state[0] == 1 else "Camera is disabled.")'
        ) -join [Environment]::NewLine
        $source | & $python - $db $Action
        if ($LASTEXITCODE) { throw 'Camera preference could not be saved.' }
    } finally { Pop-Location }
} finally { $lock.Dispose() }
