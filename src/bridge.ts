// Puente stdio MCP -> HTTP (streamable HTTP) con Bearer (spec §4.2).
// Reglas: sin caché, sin reintentos (evita duplicar consultas), sin seguir
// redirecciones (el Bearer no viaja a otro origen), el token nunca se imprime.
import type { Readable, Writable } from 'node:stream';
import { ReadBuffer } from '@modelcontextprotocol/sdk/shared/stdio.js';

export interface BridgeOptions {
  url: string;
  token: string;
  stdin: Readable;
  stdout: Writable;
  stderr: Writable;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

type JsonRpcId = string | number | null;
interface JsonRpcMessage {
  jsonrpc?: string;
  id?: JsonRpcId;
  method?: string;
  [key: string]: unknown;
}

const DEFAULT_TIMEOUT_MS = 120_000;
const HTTP_MESSAGES: Record<number, string> = {
  401: 'token rechazado o revocado',
  429: 'demasiadas consultas, reintenta',
  503: 'servicio no disponible',
  413: 'consulta demasiado grande',
};

export function runBridge(opts: BridgeOptions): Promise<void> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const buffer = new ReadBuffer();
  const pending = new Set<Promise<void>>();
  let sessionId: string | undefined;

  const emit = (msg: unknown): void => {
    opts.stdout.write(`${JSON.stringify(msg)}\n`);
  };
  const emitError = (id: JsonRpcId, message: string, data?: Record<string, unknown>): void => {
    emit({ jsonrpc: '2.0', id, error: { code: -32000, message, ...(data ? { data } : {}) } });
  };
  const log = (text: string): void => {
    opts.stderr.write(`db-mcp-bridge: ${text}\n`);
  };

  async function forward(msg: JsonRpcMessage): Promise<void> {
    const id = msg.id;
    const expectsReply = typeof msg.method === 'string' && id !== undefined && id !== null;
    const answered = new Set<unknown>();

    const emitResponse = (item: unknown): void => {
      if (item && typeof item === 'object' && 'id' in item) {
        answered.add((item as { id: unknown }).id);
      }
      emit(item);
    };

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${opts.token}`,
    };
    if (sessionId) headers['mcp-session-id'] = sessionId;

    let res: Response;
    try {
      res = await fetchImpl(opts.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(msg),
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const timedOut = isAbortError(err);
      log(timedOut ? 'tiempo de espera agotado' : 'error de red al contactar el servidor');
      if (expectsReply) {
        emitError(
          id as JsonRpcId,
          timedOut
            ? 'tiempo de espera agotado esperando al servidor de BD MCP'
            : 'no se pudo conectar con el servidor de BD MCP',
        );
      }
      return;
    }

    try {
      const sid = res.headers.get('mcp-session-id');
      if (sid) sessionId = sid;

      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        log(`el servidor respondió HTTP ${res.status}`);
        if (expectsReply) {
          emitError(id as JsonRpcId, HTTP_MESSAGES[res.status] ?? `el servidor respondió HTTP ${res.status}`, {
            httpStatus: res.status,
          });
        }
        return;
      }

      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/event-stream') && res.body) {
        await consumeSse(res.body, (text) => {
          try {
            emitResponse(JSON.parse(text));
          } catch {
            log('evento SSE no válido ignorado');
          }
        });
      } else if (contentType.includes('application/json')) {
        const text = await res.text();
        if (text.trim() !== '') {
          const parsed: unknown = JSON.parse(text);
          for (const item of Array.isArray(parsed) ? parsed : [parsed]) emitResponse(item);
        }
      } else {
        await res.body?.cancel().catch(() => undefined);
      }

      if (expectsReply && !answered.has(id)) {
        emitError(id as JsonRpcId, 'el servidor no devolvió respuesta para esta consulta');
      }
    } catch (err) {
      log(isAbortError(err) ? 'tiempo de espera agotado' : 'respuesta del servidor no válida');
      if (expectsReply && !answered.has(id)) {
        emitError(
          id as JsonRpcId,
          isAbortError(err)
            ? 'tiempo de espera agotado esperando al servidor de BD MCP'
            : 'respuesta del servidor no válida',
        );
      }
    }
  }

  return new Promise<void>((resolve, reject) => {
    opts.stdin.on('data', (chunk: Buffer | string) => {
      try {
        buffer.append(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      } catch (err) {
        reject(err);
        return;
      }
      for (;;) {
        let msg: JsonRpcMessage | null;
        try {
          msg = buffer.readMessage() as JsonRpcMessage | null;
        } catch (err) {
          const code = err instanceof SyntaxError ? -32700 : -32600;
          emit({ jsonrpc: '2.0', id: null, error: { code, message: 'mensaje JSON-RPC inválido' } });
          continue;
        }
        if (msg === null) break;
        const job = forward(msg);
        pending.add(job);
        void job.finally(() => pending.delete(job));
      }
    });
    opts.stdin.on('end', () => {
      void Promise.all(pending).then(() => resolve(), reject);
    });
    opts.stdin.on('error', reject);
  });
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

/** Lee un stream SSE y llama `onData` con el texto de cada evento `data:`. */
async function consumeSse(body: ReadableStream<Uint8Array>, onData: (text: string) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pendingText = '';
  let dataLines: string[] = [];

  const flush = (): void => {
    if (dataLines.length > 0) {
      const text = dataLines.join('\n');
      dataLines = [];
      onData(text);
    }
  };
  const processLines = (final: boolean): void => {
    let idx: number;
    while ((idx = pendingText.indexOf('\n')) !== -1) {
      let line = pendingText.slice(0, idx);
      pendingText = pendingText.slice(idx + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line === '') {
        flush();
      } else if (line.startsWith('data:')) {
        const value = line.slice(5);
        dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
      }
    }
    if (final) flush();
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pendingText += decoder.decode(value, { stream: true });
    processLines(false);
  }
  pendingText += decoder.decode();
  if (pendingText !== '') pendingText += '\n';
  processLines(true);
}
