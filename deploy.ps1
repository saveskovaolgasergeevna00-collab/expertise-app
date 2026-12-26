$ErrorActionPreference = "Continue"
foreach ($pkg in @("Git.Git","Python.Python.3.12","OpenJS.NodeJS.LTS","Docker.DockerDesktop","Ollama.Ollama")) {
  winget list --id $pkg -e *> $null
  if ($LASTEXITCODE -ne 0) { winget install --id $pkg -e --accept-source-agreements --accept-package-agreements }
}
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
if (-not (docker info 2>$null)) {
  Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
  while (-not (docker info 2>$null)) { Start-Sleep -Seconds 3 }
}
if (Get-Command ollama -ErrorAction SilentlyContinue) {
  if (-not (Get-Process ollama -ErrorAction SilentlyContinue)) { Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden }
  Start-Sleep -Seconds 2
  if (-not ((ollama list 2>$null) -match "qwen2.5:1.5b")) { ollama pull qwen2.5:1.5b }
}
if (-not (Test-Path .env)) {
  function New-HexSecret([int]$BytesCount) {
    $bytes = New-Object byte[] $BytesCount
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    return ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
  }
  $p1 = New-HexSecret 16
  $p2 = New-HexSecret 16
  $sk = New-HexSecret 32
  $s = Get-Content .env.example -Raw
  $s = $s -replace 'POSTGRES_PASSWORD=.*', "POSTGRES_PASSWORD=$p1"
  $s = $s -replace 'POSTGRES_APP_PASSWORD=.*', "POSTGRES_APP_PASSWORD=$p2"
  $s = $s -replace 'SECRET_KEY=.*', "SECRET_KEY=$sk"
  $s = $s -replace 'DEMO_MODE=false', 'DEMO_MODE=true'
  $s = $s -replace 'COOKIE_SECURE=true', 'COOKIE_SECURE=false'
  Set-Content .env $s -Encoding UTF8
}
Set-Location frontend
if (-not (Test-Path node_modules)) { npm install --no-audit --no-fund }
npm run build
Set-Location ..
docker compose up -d --build
Start-Sleep -Seconds 3
Start-Process "http://localhost:3000"
