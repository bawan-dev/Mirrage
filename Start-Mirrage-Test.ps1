[CmdletBinding()]
param(
    [switch]$Desktop,
    [switch]$SmokeOnly,
    [switch]$Integrations,
    [switch]$OpenBrowser,
    [string]$OllamaModel,
    [ValidateRange(1024,65535)][int]$ApiPort = 8778,
    [ValidateRange(1024,65535)][int]$WebPort = 8779
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$front = Join-Path $root 'frontend'
$vite = Join-Path $front 'node_modules/vite/bin/vite.js'
$python = (Get-Command python -ErrorAction Stop).Source
$node = (Get-Command node -ErrorAction Stop).Source
if (-not (Test-Path -LiteralPath $vite)) {
    throw 'Frontend dependencies are missing. In the frontend folder, run npm ci, then try again.'
}
$run = Join-Path ([IO.Path]::GetTempPath()) ('mirrage-local-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $run | Out-Null
if ($ApiPort -eq $WebPort) { throw 'Choose different API and frontend ports.' }
foreach ($port in @($apiPort, $webPort)) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
        throw "Port $port is already in use. Stop the earlier local test before starting another."
    }
}
$api = "http://127.0.0.1:$apiPort"
$web = "http://127.0.0.1:$webPort/"
$environment = @{
    PYTHONPATH = $root
    MIRRAGE_APP_ENV = 'development'
    MIRRAGE_IDENTITY_ENABLED = 'true'
    MIRRAGE_IDENTITY_MODE = 'enforced'
    MIRRAGE_IDENTITY_DEV_BYPASS = 'false'
    MIRRAGE_IDENTITY_DATABASE_PATH = (Join-Path $run 'identity.sqlite3')
    MIRRAGE_MEMORY_DATABASE_PATH = (Join-Path $run 'memory.sqlite3')
    MIRRAGE_BACKUP_DIRECTORY = (Join-Path $run 'backups')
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
if ($OllamaModel) {
    $localOllama = 'http://127.0.0.1:11434'
    try {
        $installed = (Invoke-RestMethod -Uri "$localOllama/api/tags" -TimeoutSec 5).models
    } catch { throw 'Ollama is not running on this laptop. Start it, then retry.' }
    if ($OllamaModel -notin @($installed | ForEach-Object { $_.name })) {
        throw "That model is not installed. Run: ollama pull $OllamaModel"
    }
    $environment.MIRRAGE_AI_PROVIDER = 'ollama'
    $environment.MIRRAGE_AI_MODEL = $OllamaModel
    $environment.MIRRAGE_AI_BASE_URL = $localOllama
    $environment.MIRRAGE_AI_FALLBACK_PROVIDER = 'stub'
    $environment.MIRRAGE_AI_TIMEOUT = '90'
}
$original = @{}
$children = @()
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
try {
    foreach ($key in $environment.Keys) {
        $original[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $environment[$key], 'Process')
    }
    Push-Location $run
    try {
        $seed = @'
import json
from backend.app.services.identity_store import identity_store
identity_store.initialize()
u = identity_store.create_user(display_name="Mirrage Test Owner", role="owner")
tokens = {}
for kind in ("mirror", "phone"):
    e = identity_store.enroll_device(user_public_id=u.public_id, display_name="Test " + kind, device_type=kind, trust_level="trusted")
    tokens[kind] = e.token
print(json.dumps(tokens))
'@ | & $python -
        if ($LASTEXITCODE) { throw 'Could not set up the disposable test identities.' }
        $credentials = ($seed | Select-Object -Last 1) | ConvertFrom-Json
    } finally { Pop-Location }
    $backend = Start-Process -FilePath $python -ArgumentList @('-m','uvicorn','backend.app.main:app','--host','127.0.0.1','--port',"$apiPort",'--timeout-graceful-shutdown','2') -WorkingDirectory $run -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $run 'backend.out') -RedirectStandardError (Join-Path $run 'backend.err')
    $children += $backend
    $null = Wait-ForLocalUrl "$api/api/health" $backend
    $frontend = Start-Process -FilePath $node -ArgumentList @('node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',"$webPort",'--strictPort','--mode','local-bench') -WorkingDirectory $front -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $run 'frontend.out') -RedirectStandardError (Join-Path $run 'frontend.err')
    $children += $frontend
    $null = Wait-ForLocalUrl $web $frontend
    $config = (Invoke-WebRequest -UseBasicParsing -Uri ($web + 'src/config.ts') -TimeoutSec 8).Content
    if ($config -notmatch '"VITE_MIRRAGE_DEMO_MODE"\s*:\s*"false"') { throw 'Could not verify that the frontend is not in Demo mode.' }
    $mirror = @{ Authorization = 'Bearer ' + $credentials.mirror }
    $phone = @{ Authorization = 'Bearer ' + $credentials.phone }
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
    if (-not $SmokeOnly) {
        Write-Host "Open the local app: $web"
        if ($Desktop) {
            Write-Host 'For the face test: Household Identity > Face recognition lab. Local model assets must be installed.'
        } else {
            Write-Host "Open phone approval in a second tab on this PC: ${web}?phone-approval=1"
            Write-Host ('Test mirror token: ' + $credentials.mirror)
            Write-Host ('Test phone token:  ' + $credentials.phone)
            Write-Host 'Use Set up enrolled mirror > Unlock with phone. Approve the displayed code in the second tab, then Finish unlock and Lock display.'
        }
        if ($Integrations) {
            Write-Host 'Configured integrations can now be connected from their panels; use disposable/test accounts.'
        } else {
            Write-Host 'Calendar, Spotify and lights are off unless you launch with -Integrations and configure them.'
        }
        if ($OpenBrowser) { Start-Process $web }
        $null = Read-Host 'Press Enter to stop the local test'
    }
} finally {
    foreach ($child in $children) {
        if (-not $child.HasExited) { Stop-Process -InputObject $child -ErrorAction SilentlyContinue }
    }
    foreach ($key in $original.Keys) {
        [Environment]::SetEnvironmentVariable($key, $original[$key], 'Process')
    }
}
