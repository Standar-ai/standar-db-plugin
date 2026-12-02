# Standar DB plugin

Permite a Claude (Desktop, Claude Code) y Codex consultar, en modo **solo lectura**, las bases de datos de Standar a través del servicio `db-mcp`.

Este repositorio contiene solo el **puente** (cliente). El servicio no está en este repo, y la seguridad real está en el token personal, la red y los permisos de la base de datos.

## Requisitos

- Un token personal que te entrega el equipo.
- Para Claude Code y Codex: Node.js LTS (`node -v`).

## Instalación rápida (Codex y Claude Code)

macOS / Linux:

```sh
export DB_MCP_TOKEN=...   # tu token
curl -fsSL https://github.com/Standar-ai/standar-db-plugin/releases/latest/download/install.sh | bash
```

Windows (PowerShell):

```powershell
$env:DB_MCP_TOKEN = "..."
irm https://github.com/Standar-ai/standar-db-plugin/releases/latest/download/install.ps1 | iex
```

El instalador descarga `bridge.js`, verifica su SHA-256 y configura Codex y Claude Code. El token no se guarda en ningún archivo de configuración.

## Entornos

- **staging:** `https://db-mcp.staging.standar.ai/mcp` (paquete `standar-db-staging.mcpb`).
- **producción:** `https://db-mcp.standar.ai/mcp` (paquete `standar-db-production.mcpb`).

Cada token funciona solo en el entorno para el que se emitió. Un token de staging en producción recibe 401.

## Skill para agentes

El instalador también instala la skill `standar-db` en `~/.claude/skills/`. Enseña a Claude a elegir la herramienta, escribir consultas acotadas y explicar los errores. Para instalarla a mano, copia `SKILL.md` de la release a `~/.claude/skills/standar-db/`.

## Verificación de la descarga

Cada release incluye `SHA256SUMS` y `SHA256SUMS.sig` (firma Ed25519). El instalador verifica la firma con la clave pública de `scripts/release-public.pem` antes de instalar nada. Para comprobarlo a mano:

```sh
shasum -a 256 -c SHA256SUMS
```

## Claude Desktop (sin terminal)

1. Descarga `standar-db-staging.mcpb` desde la última versión en *Releases*.
2. Doble clic para instalar.
3. Pega tu token cuando la aplicación lo pida y reinicia Claude Desktop.

## Claude Code

El instalador guarda solo la referencia `${DB_MCP_TOKEN}`; el valor del token queda fuera de la configuración. Exporta la variable antes de abrir Claude Code.

Lo hace el instalador. Manual: ver `packaging/mcp.json.example`: define `DB_MCP_URL` y `DB_MCP_TOKEN` (variable de entorno, no escribas el token en el archivo).

## Codex

Ver `packaging/codex-config.toml.example`. El token va en la variable de entorno `DB_MCP_TOKEN`.

## Desarrollo

```sh
npm ci
npm test
npm run build   # genera dist/bridge.js
```

## Seguridad

- No compartas tu token. Si lo pierdes, avisa al equipo para revocarlo.
- El puente solo acepta `https://…/mcp` (o localhost para pruebas) y rechaza tokens de otro entorno.

## Problemas frecuentes

- **Desktop: "Invalid manifest: user_config"**: descarga de nuevo el `.mcpb` del release; las versiones anteriores a 0.1.0 no cumplían el esquema.
- **"token rechazado o revocado"**: el token caducó (7 días en las pruebas) o se revocó. Pide uno nuevo al equipo.
- **"El token no es válido para este entorno"**: el token es de otro entorno (staging o producción).
