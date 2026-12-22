//   node scripts/dev-database.ts [--migrate | --migration-job] -- <command> [arguments]
//
// --migration-job takes MIGRATION_DATABASE_URL from the job environment.
// Local development can use DATABASE_URL from the environment or root .env.
// On loopback outside production, a URL without parameters can start an
// embedded database in .data/postgres when the port is free. Only this
// local mode applies migrations automatically with --migrate.
// APP_LIVE_CHECK=1 starts its own instance in .data/live-<pid> and never
// reuses a database that already listens there.
//
//   node scripts/dev-database.ts --reset
//
// Stops the embedded PostgreSQL if it runs, and deletes its data.
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import type EmbeddedPostgres from "embedded-postgres";

const root = fileURLToPath(new URL("..", import.meta.url));
const liveCheck = process.env.APP_LIVE_CHECK === "1";
const dataDirectory = path.join(
  root,
  ".data",
  liveCheck ? `live-${process.pid}` : "postgres",
);
const logFile = path.join(root, ".data", "postgres.log");
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];
// The built migrate script, run directly because the caller built the backend.
const MIGRATE_ARGUMENTS = [
  ...(liveCheck ? [] : ["--env-file-if-exists=.env"]),
  "server/dist/features/core/scripts/migrate.js",
];

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function readDatabaseUrl(): URL {
  const envFile = path.join(root, ".env");
  const fromFile = existsSync(envFile)
    ? parseEnv(readFileSync(envFile, "utf8")).DATABASE_URL
    : undefined;
  const value =
    (migrationJob && process.env.MIGRATION_DATABASE_URL) ||
    process.env.DATABASE_URL ||
    fromFile;
  if (!value) {
    fail("DATABASE_URL is not set. Copy .env.example to .env first.");
  }
  return new URL(value);
}

