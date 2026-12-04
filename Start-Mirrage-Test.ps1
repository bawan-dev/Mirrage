[CmdletBinding()]
param(
    [switch]$Desktop,
    [switch]$SmokeOnly,
    [switch]$Integrations,
    [switch]$OpenBrowser,
    [switch]$AutoPorts,
    [switch]$LocalVoice,
    [switch]$Household,
    [switch]$Core,
    [switch]$CoreRecoverySmoke,
    [switch]$HelloOnLaunch,
    [switch]$ShowPairingTokens,
    [guid]$HouseholdTestId = [guid]::Empty,
    [string]$OllamaModel,
    [ValidateRange(1024,65535)][int]$ApiPort = 8778,
    [ValidateRange(1024,65535)][int]$WebPort = 8779
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
if ($CoreRecoverySmoke -and (-not $Core -or -not $SmokeOnly)) {
    throw '-CoreRecoverySmoke requires an isolated Core smoke test.'
}
if ($Core) {
    if ($Integrations -or $Desktop -or $HelloOnLaunch -or $ShowPairingTokens -or $AutoPorts) {
        throw 'Core does not start developer integrations or display private pairing credentials.'
    }
    if ($SmokeOnly -and $OpenBrowser) { throw 'Core smoke tests do not open a browser.' }
    $Household = $true
    $LocalVoice = $true
    if (-not $PSBoundParameters.ContainsKey('ApiPort')) { $ApiPort = 8818 }
    if (-not $PSBoundParameters.ContainsKey('WebPort')) { $WebPort = 8819 }
}
if ($HelloOnLaunch -and (-not $Household -or -not $OpenBrowser -or $SmokeOnly)) {
    throw '-HelloOnLaunch requires an interactive Household browser launch.'
}
if ($Household -and (-not $LocalVoice -or $AutoPorts)) {
    throw 'Household mode requires -LocalVoice and a fixed local port pair.'
}
if ($HouseholdTestId -ne [guid]::Empty -and (-not $Household -or -not $SmokeOnly)) {
    throw '-HouseholdTestId is only for isolated Household smoke tests.'
}
if ($ShowPairingTokens -and (-not $Household -or $SmokeOnly)) {
    throw '-ShowPairingTokens is only for interactive Household setup.'
}
if ($Household -and -not $Core) {
    if (-not $PSBoundParameters.ContainsKey('ApiPort')) { $ApiPort = 8808 }
    if (-not $PSBoundParameters.ContainsKey('WebPort')) { $WebPort = 8809 }
    if ($SmokeOnly -and $Integrations) { throw 'Household smoke tests must not load integrations.' }
}
$front = Join-Path $root 'frontend'
$vite = Join-Path $front 'node_modules/vite/bin/vite.js'
$corePython = Join-Path $root '.venv/Scripts/python.exe'
$python = if ($Core -and (Test-Path -LiteralPath $corePython -PathType Leaf)) {
    $corePython
} else {
    (Get-Command python -ErrorAction Stop).Source
}
$node = (Get-Command node -ErrorAction Stop).Source
if (-not (Test-Path -LiteralPath $vite)) {
    throw 'Frontend dependencies are missing. In the frontend folder, run npm ci, then try again.'
}
$run = Join-Path ([IO.Path]::GetTempPath()) ('mirrage-local-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $run | Out-Null
$store = $run
if ($Household) {
    if ($SmokeOnly) {
        # Never write smoke fixtures under the person's real Household directory.
        $testName = if ($HouseholdTestId -eq [guid]::Empty) { [guid]::NewGuid().ToString('N') } else { $HouseholdTestId.ToString('N') }
        $testPrefix = if ($Core) { 'mirrage-core-test-' } else { 'mirrage-household-test-' }
        $store = Join-Path ([IO.Path]::GetTempPath()) ($testPrefix + $testName)
    } else {
        if (-not $env:LOCALAPPDATA) { throw 'Windows LocalAppData is required for Household mode.' }
        $directory = if ($Core) { 'Mirrage\Core' } else { 'Mirrage\Household' }
        $store = Join-Path $env:LOCALAPPDATA $directory
    }
}
if ($ApiPort -eq $WebPort) { throw 'Choose different API and frontend ports.' }
function Test-PortInUse([int]$PortNumber) {
    return [bool](Get-NetTCPConnection -State Listen -LocalPort $PortNumber -ErrorAction SilentlyContinue)
}
if ((Test-PortInUse $ApiPort) -or (Test-PortInUse $WebPort)) {
    if (-not $AutoPorts -or $Integrations) {
        throw 'A requested port is busy. Stop the earlier local test or use another explicit pair. Integrations require the configured callback URL.'
    }
    $pairFound = $false
    for ($candidate = 8780; $candidate -le 8800; $candidate += 2) {
        if (-not (Test-PortInUse $candidate) -and -not (Test-PortInUse ($candidate + 1))) {
            $ApiPort = $candidate
            $WebPort = $candidate + 1
            $pairFound = $true
            Write-Host "Default ports busy. Using local ports $ApiPort and $WebPort instead."
            break
        }
    }
    if (-not $pairFound) { throw 'No free Mirrage test port pair found.' }
}
$api = "http://127.0.0.1:$apiPort"
$webProbe = "http://127.0.0.1:$webPort/"
$web = if ($LocalVoice) { "http://localhost:$webPort/" } else { "http://127.0.0.1:$webPort/" }
$environment = @{
    PYTHONPATH = $root
    MIRRAGE_APP_ENV = 'development'
    MIRRAGE_IDENTITY_ENABLED = 'true'
    MIRRAGE_IDENTITY_MODE = 'enforced'
    MIRRAGE_IDENTITY_DEV_BYPASS = 'false'
    MIRRAGE_IDENTITY_DEVICE_TOKEN_BYTES = '32'
    MIRRAGE_IDENTITY_DATABASE_PATH = (Join-Path $store 'identity.sqlite3')
    MIRRAGE_MEMORY_DATABASE_PATH = (Join-Path $store 'memory.sqlite3')
    MIRRAGE_BACKUP_DIRECTORY = (Join-Path $store 'backups')
    MIRRAGE_HOUSEHOLD_DIRECTORY = $(if ($Household) { $store } else { '' })
    MIRRAGE_CORE_ENABLED = $(if ($Core) { 'true' } else { 'false' })
    MIRRAGE_CORE_DIRECTORY = $(if ($Core) { $store } else { '' })
    VITE_MIRRAGE_CORE = $(if ($Core) { 'true' } else { 'false' })
    VITE_MIRRAGE_HOUSEHOLD = $(if ($Household) { 'true' } else { 'false' })
    MIRRAGE_LOG_FILE = ''
    MIRRAGE_ALLOWED_ORIGINS = ('["' + $web.TrimEnd('/') + '"]')
    MIRRAGE_FRONTEND_URL = $web.TrimEnd('/')
    MIRRAGE_AI_PROVIDER = 'stub'
    MIRRAGE_AI_FALLBACK_PROVIDER = 'stub'
    MIRRAGE_AI_LOCAL_ONLY = 'true'
    MIRRAGE_AGENTS_ENABLED = 'false'
    MIRRAGE_SMART_HOME_ENABLED = 'false'
    MIRRAGE_HOME_ASSISTANT_ENABLED = 'false'
    MIRRAGE_HOME_ASSISTANT_TOKEN = ''
    MIRRAGE_SPOTIFY_CLIENT_ID = ''
    MIRRAGE_SPOTIFY_CLIENT_SECRET = ''
    MIRRAGE_GOOGLE_CALENDAR_CLIENT_ID = ''
    MIRRAGE_GOOGLE_CALENDAR_CLIENT_SECRET = ''
    MIRRAGE_WAKE_ENGINE_ENABLED = 'false'
    VITE_API_BASE_URL = $api
    VITE_MIRRAGE_DEMO_MODE = 'false'
    VITE_MIRROR_MODE = $(if ($Desktop) { 'false' } else { 'true' })
    VITE_EXPERIMENTAL_BROWSER_WAKE_WORD = 'false'
    VITE_MIRRAGE_LOCAL_VOICE = 'false'
    MIRRAGE_LOCAL_VOICE_MODEL = ''
    MIRRAGE_LOCAL_VOICE_ORIGIN = ''
}
if ($LocalVoice) {
    $models = Join-Path $root 'models'
    if ($Core -and -not (Test-Path -LiteralPath (Join-Path $models 'voice-python/vosk/__init__.py'))) {
        $prototype = Join-Path (Split-Path -Parent $root) 'Mirrage-Premium'
        $prototypeModels = Join-Path $prototype 'models'
        if ((Test-Path -LiteralPath (Join-Path $prototype 'Start-Mirrage-Test.ps1')) -and
            (Test-Path -LiteralPath (Join-Path $prototypeModels 'voice-python/vosk/__init__.py')) -and
            (Test-Path -LiteralPath (Join-Path $prototypeModels 'vosk-model-small-en-us-0.15/am/final.mdl'))) {
            $models = $prototypeModels
        }
    }
    $voicePython = Join-Path $models 'voice-python'
    $voiceModel = Join-Path $models 'vosk-model-small-en-us-0.15'
    if ((Test-Path -LiteralPath (Join-Path $voicePython 'vosk/__init__.py')) -and
        (Test-Path -LiteralPath (Join-Path $voiceModel 'am/final.mdl'))) {
        $environment.PYTHONPATH = "$root;$voicePython"
        $environment.MIRRAGE_LOCAL_VOICE_MODEL = $voiceModel
    } elseif ($Core) {
        Write-Warning 'Optional local speech assets are missing. Core can still start.'
    } else {
        throw 'Local speech assets are missing. Run Install-Mirrage-Voice.ps1 once.'
    }
    $environment.MIRRAGE_LOCAL_VOICE_ORIGIN = $web.TrimEnd('/')
    $environment.VITE_MIRRAGE_LOCAL_VOICE = 'true'
    if (-not $Integrations) { $environment.MIRRAGE_WEATHER_LOCATION = 'Location not set' }
}
if ($Integrations) {
    $file = Join-Path $root '.env.mirrage-integrations'
    if (-not (Test-Path -LiteralPath $file)) { throw 'Copy .env.mirrage-integrations.example to .env.mirrage-integrations and configure the service you want to test.' }
    $allowed = @(
        'MIRRAGE_SPOTIFY_CLIENT_ID','MIRRAGE_SPOTIFY_CLIENT_SECRET',
        'MIRRAGE_GOOGLE_CALENDAR_CLIENT_ID','MIRRAGE_GOOGLE_CALENDAR_CLIENT_SECRET',
        'MIRRAGE_GOOGLE_CALENDAR_ID','MIRRAGE_GOOGLE_CALENDAR_TIME_ZONE',
        'MIRRAGE_SMART_HOME_ENABLED','MIRRAGE_HOME_ASSISTANT_ENABLED',
        'MIRRAGE_HOME_ASSISTANT_BASE_URL','MIRRAGE_HOME_ASSISTANT_TOKEN',
        'MIRRAGE_WEATHER_LOCATION','MIRRAGE_WEATHER_LATITUDE','MIRRAGE_WEATHER_LONGITUDE'
    )
    foreach ($line in (Get-Content -LiteralPath $file -Encoding UTF8)) {
        if ($line -match '^\s*(#.*)?$') { continue }
        if ($line -notmatch '^\s*([A-Z0-9_]+)\s*=(.*)$' -or $Matches[1] -notin $allowed) {
            throw 'The integrations file contains an unsupported setting. Use the supplied template.'
        }
        $environment[$Matches[1]] = $Matches[2].Trim()
    }
    $environment.MIRRAGE_SPOTIFY_REDIRECT_URI = "$api/api/integrations/spotify/callback"
    $environment.MIRRAGE_GOOGLE_CALENDAR_REDIRECT_URI = "$api/api/integrations/calendar/callback"
}
# Core continuously checks its optional loopback model instead of blocking on it at startup.
# Smoke tests stay offline unless a model is explicitly requested by the test operator.
if ($Core -and -not $SmokeOnly -and -not $OllamaModel) { $OllamaModel = 'qwen2.5:1.5b' }
if ($OllamaModel) {
    $localOllama = 'http://127.0.0.1:11434'
    if (-not $Core -or $SmokeOnly) {
        try {
            $installed = (Invoke-RestMethod -Uri "$localOllama/api/tags" -TimeoutSec 5).models
        } catch { throw 'Ollama is not running on this laptop. Start it, then retry.' }
        if ($OllamaModel -notin @($installed | ForEach-Object { $_.name })) {
            throw "That model is not installed. Run: ollama pull $OllamaModel"
        }
    }
    $environment.MIRRAGE_AI_PROVIDER = 'ollama'
    $environment.MIRRAGE_AI_MODEL = $OllamaModel
    $environment.MIRRAGE_AI_BASE_URL = $localOllama
    $environment.MIRRAGE_AI_FALLBACK_PROVIDER = 'stub'
    $environment.MIRRAGE_AI_TIMEOUT = '90'
}
$original = @{}
$children = [Collections.Generic.List[Diagnostics.Process]]::new()
$workers = @{}
$coreRestarts = @{}
$householdLock = $null
$newHousehold = $false
$bootstrapNonce = $null
$vaultPath = Join-Path $store 'pairing.dpapi'
$entropy = [Text.Encoding]::UTF8.GetBytes('Mirrage household bench pairing v1')
function Assert-PlainLocalPath([string]$Path) {
    if (Test-Path -LiteralPath $Path) {
        $item = Get-Item -LiteralPath $Path -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'Household data must be a regular local directory. No redirected files are allowed.'
        }
    }
}
function Wait-ForLocalUrl($url, $process) {
    for ($i = 0; $i -lt 100; $i++) {
        if ($process.HasExited) { throw "A Mirrage process exited before $url was ready. Test logs: $run" }
        try {
            $reply = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2
            if ($reply.StatusCode -eq 200) { return $reply }
        } catch {}
        Start-Sleep -Milliseconds 200
    }
    throw "Mirrage did not start at $url. Test logs: $run"
}
function Request-Json($method, $path, $headers, $body) {
    $args = @{ Method = $method; Uri = $api + $path; Headers = $headers; TimeoutSec = 100 }
    if ($null -ne $body) { $args.ContentType = 'application/json'; $args.Body = ($body | ConvertTo-Json -Compress) }
    Invoke-RestMethod @args
}
function Lock-SavedMirrorSessions {
    $null = @'
from datetime import UTC, datetime
from backend.app.services.identity_store import identity_store

identity_store.initialize()
with identity_store.connect() as connection:
    connection.execute(
        "UPDATE interaction_sessions SET status = 'ended', ended_at = ? "
        "WHERE status = 'active' AND device_id IN "
        "(SELECT id FROM trusted_devices WHERE device_type = 'mirror')",
        (datetime.now(UTC).isoformat(),),
    )
'@ | & $python -
    if ($LASTEXITCODE) { throw 'Could not lock the saved Household sessions before startup.' }
}

function Start-MirrageWorker([string]$kind, [int]$attempt) {
    $logPrefix = if ($attempt -eq 0) { $kind } else { "$kind-recovery-$attempt" }
    $launch = @{
        WindowStyle = 'Hidden'
        PassThru = $true
        RedirectStandardOutput = (Join-Path $run "$logPrefix.out")
        RedirectStandardError = (Join-Path $run "$logPrefix.err")
    }
    if ($kind -eq 'backend') {
        # Only mint the original, single-use handoff on the initial launch.
        # A restarted backend must never accept the old nonce again.
        $nonceName = 'MIRRAGE_HOUSEHOLD_BOOTSTRAP_NONCE'
        $tokenName = 'MIRRAGE_HOUSEHOLD_BOOTSTRAP_TOKEN'
        $oldNonce = [Environment]::GetEnvironmentVariable($nonceName, 'Process')
        $oldToken = [Environment]::GetEnvironmentVariable($tokenName, 'Process')
        try {
            $nonce = if ($attempt -eq 0) { $bootstrapNonce } else { $null }
            [Environment]::SetEnvironmentVariable($nonceName, $nonce, 'Process')
            $token = if ($nonce) { $credentials.mirror } else { $null }
            [Environment]::SetEnvironmentVariable($tokenName, $token, 'Process')
            $process = Start-Process @launch -FilePath $python -ArgumentList @(
                '-m','uvicorn','backend.app.main:app','--host','127.0.0.1',
                '--port',"$apiPort",'--timeout-graceful-shutdown','2',
                '--ws','websockets-sansio','--ws-max-size','8192'
            ) -WorkingDirectory $run
        } finally {
            [Environment]::SetEnvironmentVariable($nonceName, $oldNonce, 'Process')
            [Environment]::SetEnvironmentVariable($tokenName, $oldToken, 'Process')
        }
        $healthUrl = "$api/api/health"
    } else {
        $process = Start-Process @launch -FilePath $node -ArgumentList @(
            'node_modules/vite/bin/vite.js','--host','127.0.0.1',
            '--port',"$webPort",'--strictPort','--mode','local-bench'
        ) -WorkingDirectory $front
        $healthUrl = $webProbe
    }
    $children.Add($process)
    $workers[$kind] = $process
    $null = Wait-ForLocalUrl $healthUrl $process
}

function Assert-CoreStatus($auth) {
    $headers = @{
        Authorization = $auth.Authorization
        Origin = $web.TrimEnd('/')
    }
    $status = Request-Json GET '/api/local-core/status' $headers $null
    if ($status.state -ne 'running') { throw 'Mirrage Core did not report a running runtime.' }
    if ($SmokeOnly -and ($status.services.camera -ne 'off' -or $status.services.microphone -ne 'off')) {
        throw 'A sensor was not off in the fresh isolated Core store.'
    }
    return $status
}

function Repair-CoreWorker([string]$kind) {
    # Restore only the failed child. Bound all automatic retries for this launch.
    if ($workers[$kind] -and -not $workers[$kind].HasExited) { return }
    while ([int]$coreRestarts[$kind] -lt 3) {
        $attempt = [int]$coreRestarts[$kind] + 1
        $coreRestarts[$kind] = $attempt
        Write-Warning "Core $kind stopped. Recovery attempt $attempt of 3."
        Start-Sleep -Seconds $attempt
        try {
            if ($kind -eq 'backend') {
                Lock-SavedMirrorSessions
            }
            # A different app may have claimed the port; never adopt or stop it.
            $port = if ($kind -eq 'backend') { $apiPort } else { $webPort }
            if (Test-PortInUse $port) { throw "Recovery port $port is in use." }
            Start-MirrageWorker $kind $attempt
            return
        } catch {
            if ($workers[$kind] -and -not $workers[$kind].HasExited) {
                Stop-Process -InputObject $workers[$kind] -ErrorAction SilentlyContinue
                $null = $workers[$kind].WaitForExit(2000)
            }
            Write-Warning "Core $kind did not restart. Local diagnostics: $run"
        }
    }
    throw "Core $kind exceeded its recovery limit. Local diagnostics: $run"
}

function Wait-CoreShutdown {
    while ($true) {
        if ([Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq [ConsoleKey]::Enter) { return }
        Repair-CoreWorker 'backend'
        Repair-CoreWorker 'frontend'
        Start-Sleep -Milliseconds 500
    }
}

try {
    if ($Household) {
        Assert-PlainLocalPath (Split-Path -Parent $store)
        Assert-PlainLocalPath $store
        if (-not (Test-Path -LiteralPath $store)) {
            New-Item -ItemType Directory -Path $store -Force | Out-Null
        }
        $lockPath = Join-Path $store 'household.lock'
        Assert-PlainLocalPath $lockPath
        try {
            $householdLock = [IO.File]::Open($lockPath, [IO.FileMode]::OpenOrCreate,
                [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        } catch { throw 'Another Household launcher may be running. Close it before starting again.' }
        foreach ($name in @('pairing.dpapi', 'identity.sqlite3', 'memory.sqlite3', 'passkeys.sqlite3', 'backups')) {
            Assert-PlainLocalPath (Join-Path $store $name)
        }
        Add-Type -AssemblyName System.Security
        $newHousehold = -not (Test-Path -LiteralPath $vaultPath -PathType Leaf)
        $hasDatabase = Test-Path -LiteralPath $environment.MIRRAGE_IDENTITY_DATABASE_PATH -PathType Leaf
        if ($newHousehold -eq $hasDatabase) {
            throw 'Household pairing data and identity database do not match. The launcher stopped without replacing them.'
        }
    }
    foreach ($key in $environment.Keys) {
        $original[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $environment[$key], 'Process')
    }
    Push-Location $run
    try {
        if ($Household -and -not $newHousehold) {
            try {
                $cipher = [IO.File]::ReadAllBytes($vaultPath)
                $clear = [Security.Cryptography.ProtectedData]::Unprotect(
                    $cipher, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
                $credentials = [Text.Encoding]::UTF8.GetString($clear) | ConvertFrom-Json
            } catch { throw 'Household pairing data could not be opened by this Windows account.' }
            finally { if ($clear) { [Array]::Clear($clear, 0, $clear.Length) } }
            Lock-SavedMirrorSessions
        } else {
            $seed = @'
import json
from backend.app.services.identity_store import identity_store
identity_store.initialize()
u = identity_store.create_user(display_name="Mirrage Test Owner", role="owner")
tokens = {"owner_id": u.public_id}
for kind in ("mirror", "phone"):
    e = identity_store.enroll_device(user_public_id=u.public_id, display_name="Test " + kind, device_type=kind, trust_level="trusted")
    tokens[kind] = e.token
    tokens[kind + "_id"] = e.device.public_id
print(json.dumps(tokens))
'@ | & $python -
            if ($LASTEXITCODE) { throw 'Could not set up the local test identities.' }
            $credentials = ($seed | Select-Object -Last 1) | ConvertFrom-Json
            if ($newHousehold) {
                $clear = [Text.Encoding]::UTF8.GetBytes(($credentials | ConvertTo-Json -Compress))
                try {
                    $cipher = [Security.Cryptography.ProtectedData]::Protect(
                        $clear, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
                    $encryptedStaging = $vaultPath + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
                    [IO.File]::WriteAllBytes($encryptedStaging, $cipher)
                    [IO.File]::Move($encryptedStaging, $vaultPath)
                } finally { [Array]::Clear($clear, 0, $clear.Length) }
            }
        }
    } finally { Pop-Location }
    if ($Household -and ($OpenBrowser -or $SmokeOnly)) {
        $random = [Security.Cryptography.RandomNumberGenerator]::Create()
        try {
            $bytes = New-Object byte[] 32
            $random.GetBytes($bytes)
            $bootstrapNonce = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
        } finally { $random.Dispose() }
    }
    Start-MirrageWorker 'backend' 0
    Start-MirrageWorker 'frontend' 0
    $config = (Invoke-WebRequest -UseBasicParsing -Uri ($webProbe + 'src/config.ts') -TimeoutSec 8).Content
    if ($config -notmatch '"VITE_MIRRAGE_DEMO_MODE"\s*:\s*"false"') { throw 'Could not verify that the frontend is not in Demo mode.' }
    $mirror = @{ Authorization = 'Bearer ' + $credentials.mirror }
    $phone = @{ Authorization = 'Bearer ' + $credentials.phone }
    if ($Household) {
        $savedMirror = Request-Json GET '/api/identity/me' $mirror $null
        $savedPhone = Request-Json GET '/api/identity/me' $phone $null
        if ($savedMirror.role -ne 'owner' -or $savedPhone.role -ne 'owner' -or
            $savedMirror.device_type -ne 'mirror' -or $savedPhone.device_type -ne 'phone' -or
            $savedMirror.user_id -ne $credentials.owner_id -or $savedPhone.user_id -ne $credentials.owner_id -or
            $savedMirror.device_id -ne $credentials.mirror_id -or $savedPhone.device_id -ne $credentials.phone_id -or
            $savedMirror.human_session_active) {
            throw 'Household pairing did not match the saved owner and devices.'
        }
        if ($newHousehold) {
            Write-Host 'PASS: Created a separate local Household profile.'
        } else {
            Write-Host 'PASS: Reopened the saved local Household profile, locked.'
        }
    }
    if ($Core) {
        $null = Assert-CoreStatus $mirror
        Write-Host 'PASS: Mirrage Core is running; the isolated launch did not need a browser.'
    }
    if ($Household -and $SmokeOnly) {
        $request = @{ nonce = $bootstrapNonce }
        try {
            $null = Request-Json POST '/api/local-household-bootstrap' @{ Origin = 'http://localhost:1' } $request
            throw 'The startup handoff was available from the wrong origin.'
        } catch {
            if (-not $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 404) { throw }
        }
        $originHeader = @{ Origin = $web.TrimEnd('/') }
        $issued = Request-Json POST '/api/local-household-bootstrap' $originHeader $request
        if ($issued.token -cne $credentials.mirror) { throw 'Startup did not hand off the expected mirror identity.' }
        try {
            $null = Request-Json POST '/api/local-household-bootstrap' $originHeader $request
            throw 'The startup handoff could be replayed.'
        } catch {
            if (-not $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 410) { throw }
        }
        Write-Host 'PASS: Startup handed off the mirror identity once, with no private session.'
    }
    if (-not $Household -or $SmokeOnly) {
        $code = (Request-Json POST '/api/sessions/mirror/start' $mirror @{}).code
        if (-not (Request-Json POST '/api/sessions/mirror/approve' $phone @{ code = $code }).approved) { throw 'Approval was not accepted.' }
        $session = (Request-Json POST '/api/sessions/mirror/claim' $mirror @{ code = $code }).token
        $mirror['X-Mirrage-Human-Session'] = $session
        if (-not (Request-Json GET '/api/identity/me' $mirror $null).human_session_active) { throw 'The test unlock was not active.' }
        $null = Request-Json GET '/api/context/daily' $mirror $null
        if ($OllamaModel) {
            $reply = Request-Json POST '/api/assistant/message' $mirror @{ message = 'Say hello in one short sentence.' }
            if ($reply.provider -ne 'ollama' -or -not $reply.reply) {
                throw 'Mirrage did not receive a real Ollama reply. The local model was not verified.'
            }
            Write-Host "PASS: Mirrage received a real reply from Ollama ($OllamaModel)."
        }
        $null = Request-Json POST '/api/sessions/current/end' $mirror @{}
        try {
            $null = Request-Json GET '/api/context/daily' $mirror $null
            throw 'The private briefing remained accessible after lock.'
        } catch {
            if (-not $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 401) { throw }
        }
        Write-Host 'PASS: Demo disabled, backend healthy, phone approval, private briefing access, and lock revocation.'
    }
    if ($CoreRecoverySmoke) {
        $backendId = $workers.backend.Id
        Stop-Process -InputObject $workers.frontend
        $null = $workers.frontend.WaitForExit(5000)
        $null = Assert-CoreStatus $mirror
        Repair-CoreWorker 'frontend'
        if ($workers.backend.Id -ne $backendId) { throw 'Core restarted its healthy backend unnecessarily.' }
        $frontendId = $workers.frontend.Id
        $null = $mirror.Remove('X-Mirrage-Human-Session')
        $beforeCrashCode = (Request-Json POST '/api/sessions/mirror/start' $mirror @{}).code
        $null = Request-Json POST '/api/sessions/mirror/approve' $phone @{ code = $beforeCrashCode }
        $beforeCrashToken = (Request-Json POST '/api/sessions/mirror/claim' $mirror @{ code = $beforeCrashCode }).token
        $mirror['X-Mirrage-Human-Session'] = $beforeCrashToken
        $null = Request-Json GET '/api/context/daily' $mirror $null
        Stop-Process -InputObject $workers.backend
        $null = $workers.backend.WaitForExit(5000)
        Repair-CoreWorker 'backend'
        $null = Assert-CoreStatus $mirror
        if ($workers.frontend.Id -ne $frontendId) { throw 'Core restarted its healthy display unnecessarily.' }
        try {
            $null = Request-Json GET '/api/context/daily' $mirror $null
            throw 'Private briefing remained accessible with a pre-crash session.'
        } catch {
            if (-not $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 401) { throw }
        }
        try {
            $null = Request-Json POST '/api/local-household-bootstrap' $originHeader $request
            throw 'The previous handoff was reissued after recovery.'
        } catch {
            if (-not $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 410) { throw }
        }
        Write-Host 'PASS: Core recovered from each failed child without restarting its healthy peer.'
        Write-Host 'PASS: Backend recovery rejected the old human session and startup handoff.'
    }
    if (-not $SmokeOnly) {
        Write-Host "Open the local app: $web"
        if ($Desktop) {
            Write-Host 'For the face test: Household Identity > Face recognition lab. Local model assets must be installed.'
        } else {
            Write-Host "Open phone approval in a second tab on this PC: ${web}?phone-approval=1"
            if ($Core) {
                Write-Host 'Core uses a separate local profile and always starts locked.'
            } elseif (-not $Household -or $newHousehold -or $ShowPairingTokens) {
                Write-Host ('Test mirror token: ' + $credentials.mirror)
                Write-Host ('Test phone token:  ' + $credentials.phone)
                Write-Host 'Use Set up enrolled mirror > Unlock with phone. Approve the displayed code in the second tab, then Finish unlock and Lock display.'
            } else {
                Write-Host 'Household starts locked. Use the same browser profile. Pairing tokens are shown only on initial setup or with -ShowPairingTokens.'
            }
        }
        if ($Integrations) {
            Write-Host 'Configured integrations can now be connected from their panels; use disposable/test accounts.'
        } else {
            Write-Host 'Calendar, Spotify and lights are off unless you launch with -Integrations and configure them.'
        }
        if ($LocalVoice -and -not $Core) { Write-Host 'Allow the microphone in your browser, then say Mirrage. Voice input stays on this PC.' }
        if ($OpenBrowser) {
            if ($bootstrapNonce) {
                $query = if ($HelloOnLaunch) { '?owner-hello=1' } else { '' }
                Start-Process ("${web}${query}#household-start=" + $bootstrapNonce)
            }
            else { Start-Process $web }
        }
        if ($Core) {
            Write-Host 'Core stays running if you close the browser. Press Enter here to stop it.'
            Wait-CoreShutdown
        } else {
            $null = Read-Host 'Press Enter to stop the local test'
        }
    }
} finally {
    foreach ($child in $children) {
        if (-not $child.HasExited) { Stop-Process -InputObject $child -ErrorAction SilentlyContinue }
    }
    if ($householdLock) { $householdLock.Dispose() }
    foreach ($key in $original.Keys) {
        [Environment]::SetEnvironmentVariable($key, $original[$key], 'Process')
    }
}
