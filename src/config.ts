// Validación de configuración al arrancar (spec §4.2, U10, U11, U24).
// Los mensajes nunca incluyen el valor del token ni de la URL.

export class ConfigError extends Error {}

export interface BridgeConfig {
  url: string;
  token: string;
}

type Env = 'staging' | 'production';
const TOKEN_RE = /^sdb_(staging|production)_\S+$/;
const HOST_RE = /^db-mcp\.(staging|production)\.[a-z0-9.-]+$/;
const LOOPBACK = new Set(['localhost', '127.0.0.1']);

function requireVar(env: Record<string, string | undefined>, name: string, hint: string): string {
  const value = (env[name] ?? '').trim();
  if (!value) {
    throw new ConfigError(`Falta la variable ${name}. ${hint}`);
  }
  return value;
}

function parseUrl(raw: string): { url: string; env: Env | null } {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ConfigError(
      'DB_MCP_URL no es una URL válida. Formato esperado: https://db-mcp.<staging|production>.<dominio>/mcp',
    );
  }

  if (LOOPBACK.has(parsed.hostname)) {
    // Solo para pruebas locales: el entorno no se deduce del host.
    if (parsed.pathname !== '/mcp' || parsed.username || parsed.password) {
      throw new ConfigError('DB_MCP_URL debe terminar en /mcp y no llevar credenciales.');
    }
    return { url: parsed.toString(), env: null };
  }

  if (parsed.protocol !== 'https:') {
    throw new ConfigError('DB_MCP_URL debe usar https.');
  }
  const match = HOST_RE.exec(parsed.hostname);
  if (!match || parsed.pathname !== '/mcp' || parsed.username || parsed.password || parsed.search) {
    throw new ConfigError(
      'DB_MCP_URL no tiene el formato esperado: https://db-mcp.<staging|production>.<dominio>/mcp',
    );
  }
  return { url: parsed.toString(), env: match[1] as Env };
}

function parseToken(raw: string): { token: string; env: Env } {
  const match = TOKEN_RE.exec(raw);
  if (!match) {
    throw new ConfigError(
      'DB_MCP_TOKEN no tiene el formato esperado (debe empezar por sdb_staging_ o sdb_production_).',
    );
  }
  return { token: raw, env: match[1] as Env };
}

export function loadConfig(env: Record<string, string | undefined>): BridgeConfig {
  const rawUrl = requireVar(
    env,
    'DB_MCP_URL',
    'Indica la URL del servidor: https://db-mcp.<staging|production>.<dominio>/mcp',
  );
  const rawToken = requireVar(
    env,
    'DB_MCP_TOKEN',
    'Indica el token que te entregó el administrador (sdb_staging_… o sdb_production_…).',
  );

  const { url, env: urlEnv } = parseUrl(rawUrl);
  const { token, env: tokenEnv } = parseToken(rawToken);

  if (urlEnv !== null && urlEnv !== tokenEnv) {
    throw new ConfigError(
      `este token es de ${tokenEnv} y la URL es de ${urlEnv}. Usa un token del mismo ambiente que DB_MCP_URL.`,
    );
  }
  return { url, token };
}
