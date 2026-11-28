import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest {
  method: string;
  headers: IncomingMessage['headers'];
  body: string;
}

export interface FakeServer {
  url: string;
  requests: RecordedRequest[];
  /** Responde según el cuerpo recibido; devuelve la función que decide la respuesta. */
  respond: (fn: Responder) => void;
  close: () => Promise<void>;
}

export type Responder = (req: RecordedRequest, res: ServerResponse) => void;

export const VALID_TOKEN = 'sdb_staging_fake-token-123';

/** Servidor HTTP falso en loopback. Valida Bearer y delega en `responder`. */
export async function startFakeServer(): Promise<FakeServer> {
  const requests: RecordedRequest[] = [];
  let responder: Responder = (_req, res) => {
    res.writeHead(500).end();
  };

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const rec: RecordedRequest = {
        method: req.method ?? '',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(rec);
      if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end('{"error":"unauthorized"}');
        return;
      }
      responder(rec, res);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}/mcp`,
    requests,
    respond: (fn) => {
      responder = fn;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Respuesta JSON-RPC por defecto: eco de params. */
export function jsonEcho(req: RecordedRequest, res: ServerResponse): void {
  const msg = JSON.parse(req.body) as { id?: unknown; params?: unknown };
  if (msg.id === undefined) {
    res.writeHead(202).end();
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { echo: msg.params ?? null } }));
}
