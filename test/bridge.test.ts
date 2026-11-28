import { describe, it, expect, afterEach, vi } from 'vitest';
import { PassThrough, Writable } from 'node:stream';
import { runBridge } from '../src/bridge';
import { startFakeServer, jsonEcho, VALID_TOKEN, type FakeServer } from './fake-server';

const TOKEN = VALID_TOKEN;

class Collector extends Writable {
  data = '';
  _write(chunk: Buffer, _enc: BufferEncoding, cb: () => void) {
    this.data += chunk.toString('utf8');
    cb();
  }
}

interface Session {
  stdin: PassThrough;
  stdout: Collector;
  stderr: Collector;
  done: Promise<void>;
}

function startBridge(url: string, opts: { timeoutMs?: number; token?: string } = {}): Session {
  const stdin = new PassThrough();
  const stdout = new Collector();
  const stderr = new Collector();
  const done = runBridge({
    url,
    token: opts.token ?? TOKEN,
    stdin,
    stdout,
    stderr,
    timeoutMs: opts.timeoutMs,
  });
  return { stdin, stdout, stderr, done };
}

/** Envía líneas JSON-RPC, cierra stdin y espera a que el puente termine. */
async function run(url: string, lines: string[], opts?: { timeoutMs?: number; token?: string }) {
  const s = startBridge(url, opts);
  for (const l of lines) s.stdin.write(l + '\n');
  s.stdin.end();
  await s.done;
  return {
    out: s.stdout.data.split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    stdout: s.stdout.data,
    stderr: s.stderr.data,
  };
}

let server: FakeServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('reenvío HTTP (4.2.1)', () => {
  it('reenvía el cuerpo JSON-RPC sin alterarlo y envía Bearer', async () => {
    server = await startFakeServer();
    server.respond(jsonEcho);
    const req = { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'run_query', arguments: { sql: 'SELECT 1' } } };

    const r = await run(server.url, [JSON.stringify(req)]);

    expect(server.requests).toHaveLength(1);
    expect(server.requests[0].method).toBe('POST');
    expect(server.requests[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(server.requests[0].headers['content-type']).toContain('application/json');
    expect(server.requests[0].headers.accept).toContain('text/event-stream');
    expect(JSON.parse(server.requests[0].body)).toEqual(req);
    expect(r.out).toEqual([{ jsonrpc: '2.0', id: 7, result: { echo: req.params } }]);
  });

  it('una notificación (sin id) se reenvía y no produce salida', async () => {
    server = await startFakeServer();
    server.respond(jsonEcho);
    const r = await run(server.url, [JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })]);
    expect(server.requests).toHaveLength(1);
    expect(r.stdout).toBe('');
  });

  it('reenvía el header mcp-session-id devuelto por el servidor', async () => {
    server = await startFakeServer();
    server.respond((req, res) => {
      const msg = JSON.parse(req.body) as { id?: number };
      res.writeHead(200, {
        'content-type': 'application/json',
        ...(msg.id === 1 ? { 'mcp-session-id': 'sess-abc' } : {}),
      });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }));
    });
    // Como un cliente MCP real: espera la respuesta a initialize antes de seguir.
    const s = startBridge(server.url);
    s.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
    await vi.waitFor(() => expect(s.stdout.data).toContain('"id":1'));
    s.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
    s.stdin.end();
    await s.done;
    expect(server.requests[1].headers['mcp-session-id']).toBe('sess-abc');
  });
});

describe('respuesta SSE (4.2.1)', () => {
  it('convierte cada evento data: del stream en una línea JSON-RPC en stdout', async () => {
    server = await startFakeServer();
    server.respond((req, res) => {
      const msg = JSON.parse(req.body) as { id: number };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': keep-alive\n\n');
      res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { p: 1 } })}\n\n`);
      res.end(`data: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { ok: true } })}\n\n`);
    });

    const r = await run(server.url, [JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: {} })]);

    expect(r.out).toEqual([
      { jsonrpc: '2.0', method: 'notifications/progress', params: { p: 1 } },
      { jsonrpc: '2.0', id: 3, result: { ok: true } },
    ]);
  });

  it('un evento SSE partido en varios trozos se reensambla', async () => {
    server = await startFakeServer();
    server.respond((req, res) => {
      const msg = JSON.parse(req.body) as { id: number };
      const payload = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { big: 'x'.repeat(5000) } });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${payload.slice(0, 1000)}`);
      setTimeout(() => res.end(`${payload.slice(1000)}\n\n`), 20);
    });
    const r = await run(server.url, [JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call' })]);
    expect(r.out).toHaveLength(1);
    expect(r.out[0].id).toBe(9);
    expect(r.out[0].result.big).toHaveLength(5000);
  });
});

