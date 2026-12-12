import { createApp } from "../../core/live/index.js";

const [action, days, ...extra] = process.argv.slice(2);
const app = createApp();
try {
  if (action === "counts" && !days) {
    console.log(JSON.stringify(await app.logic.errors.counts()));
  } else if (
    action === "prune" &&
    days &&
    /^\d+$/.test(days) &&
    !extra.length
  ) {
    const deleted = await app.logic.errors.prune(Number(days));
    console.log(`Deleted ${deleted} closed reports.`);
  } else {
    throw new Error("Use counts or prune <days>.");
  }
} finally {
  await app.close();
}
