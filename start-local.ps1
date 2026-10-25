param([switch]$BackendOnly)
$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$backendRoot = Join-Path $projectRoot 'backend'
$photoPython = Join-Path $backendRoot '.photo-venv/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $photoPython)) {
    python -m venv (Join-Path $backendRoot '.photo-venv')
    if ($LASTEXITCODE -ne 0) { throw 'Python 3.10+ is required.' }
    & $photoPython -m pip install -r (Join-Path $backendRoot 'requirements.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Could not install local photo dependencies.' }
}
$ready = $false
try { $health = Invoke-RestMethod 'http://127.0.0.1:8000/api/' -TimeoutSec 3; $ready = !!$health } catch {}
if (-not $ready) {
    Start-Process -FilePath $photoPython -ArgumentList '-m','uvicorn','server:app','--host','127.0.0.1','--port','8000' -WorkingDirectory $backendRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $backendRoot 'local-service.log') -RedirectStandardError (Join-Path $backendRoot 'local-service-error.log') | Out-Null
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        Start-Sleep -Seconds 1
        try { $health = Invoke-RestMethod 'http://127.0.0.1:8000/api/' -TimeoutSec 2; $ready = !!$health; break } catch {}
    }
    if (-not $ready) { throw 'Local service did not start. See backend/local-service-error.log.' }
}
Write-Host 'Local cleanup and classification service is ready on port 8000.'
if (-not $BackendOnly) {
    Set-Location (Join-Path $projectRoot 'frontend')
    $env:EXPO_PUBLIC_BACKEND_URL = 'http://127.0.0.1:8000'
    npx expo start --web --port 8081
}
