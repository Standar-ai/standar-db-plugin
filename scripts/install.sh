#!/usr/bin/env bash
# Instala el puente de Standar DB para Codex y Claude Code (macOS / Linux).
# Uso: DB_MCP_TOKEN=... bash install.sh
# El token se lee del entorno; nunca se escribe en un archivo de configuración.
set -euo pipefail

REPO="Standar-ai/standar-db-plugin"
VERSION="${VERSION:-latest}"
ENV_NAME="staging"
URL="https://db-mcp.${ENV_NAME}.standar.ai/mcp"
DEST="${HOME}/.standar-db"

if [ -z "${DB_MCP_TOKEN:-}" ]; then
  echo "Falta DB_MCP_TOKEN. Exporta tu token y vuelve a ejecutar este script." >&2
  exit 1
fi
case "$DB_MCP_TOKEN" in sdb_${ENV_NAME}_*) ;; *) echo "El token no es válido para este entorno." >&2; exit 1;; esac
command -v node >/dev/null || { echo "Necesitas Node.js LTS (node -v)." >&2; exit 1; }

mkdir -p "$DEST"
base="https://github.com/${REPO}/releases"
if [ "$VERSION" = "latest" ]; then dl="${base}/latest/download"; else dl="${base}/download/${VERSION}"; fi
curl -fsSL "$dl/bridge.js" -o "$DEST/bridge.js.tmp"
curl -fsSL "$dl/SHA256SUMS" -o "$DEST/SHA256SUMS.tmp"
expected="$(grep ' bridge.js$' "$DEST/SHA256SUMS.tmp" | awk '{print $1}')"
actual="$(shasum -a 256 "$DEST/bridge.js.tmp" | awk '{print $1}')"
[ -n "$expected" ] && [ "$expected" = "$actual" ] || { echo "Checksum no coincide; no se instala." >&2; rm -f "$DEST"/*.tmp; exit 1; }
mv -f "$DEST/bridge.js.tmp" "$DEST/bridge.js"; mv -f "$DEST/SHA256SUMS.tmp" "$DEST/SHA256SUMS"
echo "Puente instalado en $DEST/bridge.js"

# Codex: bloque idempotente en config.toml; el token viene de DB_MCP_TOKEN.
codex_home="${CODEX_HOME:-$HOME/.codex}"
mkdir -p "$codex_home"
cfg="$codex_home/config.toml"
touch "$cfg"
python3 - "$cfg" "$DEST/bridge.js" "$URL" <<'PY'
import sys,re
cfg,bridge,url=sys.argv[1:4]
s=open(cfg).read()
out=[]; skip=False
for line in s.split("\n"):
    if re.match(r'^\[', line):
        skip = bool(re.match(r'^\[mcp_servers\.standar-db-staging(\.env)?\]\s*$', line))
    if not skip: out.append(line)
s="\n".join(out)
s=s.rstrip()+f'''

[mcp_servers.standar-db-staging]
command = "node"
args = ["{bridge}"]
env_vars = ["DB_MCP_TOKEN"]

[mcp_servers.standar-db-staging.env]
DB_MCP_URL = "{url}"
'''
open(cfg,'w').write(s)
PY
echo "Codex configurado en $cfg"

# Claude Code (si está instalado): servidor de usuario; el token se pasa por entorno.
if command -v claude >/dev/null; then
  claude mcp remove standar-db-staging -s user >/dev/null 2>&1 || true
  claude mcp add -s user standar-db-staging -e DB_MCP_URL="$URL" -e DB_MCP_TOKEN="$DB_MCP_TOKEN" -- node "$DEST/bridge.js" >/dev/null
  echo "Claude Code configurado (servidor standar-db-staging)."
fi
echo "Listo. Reinicia Codex o Claude Code."
