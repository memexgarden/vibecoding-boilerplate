import type { TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";

// Node replaces the clock for the whole process. Run these cases sequentially
// and access timers through globals or a module object, not a saved function.
export async function withSimulatedTime<T>(
  context: TestContext,
  run: (clock: { advanceBy: (ms: number) => Promise<void> }) => Promise<T>,
  now = 0,
): Promise<T> {
  const timers = context.mock.timers;
  timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now });
  try {
    return await run({
      async advanceBy(ms) {
        timers.tick(ms);
        // Let continuations schedule the next timer before the next tick.
        await setImmediate();
      },
    });
  } finally {
    timers.reset();
  }
}
