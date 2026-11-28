import { ConfigError, loadConfig } from './config';
import { runBridge } from './bridge';

async function main(): Promise<void> {
  let cfg: ReturnType<typeof loadConfig>;
  try {
    cfg = loadConfig(process.env);
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`db-mcp-bridge: ${err.message}\n`);
      process.exitCode = 2;
      return;
    }
    throw err;
  }
  await runBridge({
    url: cfg.url,
    token: cfg.token,
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
  });
}

main().catch((err: unknown) => {
  // Solo el nombre del error: el mensaje podría contener datos sensibles.
  const name = err instanceof Error ? err.name : 'Error';
  process.stderr.write(`db-mcp-bridge: error inesperado (${name})\n`);
  process.exitCode = 1;
});
