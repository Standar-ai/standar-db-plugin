# Standar DB plugin

Permite a Claude (Desktop, Claude Code) y Codex consultar, en modo **solo lectura**, las bases de datos de Standar a través del servicio `db-mcp`.

Este repositorio contiene solo el **puente** (cliente). El servicio no está en este repo, y la seguridad real está en el token personal, la red y los permisos de la base de datos.

## Requisitos

- Un token personal que te entrega el equipo (empieza por `sdb_staging_`).
- Para Claude Code y Codex: Node.js LTS (`node -v`).

## Claude Desktop (sin terminal)

1. Descarga `standar-db-staging.mcpb` desde la última versión en *Releases*.
2. Doble clic para instalar.
3. Pega tu token cuando la aplicación lo pida y reinicia Claude Desktop.

## Claude Code

Ver `packaging/mcp.json.example`: define `DB_MCP_URL` y `DB_MCP_TOKEN` (variable de entorno, no escribas el token en el archivo).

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
