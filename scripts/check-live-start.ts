// Starts the built backend as a deployment does, and checks that it becomes
// ready, answers from the database, stays up when the database closes its
// connections, and stops cleanly.
//
//   node scripts/check-live-start.ts
//
// No other test runs `server/start.ts`, the live composition root, the
// environment parser, or the `pg` driver. The UI Logic tests and the browser
// tests use the test root, with an in-memory database.
//
// The configuration is the one in `.env.example`, so this check also fails
// when that file lacks a variable that the server requires. It does not use
// the values in `.env`. The check starts a separate embedded PostgreSQL on a free port.
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

const root = fileURLToPath(new URL("..", import.meta.url));
const TIME_LIMIT_MS = 60_000;
// The database script runs this file again with this argument, after the
// database answers and has the migrations.
const WITH_DATABASE = "--with-database";
// An address that is reserved for documentation. The sign-in attempt below
// then counts for this address, not for a person who uses the same database.
const CALLER_ADDRESS = "192.0.2.10";

/** The part of the `pg` client that this check uses. */
interface PgClient {
  connect(): Promise<void>;
  query(sql: string, values?: string[]): Promise<unknown>;
  end(): Promise<void>;
}

/** The server process: its output is a pipe, its input is closed. */
type ServerProcess = ChildProcessByStdio<null, Readable, null>;

interface ServerHandle {
  server: ServerProcess;
  exited: Promise<number | null>;
}

async function runBehindDatabase(): Promise<void> {
  const example = parseEnv(
    readFileSync(path.join(root, ".env.example"), "utf8"),
  );
  const target = new URL(example.DATABASE_URL!);
  if (target.hostname !== "127.0.0.1" || target.search) {
    throw new Error("Live checks require local PostgreSQL");
  }
  const probe = createServer();
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, target.hostname, resolve);
  });
  const address = probe.address();
  if (!address || typeof address === "string") {
    throw new Error("No database port");
  }
  target.port = String(address.port);
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  const child = spawn(
    process.execPath,
    [
      "scripts/dev-database.ts",
      "--migrate",
      "--",
      process.execPath,
      "scripts/check-live-start.ts",
      WITH_DATABASE,
    ],
    {
      cwd: root,
      stdio: "inherit",
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        ...example,
        DATABASE_URL: target.href,
        APP_LIVE_CHECK: "1",
        // `.env.example` leaves these two empty, for each person to fill in.
        BETTER_AUTH_SECRET: randomBytes(32).toString("base64"),
        APP_OWNER_EMAIL: "owner@example.test",
        APP_CLIENT_ADDRESS_HEADER: "x-forwarded-for",
        // The system selects a free port, so a dev server that runs is no conflict.
        PORT: "0",
        // One JSON object for each line, as in production. The port is read from it.
        LOG_FORMAT: "json",
        LOG_LEVEL: "info",
      },
    },
  );
  child.once("exit", (code) => process.exit(code ?? 1));
}

function waitForServerUrl({ server, exited }: ServerHandle): Promise<string> {
  return new Promise((resolve, reject) => {
    let pending = "";
    server.stdout.on("data", (chunk) => {
      process.stdout.write(chunk);
      const lines = (pending + String(chunk)).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        try {
          const entry = JSON.parse(line) as { message?: string; port: number };
          if (entry.message === "Server listening") {
            resolve(`http://127.0.0.1:${entry.port}`);
          }
        } catch {
          // Not a log entry.
        }
      }
    });
    void exited.then((code) =>
      reject(
        new Error(`The server stopped before it listened (exit code ${code}).`),
      ),
    );
  });
}

async function expectStatus({
  url,
  expected,
  init,
}: {
  url: string;
  expected: number;
  init?: RequestInit;
}): Promise<void> {
  const response = await fetch(url, init);
  if (response.status !== expected) {
    throw new Error(
      `${init?.method ?? "GET"} ${new URL(url).pathname} answered ${response.status}, not ${expected}: ${await response.text()}`,
    );
  }
}

function databaseClient(connectionString = process.env.DATABASE_URL): PgClient {
  // The driver is a dependency of the backend, not of the repository root.
  const { Client } = createRequire(path.join(root, "server/package.json"))(
    "pg",
  ) as {
    Client: new (options: {
      connectionString?: string | undefined;
    }) => PgClient;
  };
  return new Client({ connectionString });
}

async function closeDatabaseConnections(role: string): Promise<void> {
  const client = databaseClient();
  await client.connect();
  try {
    await client.query(
      "select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and usename = $1",
      [role],
    );
  } finally {
    await client.end();
  }
}

async function waitUntilReady(url: string): Promise<void> {
  let status: number | undefined;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    status = (await fetch(`${url}/health/ready`)).status;
    if (status === 200) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `The server was not ready again after its database connections closed. The last answer was ${status}.`,
  );
}

async function checkServer(
  { server, exited }: ServerHandle,
  role: string,
): Promise<void> {
  const url = await waitForServerUrl({ server, exited });

  await expectStatus({ url: `${url}/health`, expected: 200 });
  // The readiness route sends a query through the `pg` driver.
  await expectStatus({ url: `${url}/health/ready`, expected: 200 });
  // A sign-in for an unknown account reads and writes the migrated tables. It
  // is refused with 401 only when the migrations ran on this database.
  await expectStatus({
    url: `${url}/api/session`,
    expected: 401,
    init: {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: process.env.BETTER_AUTH_URL,
        "x-forwarded-for": CALLER_ADDRESS,
      },
      body: JSON.stringify({
        email: "nobody@example.test",
        password: "not-a-real-password",
      }),
    },
  });

  // The server must stay up when the database closes its connections, and
  // must connect again for the next request.
  await closeDatabaseConnections(role);
  await waitUntilReady(url);

  // On this signal, the server must close its connections and its database
  // pool, and then end by itself.
  server.kill("SIGTERM");
  const exitCode = await exited;
  if (exitCode !== 0) {
    throw new Error(`The server stopped with exit code ${exitCode}.`);
  }
}

