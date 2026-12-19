import type { BaseTable } from "../../core/database/standard-columns.js";

export interface FileContent {
  contentType: string;
  body: Uint8Array;
}

export interface FileTables {
  privateFile: BaseTable & FileContent & { userId: string };
}
