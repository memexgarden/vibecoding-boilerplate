import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";

const parent = `
import { spawn } from "node:child_process";
import { closeOf, GROUPED } from ${JSON.stringify(new URL("pr-ready-checks.ts", import.meta.url).href)};
const start = (code) =>
  spawn(process.execPath, ["-e", code], { detached: GROUPED, stdio: "ignore" });
const checks = start("setInterval(() => {}, 1000)");
const checked = closeOf(checks);
await closeOf(start(""));
await closeOf(spawn("./no-such-command", { detached: GROUPED, stdio: "ignore" }));
await new Promise((resolve) => setTimeout(resolve, 100));
console.log(checks.pid);
await checked;
`;

// On Windows, kill() ends a process at once, so no handler runs.
const skip = process.platform === "win32";
test(
  "an interrupt after the review ended or could not start still stops the checks",
  { skip },
  async (t) => {
    const command = spawn(
      process.execPath,
      ["--input-type=module", "-e", parent],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    const closed = once(command, "close");
    const [output] = (await once(command.stdout, "data")) as [Buffer];
    const checks = Number(output);
    assert.ok(checks > 0);
    t.after(() => {
      try {
        process.kill(checks, "SIGKILL");
      } catch {
        // The checks ended, as they should.
      }
    });
    command.kill("SIGINT");
    assert.deepEqual(await closed, [130, null]);
    // The process that adopts the checks removes them a moment after they end.
    for (let i = 0; i < 100 && isRunning(checks); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(isRunning(checks), false);
  },
);

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
