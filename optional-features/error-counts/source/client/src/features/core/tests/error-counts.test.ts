import { expect, it } from "vitest";
import { createFullApplication } from "./full-application.js";

it("counts repeats without returning the account or report contents", async () => {
  const { backend, owner } = await createFullApplication();
  for (let occurrence = 0; occurrence < 2; occurrence++) {
    await backend.logic.errors.capture({
      user: owner,
      level: "error",
      key: "export",
      title: "Export failed",
      source: "frontend",
      message: "Try again",
    });
  }
  expect(await backend.logic.errors.counts()).toEqual([
    { source: "frontend", level: "error", total: "2" },
  ]);
});