function isListening({
  host,
  port,
}: {
  host: string;
  port: number;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

async function startEmbeddedPostgres(url: URL): Promise<EmbeddedPostgres> {
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!user || !password || !database) {
    fail(
      "The embedded PostgreSQL needs a user, a password, and a database name in DATABASE_URL, as in .env.example.",
    );
  }

  mkdirSync(path.dirname(logFile), { recursive: true });
  const writeLog = (message: unknown): void =>
    appendFileSync(logFile, `${String(message)}\n`);
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const postgres = new EmbeddedPostgres({
    databaseDir: dataDirectory,
    port: Number(url.port || 5432),
    user,
    password,
    persistent: true,
    // PostgreSQL that cannot listen on one of its addresses still starts on the
    // others. Then the commands, which connect to the host of DATABASE_URL, get
    // a refused connection. With only that host, the start fails at once.
    postgresFlags: [
      "-c",
      `listen_addresses=${host}`,
      // The least for data that was made without the small segments below.
      "-c",
      "max_wal_size=32MB",
    ],
    // The write-ahead log keeps at least five segments. Each worktree has its
    // own database, and the default 16 MB segments make a small one 80 MB.
    initdbFlags: ["--wal-segsize=1"],
    // The server's own output is long. It goes to a file, not the terminal.
    onLog: writeLog,
    onError: writeLog,
  });

  if (!existsSync(path.join(dataDirectory, "PG_VERSION"))) {
    await postgres.initialise();
  }
  await postgres.start();

  const client = postgres.getPgClient();
  await client.connect();
  try {
    const existing = await client.query(
      "select 1 from pg_database where datname = $1",
      [database],
    );
    if (existing.rowCount === 0) {
      await postgres.createDatabase(database);
    }
  } finally {
    await client.end();
  }
  return postgres;
}

async function resetEmbeddedPostgres(): Promise<void> {
  const pidFile = path.join(dataDirectory, "postmaster.pid");
  if (existsSync(pidFile)) {
    const [pid, , , port] = readFileSync(pidFile, "utf8").split("\n");
    try {
      // PostgreSQL shuts down at once on this signal.
      process.kill(Number(pid), "SIGINT");
    } catch {
      // No such process: the file is left from a server that did not stop cleanly.
    }
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (!(await isListening({ host: "127.0.0.1", port: Number(port) }))) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  rmSync(dataDirectory, { recursive: true, force: true });
  console.log(
    `Deleted ${path.relative(root, dataDirectory)}/. The next \`pnpm run dev\` creates a new database.`,
  );
}

const separator = process.argv.indexOf("--");
const options = process.argv.slice(2, separator === -1 ? undefined : separator);
const [command, ...commandArguments] =
  separator === -1 ? [] : process.argv.slice(separator + 1);
if (options.length === 1 && options[0] === "--reset" && !command) {
  await resetEmbeddedPostgres();
  process.exit(0);
}
const migrationJob = options.includes("--migration-job");
if (
  !command ||
  options.some((option) => !["--migrate", "--migration-job"].includes(option))
) {
  fail(
    "Usage: node scripts/dev-database.ts [--migrate | --migration-job] -- <command> [arguments]\n       node scripts/dev-database.ts --reset",
  );
}

const url = readDatabaseUrl();
// A URL writes an IPv6 host in brackets.
const host = url.hostname.replace(/^\[|\]$/g, "");
const isLocal =
  LOCAL_HOSTS.includes(host) &&
  !url.search &&
  process.env.NODE_ENV !== "production";
if (migrationJob && !isLocal && !process.env.MIGRATION_DATABASE_URL) {
  fail("Set MIGRATION_DATABASE_URL for the migration job.");
}
let postgres: EmbeddedPostgres | undefined;
if (liveCheck && !isLocal) {
  fail("Live checks require local PostgreSQL");
}
if (
  isLocal &&
  (liveCheck || !(await isListening({ host, port: Number(url.port || 5432) })))
) {
  try {
    postgres = await startEmbeddedPostgres(url);
  } catch (error) {
    fail(
      `The embedded PostgreSQL did not start${error instanceof Error ? `: ${error.message}` : "."}\nSee ${path.relative(root, logFile)}.`,
    );
  }
  console.log(
    `Started the embedded PostgreSQL on port ${url.port || 5432}. Its data is in ${path.relative(root, dataDirectory)}/.`,
  );
}

async function finish(exitCode: number): Promise<never> {
  await postgres?.stop().catch(() => undefined);
  if (liveCheck) {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
  process.exit(exitCode);
}

if (options.includes("--migrate") && isLocal) {
  const { status } = spawnSync(process.execPath, MIGRATE_ARGUMENTS, {
    cwd: root,
    stdio: "inherit",
    env: { ...commandEnvironment(), MIGRATION_DATABASE_URL: url.href },
  });
  if (status !== 0) {
    await finish(status ?? 1);
  }
}

function commandEnvironment(): NodeJS.ProcessEnv {
  const keys = [
    "PATH",
    "HOME",
    "USER",
    "TMPDIR",
    "TEMP",
    "TMP",
    "LANG",
    "TERM",
    "CI",
    "NODE_ENV",
    "PNPM_HOME",
    "DATABASE_URL",
    "BETTER_AUTH_SECRET",
    "BETTER_AUTH_URL",
    "APP_OWNER_EMAIL",
    "APP_ACCOUNT_MODE",
    "APP_TWO_FACTOR",
    "APP_TRUSTED_ORIGINS",
    "APP_CLIENT_ADDRESS_HEADER",
    "APP_FILE_QUOTA_BYTES",
    "HOST",
    "PORT",
    "LOG_LEVEL",
    "LOG_FORMAT",
  ];
  return Object.fromEntries(
    keys
      .map((key) => [key, process.env[key]])
      .filter(([, value]) => value !== undefined),
  );
}
const childEnv = commandEnvironment();
if (migrationJob) {
  delete childEnv.DATABASE_URL;
  childEnv.MIGRATION_DATABASE_URL = url.href;
}
if (isLocal && options.includes("--migrate")) {
  childEnv.APP_LOCAL_DEVELOPMENT = "1";
}
const child = spawn(command, commandArguments, {
  stdio: "inherit",
  env: childEnv,
});
// A terminal sends these signals to the command as well. Pass the signal on,
// for when only this process received it, and wait for the command to end.
// The embedded PostgreSQL does not wait. It stops at once on these signals,
// so the command loses its database connections while it shuts down. The
// backend logs that and continues; see `postgres-database.ts`.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => child.kill(signal));
}
child.once("error", (error) => {
  console.error(error.message);
  void finish(1);
});
child.once("exit", (code, signal) => void finish(code ?? (signal ? 1 : 0)));