describe('errores HTTP del servidor (4.2.4)', () => {
  const cases: Array<[number, string]> = [
    [401, 'token rechazado o revocado'],
    [429, 'demasiadas consultas, reintenta'],
    [503, 'servicio no disponible'],
    [413, 'consulta demasiado grande'],
  ];

  for (const [status, text] of cases) {
    it(`${status} se devuelve como error JSON-RPC con el id original y mensaje en español`, async () => {
      server = await startFakeServer();
      server.respond((_req, res) => {
        res.writeHead(status, { 'content-type': 'text/plain' }).end('detalle interno del servidor');
      });
      const r = await run(server.url, [JSON.stringify({ jsonrpc: '2.0', id: 42, method: 'tools/call' })], {
        token: TOKEN,
      });
      expect(r.out).toHaveLength(1);
      expect(r.out[0].jsonrpc).toBe('2.0');
      expect(r.out[0].id).toBe(42);
      expect(r.out[0].error.message).toContain(text);
      expect(r.out[0].error.data).toEqual({ httpStatus: status });
      // No se reenvía el cuerpo de error del servidor al cliente.
      expect(r.stdout).not.toContain('detalle interno');
    });
  }

  it('un 401 real del servidor (token inválido) llega como error legible', async () => {
    server = await startFakeServer();
    server.respond(jsonEcho);
    const r = await run(server.url, [JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/list' })], {
      token: 'sdb_staging_otro-token',
    });
    expect(r.out[0].error.message).toContain('token rechazado o revocado');
  });

  it('un error HTTP de una notificación no produce salida', async () => {
    server = await startFakeServer();
    server.respond((_req, res) => res.writeHead(503).end());
    const r = await run(server.url, [JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled' })]);
    expect(r.stdout).toBe('');
  });

  it('un fallo de red devuelve error JSON-RPC con el id', async () => {
    server = await startFakeServer();
    const url = server.url;
    await server.close();
    server = undefined;
    const r = await run(url, [JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/list' })]);
    expect(r.out).toHaveLength(1);
    expect(r.out[0].id).toBe(11);
    expect(r.out[0].error.message).toContain('no se pudo conectar');
  });

  it('un servidor que no responde agota el tiempo y devuelve error', async () => {
    server = await startFakeServer();
    server.respond(() => {
      /* no responde */
    });
    const r = await run(server.url, [JSON.stringify({ jsonrpc: '2.0', id: 12, method: 'tools/call' })], {
      timeoutMs: 100,
    });
    expect(r.out[0].id).toBe(12);
    expect(r.out[0].error.message).toContain('tiempo de espera');
  });

  it('no sigue redirecciones (el Bearer no viaja a otro origen)', async () => {
    server = await startFakeServer();
    server.respond((_req, res) => {
      res.writeHead(302, { location: 'http://127.0.0.1:9/mcp' }).end();
    });
    const r = await run(server.url, [JSON.stringify({ jsonrpc: '2.0', id: 13, method: 'tools/list' })]);
    expect(r.out[0].id).toBe(13);
    expect(r.out[0].error).toBeDefined();
  });
});

describe('framing stdio', () => {
  it('una línea JSON inválida produce error -32700 y el puente sigue funcionando', async () => {
    server = await startFakeServer();
    server.respond(jsonEcho);
    const r = await run(server.url, [
      '{no es json',
      JSON.stringify({ jsonrpc: '2.0', id: 21, method: 'tools/list' }),
    ]);
    expect(r.out[0]).toMatchObject({ id: null, error: { code: -32700 } });
    expect(r.out[1]).toMatchObject({ id: 21 });
  });
});

describe('el token nunca aparece en stdout ni stderr (4.2, prueba explícita)', () => {
  it('ni en éxito, ni en errores HTTP, ni en fallos de red', async () => {
    server = await startFakeServer();
    let step = 0;
    server.respond((req, res) => {
      step++;
      if (step === 1) return jsonEcho(req, res);
      if (step === 2) return res.writeHead(429).end();
      if (step === 3) return res.writeHead(503).end();
      return res.writeHead(500, { 'content-type': 'text/plain' }).end(`token=${TOKEN}`);
    });
    const r = await run(server.url, [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'a' }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'b' }),
      JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'c' }),
      JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'd' }),
      'basura {',
    ]);
    expect(r.out.length).toBeGreaterThanOrEqual(4);
    expect(r.stdout).not.toContain(TOKEN);
    expect(r.stdout).not.toContain('fake-token-123');
    expect(r.stderr).not.toContain(TOKEN);
    expect(r.stderr).not.toContain('fake-token-123');
  });
});
