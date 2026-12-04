[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Enable', 'Disable', 'Status')]
    [string]$Action
)

$ErrorActionPreference = 'Stop'
$startup = [Environment]::GetFolderPath([Environment+SpecialFolder]::Startup)
if (-not $startup -or -not (Test-Path -LiteralPath $startup -PathType Container)) {
    throw 'The current Windows account has no accessible Startup folder.'
}
$entry = Join-Path $startup 'Mirrage Core.lnk'
$target = (Get-Command powershell.exe -ErrorAction Stop).Source
$launcher = Join-Path $PSScriptRoot 'Start-Mirrage-Test.ps1'
$arguments = '-NoProfile -ExecutionPolicy RemoteSigned -File "' + $launcher + '" -Core -OpenBrowser'
$description = 'Mirrage Core (local, current Windows account)'
$shell = New-Object -ComObject WScript.Shell

if (Test-Path -LiteralPath $entry) {
    $link = $shell.CreateShortcut($entry)
    if ($link.TargetPath -ne $target -or $link.Arguments -cne $arguments -or $link.Description -cne $description) {
        throw 'A different startup shortcut already uses this name. No change was made.'
    }
    if ($Action -eq 'Disable' -and $PSCmdlet.ShouldProcess($entry, 'Remove Mirrage Core from Startup')) {
        Remove-Item -LiteralPath $entry
        Write-Host 'Mirrage Core will no longer launch when you sign in.'
    } else {
        Write-Host 'Mirrage Core autostart is enabled for this Windows account.'
    }
    return
}

if ($Action -ne 'Enable') {
    Write-Host 'Mirrage Core autostart is disabled for this Windows account.'
    return
}
if (-not (Test-Path -LiteralPath $launcher -PathType Leaf)) {
    throw 'Mirrage Core launcher was not found.'
}
if ($PSCmdlet.ShouldProcess($entry, 'Launch Mirrage Core at sign-in for this Windows account')) {
    $link = $shell.CreateShortcut($entry)
    $link.TargetPath = $target
    $link.Arguments = $arguments
    $link.Description = $description
    $link.WorkingDirectory = $PSScriptRoot
    $link.WindowStyle = 7
    $link.Save()
    Write-Host 'Mirrage Core will launch the next time you sign in. Camera and microphone settings are managed separately.'
}
