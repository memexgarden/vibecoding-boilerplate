import type { InflightQueryAbortStrategy } from "kysely";
import type { Database } from "../database/database.js";

export interface BackendStorageProps {
  db: Database;
  readQueryAbortStrategy?: InflightQueryAbortStrategy | undefined;
}
