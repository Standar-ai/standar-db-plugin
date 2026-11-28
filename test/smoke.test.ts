import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { startFakeServer, jsonEcho, VALID_TOKEN, type FakeServer } from './fake-server';

const ROOT = join(__dirname, '..');
const BUNDLE = join(ROOT, 'dist', 'bridge.js');

beforeAll(() => {
  execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'pipe' });
}, 60_000);

function runBundle(env: Record<string, string>, stdinLines: string[]) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [BUNDLE], {
      env: { PATH: process.env.PATH ?? '', ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    for (const l of stdinLines) child.stdin.write(l + '\n');
    child.stdin.end();
  });
}

describe('dist/bridge.js (humo)', () => {
  it('sin variables sale con código distinto de 0 y mensaje claro en stderr', async () => {
    const r = await runBundle({}, []);
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain('DB_MCP_URL');
    expect(r.stdout).toBe('');
  });

  it('sin token sale con error nombrando DB_MCP_TOKEN', async () => {
    const r = await runBundle({ DB_MCP_URL: 'https://db-mcp.staging.standar.ai/mcp' }, []);
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain('DB_MCP_TOKEN');
  });

  it('reenvía una petición real contra el servidor falso y devuelve la respuesta por stdout', async () => {
    let server: FakeServer | undefined;
    try {
      server = await startFakeServer();
      server.respond(jsonEcho);
      const r = await runBundle(
        { DB_MCP_URL: server.url, DB_MCP_TOKEN: `  ${VALID_TOKEN}\n`, DB_MCP_ALLOW_LOCAL: '1' },
        [JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { a: 1 } })],
      );
      expect(r.code).toBe(0);
      expect(server.requests[0].headers.authorization).toBe(`Bearer ${VALID_TOKEN}`);
      expect(JSON.parse(r.stdout.trim())).toEqual({ jsonrpc: '2.0', id: 1, result: { echo: { a: 1 } } });
      expect(r.stdout).not.toContain(VALID_TOKEN);
      expect(r.stderr).not.toContain(VALID_TOKEN);
    } finally {
      await server?.close();
    }
  });
});
