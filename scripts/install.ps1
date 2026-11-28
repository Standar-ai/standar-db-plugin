# Instala el puente de Standar DB para Codex y Claude Code (Windows).
# Uso (PowerShell): $env:DB_MCP_TOKEN = "..."; .\install.ps1
# El token se lee del entorno; nunca se escribe en un archivo de configuración.
$ErrorActionPreference = 'Stop'

$Repo = 'Standar-ai/standar-db-plugin'
$EnvName = 'staging'
$Url = "https://db-mcp.$EnvName.standar.ai/mcp"
$Dest = Join-Path $env:USERPROFILE '.standar-db'

if (-not $env:DB_MCP_TOKEN) { throw 'Falta DB_MCP_TOKEN. Define la variable y vuelve a ejecutar.' }
if (-not $env:DB_MCP_TOKEN.StartsWith("sdb_${EnvName}_")) { throw "El token no es válido para este entorno." }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Necesitas Node.js LTS (node -v).' }

New-Item -ItemType Directory -Force -Path $Dest | Out-Null
$base = "https://github.com/$Repo/releases/latest/download"
Invoke-WebRequest -Uri "$base/bridge.js" -OutFile "$Dest\bridge.js.tmp" -UseBasicParsing
Invoke-WebRequest -Uri "$base/SHA256SUMS" -OutFile "$Dest\SHA256SUMS.tmp" -UseBasicParsing
Invoke-WebRequest -Uri "$base/SHA256SUMS.sig" -OutFile "$Dest\SHA256SUMS.sig.tmp" -UseBasicParsing
$pub = @"
-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAoT3e1/EvyKzmTOsbainSUPBApeRes3vi1Kh3dfnH4Bs=
-----END PUBLIC KEY-----
"@
Set-Content -Path "$Dest\release-public.pem" -Value $pub -Encoding ascii
$ok = & node -e "const c=require('crypto'),fs=require('fs'),d=process.argv[1];process.exit(c.verify(null,fs.readFileSync(d+'/SHA256SUMS.tmp'),fs.readFileSync(d+'/release-public.pem'),fs.readFileSync(d+'/SHA256SUMS.sig.tmp'))?0:1)" $Dest
$sigOk = ($LASTEXITCODE -eq 0)
Remove-Item "$Dest\release-public.pem" -ErrorAction SilentlyContinue
if (-not $sigOk) { Remove-Item "$Dest\*.tmp"; throw 'Firma de la release no válida; no se instala.' }
$expected = (Get-Content "$Dest\SHA256SUMS.tmp" | Where-Object { $_ -match ' bridge\.js$' } | ForEach-Object { ($_ -split '\s+')[0] })
$actual = (Get-FileHash "$Dest\bridge.js.tmp" -Algorithm SHA256).Hash.ToLower()
if (-not $expected -or $expected -ne $actual) { Remove-Item "$Dest\*.tmp"; throw 'Checksum no coincide; no se instala.' }
Move-Item -Force "$Dest\bridge.js.tmp" "$Dest\bridge.js"
Move-Item -Force "$Dest\SHA256SUMS.tmp" "$Dest\SHA256SUMS"
Write-Output "Puente instalado en $Dest\bridge.js"

# Codex: bloque idempotente en config.toml.
$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
New-Item -ItemType Directory -Force -Path $codexHome | Out-Null
$cfg = Join-Path $codexHome 'config.toml'
$text = if (Test-Path $cfg) { Get-Content $cfg -Raw } else { '' }
$text = [regex]::Replace($text, '(?s)\r?\n?\[mcp_servers\.standar-db-staging(\.env)?\].*?(?=\r?\n\[(?!mcp_servers\.standar-db-staging)|\z)', '')
$bridge = ($Dest + '\bridge.js') -replace '\\', '/'
$block = @"

[mcp_servers.standar-db-staging]
command = "node"
args = ["$bridge"]
env_vars = ["DB_MCP_TOKEN"]

[mcp_servers.standar-db-staging.env]
DB_MCP_URL = "$Url"
"@
Set-Content -Path $cfg -Value ($text.TrimEnd() + $block) -Encoding UTF8
Write-Output "Codex configurado en $cfg"

# Claude Code (si está instalado).
if (Get-Command claude -ErrorAction SilentlyContinue) {
  claude mcp remove standar-db-staging -s user *> $null
  claude mcp add -s user standar-db-staging -e "DB_MCP_URL=$Url" -e "DB_MCP_TOKEN=\${DB_MCP_TOKEN}" -- node "$Dest\bridge.js" *> $null
  Write-Output 'Claude Code configurado (servidor standar-db-staging).'
}
Write-Output 'Listo. Reinicia Codex o Claude Code.'