/**
 * `DATABASE_URL` belongs to the PostgreSQL root. A root on another engine reads
 * the shared settings with no such variable, and the PostgreSQL root still
 * stops at its start when the variable is missing.
 */
async function checkDatabaseUrlIsOutOfTheSharedSettings(): Promise<void> {
  const environment = serverEnvironment();
  const { readLiveConfig } = (await import(
    pathToFileURL(path.join(root, "server/dist/features/core/live/config.js"))
      .href
  )) as { readLiveConfig: (environment: NodeJS.ProcessEnv) => unknown };
  readLiveConfig(environment);

  const result = spawnSync(
    process.execPath,
    ["server/dist/features/core/server/start.js"],
    // The time limit of `runCheck` is a timer, which cannot fire while
    // `spawnSync` waits, so a server that does not stop needs its own limit.
    { cwd: root, env: environment, encoding: "utf8", timeout: TIME_LIMIT_MS },
  );
  if (result.status === 0 || !result.stderr.includes("DATABASE_URL")) {
    throw new Error(
      `The server must stop without DATABASE_URL and name it. Exit code ${result.status}: ${result.stderr}`,
    );
  }
}

async function runCheck(databaseUrl: string): Promise<void> {
  const server = spawn(
    process.execPath,
    ["server/dist/features/core/server/start.js"],
    {
      cwd: root,
      stdio: ["ignore", "pipe", "inherit"],
      env: {
        ...serverEnvironment(),
        DATABASE_URL: databaseUrl,
      },
    },
  );
  const exited = new Promise<number | null>((resolve) =>
    server.once("exit", resolve),
  );
  const timeLimit = setTimeout(() => {
    console.error(
      `The check did not finish in ${TIME_LIMIT_MS / 1000} seconds.`,
    );
    server.kill("SIGKILL");
    process.exit(1);
  }, TIME_LIMIT_MS);

  try {
    await checkServer({ server, exited }, new URL(databaseUrl).username);
    await checkDatabaseUrlIsOutOfTheSharedSettings();
    console.log("The live server started, answered, and stopped.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    server.kill("SIGKILL");
    process.exitCode = 1;
  } finally {
    clearTimeout(timeLimit);
  }
}

function serverEnvironment(): NodeJS.ProcessEnv {
  const {
    BETTER_AUTH_SECRET,
    BETTER_AUTH_URL,
    APP_OWNER_EMAIL,
    APP_CLIENT_ADDRESS_HEADER,
    HOST,
    PORT,
    LOG_LEVEL,
    LOG_FORMAT,
  } = process.env;
  return {
    BETTER_AUTH_SECRET,
    BETTER_AUTH_URL,
    APP_OWNER_EMAIL,
    APP_CLIENT_ADDRESS_HEADER,
    HOST,
    PORT,
    LOG_LEVEL,
    LOG_FORMAT,
    NODE_ENV: "production",
  };
}

async function checkOwnerIsRefused(ownerUrl: string): Promise<void> {
  const refused = spawnSync(
    process.execPath,
    ["server/dist/features/core/server/start.js"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: TIME_LIMIT_MS,
      env: { ...serverEnvironment(), DATABASE_URL: ownerUrl },
    },
  );
  if (
    refused.status === 0 ||
    !refused.stderr.includes("restricted application login")
  ) {
    throw new Error(
      "The server must refuse the database owner. " + refused.stderr,
    );
  }
}

async function checkRuntimeIsRestricted(runtimeUrl: string): Promise<void> {
  const runtime = databaseClient(runtimeUrl);
  await runtime.connect();
  try {
    await runtime.query("select id from tracked_error limit 0");
    for (const statement of [
      "delete from migration_hash where false",
      "create table denied (id int)",
    ]) {
      try {
        await runtime.query(statement);
      } catch (error) {
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === "42501"
        ) {
          continue;
        }
        throw error;
      }
      throw new Error("The runtime has permission for " + statement);
    }
  } finally {
    await runtime.end();
  }
}

async function checkWithRestrictedLogin(ownerUrl: string): Promise<void> {
  const url = new URL(ownerUrl);
  const admin = databaseClient();
  await admin.connect();
  const role = "live_" + randomBytes(10).toString("hex");
  const password = randomBytes(24).toString("hex");
  // The template proves its login rules, so a project does not prove them again.
  const inTemplate = !existsSync(path.join(root, "template-version.json"));
  try {
    if (inTemplate) {
      await checkOwnerIsRefused(ownerUrl);
    }
    await admin.query(`create role ${role} login password '${password}'`);
    try {
      // A project adds its own tables, and its server can read them at the start.
      await admin.query(
        `grant select, insert, update, delete on all tables in schema public to ${role}`,
      );
      await admin.query(
        `revoke insert, update, delete on migration_hash, kysely_migration, kysely_migration_lock from ${role}`,
      );
      url.username = role;
      url.password = password;
      if (inTemplate) {
        await checkRuntimeIsRestricted(url.href);
      }
      await runCheck(url.href);
    } finally {
      await admin.query(`drop owned by ${role}`);
      await admin.query(`drop role ${role}`);
    }
  } finally {
    await admin.end();
  }
}

if (process.argv.includes(WITH_DATABASE)) {
  await checkWithRestrictedLogin(process.env.DATABASE_URL!);
} else {
  await runBehindDatabase();
}
