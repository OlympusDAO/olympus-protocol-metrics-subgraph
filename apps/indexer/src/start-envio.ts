import { type ExecFileException, execFile } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { isRailwayRuntime, validateIndexerEnv } from "./validate-env";

const run = promisify(execFile);
const databaseWaitMs = 10 * 60_000;
const databaseProbeIntervalMs = 2_000;
const databaseProbeTimeoutMs = 5_000;

async function waitForDatabase(env: NodeJS.ProcessEnv): Promise<void> {
  const deadline = performance.now() + databaseWaitMs;
  // Check server availability separately from Envio's authenticated TLS connection.
  const probeEnv = {
    PATH: env.PATH,
    PGHOST: env.ENVIO_PG_HOST,
    PGPORT: String(Number(env.ENVIO_PG_PORT)),
    PGUSER: env.ENVIO_PG_USER,
    PGDATABASE: env.ENVIO_PG_DATABASE,
  };
  let waiting = false;

  for (
    let remaining = deadline - performance.now();
    remaining > 0;
    remaining = deadline - performance.now()
  ) {
    try {
      await run("pg_isready", ["-q", "-t", "2"], {
        env: probeEnv,
        timeout: Math.min(databaseProbeTimeoutMs, Math.ceil(remaining)),
      });
      return;
    } catch (error) {
      const { code, killed } = error as ExecFileException;
      if (code !== 1 && code !== 2 && !killed) {
        throw new Error("Could not run the Postgres readiness probe");
      }
    }

    if (!waiting) {
      console.error("Waiting up to 10 minutes for Postgres to accept connections");
      waiting = true;
    }
    await delay(Math.min(databaseProbeIntervalMs, Math.max(0, deadline - performance.now())));
  }

  throw new Error("Postgres did not accept connections within 10 minutes");
}

export function prepareIndexerEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const railwayPort = env.PORT?.trim();
  const hasEnvioIndexerPort =
    env.ENVIO_INDEXER_PORT !== undefined && env.ENVIO_INDEXER_PORT.trim() !== "";
  if (!hasEnvioIndexerPort && railwayPort !== undefined && railwayPort !== "") {
    env.ENVIO_INDEXER_PORT = railwayPort;
  }

  return env;
}

async function runIndexerStartup(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  const preparedEnv = prepareIndexerEnv(env);
  validateIndexerEnv(preparedEnv);
  if (args[0] === "check") return;

  const envioArgs = args.length === 0 ? ["start"] : args;
  if (envioArgs[0] === "start" && isRailwayRuntime(preparedEnv)) {
    await waitForDatabase(preparedEnv);
  }
  const envio = createRequire(import.meta.url).resolve("envio/bin.mjs");
  if (!process.execve) throw new Error("Envio startup requires process.execve");
  process.execve(process.execPath, [process.execPath, envio, ...envioArgs], preparedEnv);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await runIndexerStartup(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
