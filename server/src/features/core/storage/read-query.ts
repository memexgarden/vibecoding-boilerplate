import type { AbortableQueryOptions } from "kysely";
import type { BackendStorageProps } from "./types.js";

export function readQueryOptions(
  deps: Pick<BackendStorageProps, "readQueryAbortStrategy">,
  signal: AbortSignal,
): AbortableQueryOptions {
  return {
    signal,
    inflightQueryAbortStrategy: deps.readQueryAbortStrategy ?? "ignore query",
  };
}
