import { createApp } from "../../core/live/index.js";

const [action, days, ...extra] = process.argv.slice(2);
const app = createApp();
try {
  if (action === "prune" && days && /^\d+$/.test(days) && !extra.length) {
    const deleted = await app.logic.errors.prune(Number(days));
    console.log(`Deleted ${deleted} closed reports.`);
  } else {
    throw new Error("Use prune <days>.");
  }
} finally {
  await app.close();
}
