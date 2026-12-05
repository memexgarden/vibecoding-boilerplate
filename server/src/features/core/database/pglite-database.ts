import { readFile, writeFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { Kysely, PGliteDialect, type PGliteDialectConfig } from "kysely";

import { DatabaseNames } from "./database-names.js";
import { PGLITE_EXTENSIONS } from "./pglite-extensions.js";
import type { Database, DatabaseSchema } from "./database.js";

/**
 * A test database snapshot that the test runner hands to each worker. File-backed
 * snapshots avoid serializing tens of megabytes across worker IPC for every file.
 */
export type DatabaseSnapshot = ArrayBuffer | { readonly path: string };

type KyselyPGlite = Exclude<
  PGliteDialectConfig["pglite"],
  (...args: never[]) => unknown
>;

interface SequenceSeed {
  name: string;
  startValue: string;
  lastValue: string | null;
}

interface PooledSlot {
  snapshot: DatabaseSnapshot;
  pglite: PGlite;
  publicTables: string[];
  deleteSql: string;
  restoreSql: string;
  sequences: SequenceSeed[];
  inUse: boolean;
  usedOnce: boolean;
  resets: number;
}

const GOLDEN_SCHEMA = "_test_golden";
const MAX_POOLED_SLOTS = 2;
const VACUUM_INTERVAL = 100;

const snapshotBytesByPath = new Map<string, Uint8Array<ArrayBuffer>>();
const poolsByPath = new Map<string, PooledSlot[]>();
const poolsByBuffer = new WeakMap<ArrayBuffer, PooledSlot[]>();

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

async function readSnapshotBytes(
  snapshot: DatabaseSnapshot,
): Promise<Uint8Array<ArrayBuffer>> {
  if (snapshot instanceof ArrayBuffer) {
    return new Uint8Array(snapshot);
  }
  const cached = snapshotBytesByPath.get(snapshot.path);
  if (cached) {
    return cached;
  }
  const data = await readFile(snapshot.path);
  const bytes = new Uint8Array(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
  );
  snapshotBytesByPath.set(snapshot.path, bytes);
  return bytes;
}

async function pgliteOptions(snapshot?: DatabaseSnapshot) {
  if (!snapshot) {
    return { extensions: PGLITE_EXTENSIONS };
  }
  const bytes = await readSnapshotBytes(snapshot);
  return {
    extensions: PGLITE_EXTENSIONS,
    loadDataDir: new Blob([bytes], { type: "application/x-tar" }),
  };
}

function poolFor(snapshot: DatabaseSnapshot): PooledSlot[] {
  if (snapshot instanceof ArrayBuffer) {
    let pool = poolsByBuffer.get(snapshot);
    if (!pool) {
      pool = [];
      poolsByBuffer.set(snapshot, pool);
    }
    return pool;
  }
  let pool = poolsByPath.get(snapshot.path);
  if (!pool) {
    pool = [];
    poolsByPath.set(snapshot.path, pool);
  }
  return pool;
}

async function listPublicTables(pglite: PGlite): Promise<string[]> {
  const { rows } = await pglite.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  return rows.map((row) => row.tablename);
}

async function buildRestoreStatement(
  pglite: PGlite,
  table: string,
): Promise<string> {
  const { rows } = await pglite.query<{
    column_name: string;
    is_generated: string;
    identity_generation: string | null;
  }>(
    `SELECT column_name, is_generated, identity_generation
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [table],
  );
  const writable = rows.filter((row) => row.is_generated === "NEVER");
  const columns = writable.map((row) => quoteIdent(row.column_name)).join(", ");
  const hasAlwaysIdentity = writable.some(
    (row) => row.identity_generation === "ALWAYS",
  );
  const override = hasAlwaysIdentity ? " OVERRIDING SYSTEM VALUE" : "";
  const quoted = quoteIdent(table);
  return `INSERT INTO public.${quoted} (${columns})${override} SELECT ${columns} FROM ${GOLDEN_SCHEMA}.${quoted};`;
}

async function bootSlot(snapshot: DatabaseSnapshot): Promise<PooledSlot> {
  const pglite = new PGlite(await pgliteOptions(snapshot));
  await pglite.waitReady;
  const publicTables = await listPublicTables(pglite);
  await pglite.exec(`CREATE SCHEMA ${GOLDEN_SCHEMA}`);
  const restoreStatements: string[] = [];
  for (const table of publicTables) {
    const quoted = quoteIdent(table);
    const { rows } = await pglite.query(
      `SELECT 1 FROM public.${quoted} LIMIT 1`,
    );
    if (rows.length > 0) {
      await pglite.exec(
        `CREATE TABLE ${GOLDEN_SCHEMA}.${quoted} AS TABLE public.${quoted}`,
      );
      restoreStatements.push(await buildRestoreStatement(pglite, table));
    }
  }
  const { rows: sequenceRows } = await pglite.query<{
    sequencename: string;
    start_value: string;
    last_value: string | null;
  }>(
    `SELECT sequencename, start_value::text AS start_value, last_value::text AS last_value
     FROM pg_sequences
     WHERE schemaname = 'public'
     ORDER BY sequencename`,
  );
  const sequences: SequenceSeed[] = sequenceRows.map((row) => ({
    name: row.sequencename,
    startValue: row.start_value,
    lastValue: row.last_value,
  }));
  const deleteSql = publicTables
    .map((table) => `DELETE FROM public.${quoteIdent(table)};`)
    .join("\n");
  return {
    snapshot,
    pglite,
    publicTables,
    deleteSql,
    restoreSql: restoreStatements.join("\n"),
    sequences,
    inUse: true,
    usedOnce: true,
    resets: 0,
  };
}

function sameTableList(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((name, index) => name === right[index]);
}

async function resetOrRebootSlot(slot: PooledSlot): Promise<PooledSlot> {
  if (!slot.usedOnce) {
    slot.usedOnce = true;
    return slot;
  }
  try {
    if (slot.pglite.closed) {
      return await bootSlot(slot.snapshot);
    }
    const currentTables = await listPublicTables(slot.pglite);
    if (!sameTableList(currentTables, slot.publicTables)) {
      await slot.pglite.close();
      return await bootSlot(slot.snapshot);
    }
    // Replica mode bypasses append-only and foreign-key triggers during reset.
    await slot.pglite.exec("SET session_replication_role = 'replica'");
    try {
      if (slot.deleteSql) {
        await slot.pglite.exec(slot.deleteSql);
      }
      if (slot.restoreSql) {
        await slot.pglite.exec(slot.restoreSql);
      }
      for (const sequence of slot.sequences) {
        const name = `public.${quoteIdent(sequence.name)}`;
        if (sequence.lastValue === null) {
          await slot.pglite.query("SELECT setval($1, $2::bigint, false)", [
            name,
            sequence.startValue,
          ]);
        } else {
          await slot.pglite.query("SELECT setval($1, $2::bigint, true)", [
            name,
            sequence.lastValue,
          ]);
        }
      }
    } finally {
      await slot.pglite.exec("SET session_replication_role = 'origin'");
    }
    slot.resets += 1;
    // PGlite runs no autovacuum, so dead tuples accumulate across resets.
    if (slot.resets % VACUUM_INTERVAL === 0) {
      await slot.pglite.exec("VACUUM");
    }
    return slot;
  } catch {
    if (!slot.pglite.closed) {
      await slot.pglite.close().catch(() => {});
    }
    return await bootSlot(slot.snapshot);
  }
}

function createScopedPGlite(
  pglite: PGlite,
  onRelease: () => Promise<void> | void,
): { handle: KyselyPGlite; release: () => Promise<void> } {
  let closed = false;
  let released = false;
  let pending = 0;
  let drainResolvers: (() => void)[] = [];

  const finishOperation = () => {
    pending -= 1;
    if (pending === 0 && drainResolvers.length > 0) {
      const resolvers = drainResolvers;
      drainResolvers = [];
      for (const resolve of resolvers) {
        resolve();
      }
    }
  };

  const guard = <T>(run: () => Promise<T>): Promise<T> => {
    if (closed) {
      return Promise.reject(new Error("PGlite is closed"));
    }
    pending += 1;
    return run().finally(finishOperation);
  };

  const release = async () => {
    closed = true;
    if (released) {
      return;
    }
    released = true;
    if (pending > 0) {
      await new Promise<void>((resolve) => {
        drainResolvers.push(resolve);
      });
    }
    await onRelease();
  };

  const handle: KyselyPGlite = {
    get closed() {
      return closed || pglite.closed;
    },
    get ready() {
      return pglite.ready;
    },
    get waitReady() {
      return pglite.waitReady;
    },
    query(query, params, options) {
      return guard(() => pglite.query(query, params, options));
    },
    transaction(callback) {
      return guard(() =>
        pglite.transaction((tx) =>
          callback({
            query(query, params, options) {
              if (closed) {
                return Promise.reject(new Error("PGlite is closed"));
              }
              return tx.query(query, params, options);
            },
            rollback() {
              return tx.rollback();
            },
          }),
        ),
      );
    },
    close: release,
  };

  return { handle, release };
}

class ScopedPGliteDialect extends PGliteDialect {
  private readonly release: () => Promise<void>;

  constructor(pglite: KyselyPGlite, release: () => Promise<void>) {
    super({ pglite });
    this.release = release;
  }

  override createDriver() {
    const driver = super.createDriver();
    const originalDestroy = driver.destroy.bind(driver);
    // Kysely skips `pglite.close()` when destroy runs before the first query.
    driver.destroy = async () => {
      await originalDestroy();
      await this.release();
    };
    return driver;
  }
}

/**
 * Create an in-memory PostgreSQL database for one test app. Without a snapshot,
 * it starts a fresh empty database. With a snapshot, it reuses a worker-private
 * PGlite instance reset to the snapshot's golden rows, behind a per-test handle
 * that refuses queries after `destroy()`.
 */
export async function createDatabase({
  snapshot,
}: { snapshot?: DatabaseSnapshot } = {}): Promise<Database> {
  if (!snapshot) {
    return new Kysely<DatabaseSchema>({
      dialect: new PGliteDialect({
        pglite: () => new PGlite({ extensions: PGLITE_EXTENSIONS }),
      }),
      plugins: [new DatabaseNames()],
    });
  }

  const pool = poolFor(snapshot);
  const idleIndex = pool.findIndex((slot) => !slot.inUse);
  if (idleIndex !== -1) {
    const existing = pool[idleIndex]!;
    existing.inUse = true;
    const slot = await resetOrRebootSlot(existing);
    slot.inUse = true;
    pool[idleIndex] = slot;
    const { handle, release } = createScopedPGlite(slot.pglite, () => {
      slot.inUse = false;
    });
    return new Kysely<DatabaseSchema>({
      dialect: new ScopedPGliteDialect(handle, release),
      plugins: [new DatabaseNames()],
    });
  }

  if (pool.length < MAX_POOLED_SLOTS) {
    const slot = await bootSlot(snapshot);
    pool.push(slot);
    const { handle, release } = createScopedPGlite(slot.pglite, () => {
      slot.inUse = false;
    });
    return new Kysely<DatabaseSchema>({
      dialect: new ScopedPGliteDialect(handle, release),
      plugins: [new DatabaseNames()],
    });
  }

  const options = await pgliteOptions(snapshot);
  return new Kysely<DatabaseSchema>({
    dialect: new PGliteDialect({
      pglite: () => new PGlite(options),
    }),
    plugins: [new DatabaseNames()],
  });
}

export async function createDatabaseSnapshot({
  from,
  filePath,
  prepare,
}: {
  from?: DatabaseSnapshot;
  filePath?: string;
  prepare: (db: Database) => Promise<void>;
}): Promise<DatabaseSnapshot> {
  const pglite = new PGlite(await pgliteOptions(from));
  const db = new Kysely<DatabaseSchema>({
    dialect: new PGliteDialect({ pglite: () => pglite }),
    plugins: [new DatabaseNames()],
  });
  try {
    await prepare(db);
    if (!from) {
      // No test creates a database, so a test needs no template database.
      // Without them, each database that starts from the snapshot starts
      // about a quarter faster. Postgres runs `DROP DATABASE` only as a
      // statement of its own.
      await pglite.exec(
        "UPDATE pg_database SET datistemplate = false WHERE datname IN ('template0', 'template1')",
      );
      await pglite.exec("DROP DATABASE template0");
      await pglite.exec("DROP DATABASE template1");
    }
    // Without a checkpoint, each database that starts from the snapshot
    // replays the write-ahead log of the migrations first. That replay was
    // about a fifth of the start time of each test.
    await pglite.exec("CHECKPOINT");
    const dump = await pglite.dumpDataDir("none");
    const buffer = await dump.arrayBuffer();
    if (filePath) {
      await writeFile(filePath, new Uint8Array(buffer));
      return { path: filePath };
    }
    return buffer;
  } finally {
    await db.destroy();
  }
}
