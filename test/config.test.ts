import { describe, it, expect } from 'vitest';
import { loadConfig, ConfigError } from '../src/config';

const STAGING_URL = 'https://db-mcp.staging.standar.ai/mcp';
const PROD_URL = 'https://db-mcp.standar.ai/mcp';
const STAGING_TOKEN = 'sdb_staging_abcDEF123';
const PROD_TOKEN = 'sdb_production_xyz789';

function expectConfigError(env: Record<string, string | undefined>): ConfigError {
  let caught: unknown;
  try {
    loadConfig(env);
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(ConfigError);
  return caught as ConfigError;
}

describe('loadConfig: presencia de variables (U10)', () => {
  it('falla si falta DB_MCP_TOKEN y nombra la variable', () => {
    const err = expectConfigError({ DB_MCP_URL: STAGING_URL });
    expect(err.message).toContain('DB_MCP_TOKEN');
  });

  it('falla si falta DB_MCP_URL y nombra la variable', () => {
    const err = expectConfigError({ DB_MCP_TOKEN: STAGING_TOKEN });
    expect(err.message).toContain('DB_MCP_URL');
  });

  it('un token solo de espacios cuenta como ausente', () => {
    const err = expectConfigError({ DB_MCP_URL: STAGING_URL, DB_MCP_TOKEN: ' \n\t ' });
    expect(err.message).toContain('DB_MCP_TOKEN');
  });
});

describe('loadConfig: recorte del token (U11)', () => {
  it('recorta espacios y saltos de línea al pegar', () => {
    const cfg = loadConfig({
      DB_MCP_URL: STAGING_URL,
      DB_MCP_TOKEN: `  \n${STAGING_TOKEN}\r\n  `,
    });
    expect(cfg.token).toBe(STAGING_TOKEN);
    expect(cfg.url).toBe(STAGING_URL);
  });
});

describe('loadConfig: coincidencia token/URL (U10, U24)', () => {
  it('rechaza token de production con URL de staging, sin imprimir el token', () => {
    const err = expectConfigError({ DB_MCP_URL: STAGING_URL, DB_MCP_TOKEN: PROD_TOKEN });
    expect(err.message).toContain('production');
    expect(err.message).toContain('staging');
    expect(err.message).not.toContain(PROD_TOKEN);
    expect(err.message).not.toContain('xyz789');
  });

  it('rechaza token de staging con URL de production', () => {
    const err = expectConfigError({ DB_MCP_URL: PROD_URL, DB_MCP_TOKEN: STAGING_TOKEN });
    expect(err.message).toContain('staging');
    expect(err.message).toContain('production');
    expect(err.message).not.toContain(STAGING_TOKEN);
  });

  it('acepta token y URL del mismo ambiente', () => {
    expect(loadConfig({ DB_MCP_URL: PROD_URL, DB_MCP_TOKEN: PROD_TOKEN })).toEqual({
      url: PROD_URL,
      token: PROD_TOKEN,
    });
  });
});

describe('loadConfig: formato del token', () => {
  it('rechaza prefijo distinto de sdb_<env>_', () => {
    const err = expectConfigError({ DB_MCP_URL: STAGING_URL, DB_MCP_TOKEN: 'sk_staging_abc' });
    expect(err.message).toContain('DB_MCP_TOKEN');
    expect(err.message).not.toContain('sk_staging_abc');
  });

  it('rechaza un entorno de token desconocido', () => {
    const err = expectConfigError({ DB_MCP_URL: STAGING_URL, DB_MCP_TOKEN: 'sdb_dev_abc' });
    expect(err.message).not.toContain('sdb_dev_abc');
  });

  it('rechaza token sin cuerpo tras el prefijo', () => {
    expectConfigError({ DB_MCP_URL: STAGING_URL, DB_MCP_TOKEN: 'sdb_staging_' });
  });
});

describe('loadConfig: formato de la URL', () => {
  it('rechaza la URL de ejemplo sin entorno en el host', () => {
    const err = expectConfigError({
      DB_MCP_URL: 'https://db-mcp.evil.example.test/mcp',
      DB_MCP_TOKEN: STAGING_TOKEN,
    });
    expect(err.message).toContain('DB_MCP_URL');
    expect(err.message).not.toContain('evil.example.test');
  });

  it('rechaza entorno fuera de {staging, production}', () => {
    expectConfigError({
      DB_MCP_URL: 'https://db-mcp.dev.standar.ai/mcp',
      DB_MCP_TOKEN: 'sdb_dev_abc',
    });
  });

  it('rechaza ruta distinta de /mcp', () => {
    expectConfigError({
      DB_MCP_URL: 'https://db-mcp.staging.standar.ai/otra',
      DB_MCP_TOKEN: STAGING_TOKEN,
    });
  });

  it('rechaza dominio distinto del patrón db-mcp', () => {
    expectConfigError({
      DB_MCP_URL: 'https://api.staging.standar.ai/mcp',
      DB_MCP_TOKEN: STAGING_TOKEN,
    });
  });

  it('rechaza http fuera de localhost (U10 https obligatorio)', () => {
    const err = expectConfigError({
      DB_MCP_URL: 'http://db-mcp.staging.standar.ai/mcp',
      DB_MCP_TOKEN: STAGING_TOKEN,
    });
    expect(err.message).toContain('https');
  });

  it('rechaza una URL que no parsea', () => {
    expectConfigError({ DB_MCP_URL: 'no es una url', DB_MCP_TOKEN: STAGING_TOKEN });
  });

  it('acepta localhost y 127.0.0.1 en http para pruebas', () => {
    expect(
      loadConfig({ DB_MCP_URL: 'http://127.0.0.1:4010/mcp', DB_MCP_TOKEN: STAGING_TOKEN, DB_MCP_ALLOW_LOCAL: '1' }).url,
    ).toBe('http://127.0.0.1:4010/mcp');
    expect(
      loadConfig({ DB_MCP_URL: 'http://localhost:4010/mcp', DB_MCP_TOKEN: PROD_TOKEN, DB_MCP_ALLOW_LOCAL: '1' }).url,
    ).toBe('http://localhost:4010/mcp');
  });
});


describe('hosts exactos y localhost con opt-in', () => {
  it('rechaza un db-mcp.* de otro dominio aunque empiece igual', () => {
    expect(() => loadConfig({ DB_MCP_URL: 'https://db-mcp.staging.evil.example.com/mcp', DB_MCP_TOKEN: STAGING_TOKEN })).toThrow();
  });
  it('rechaza localhost sin DB_MCP_ALLOW_LOCAL=1', () => {
    expect(() => loadConfig({ DB_MCP_URL: 'http://127.0.0.1:4010/mcp', DB_MCP_TOKEN: STAGING_TOKEN })).toThrow(/DB_MCP_ALLOW_LOCAL/);
  });
});
