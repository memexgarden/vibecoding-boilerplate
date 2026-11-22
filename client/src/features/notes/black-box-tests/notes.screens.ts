import { test } from "../../core/black-box-tests/black-box-test.js";
import {
  captureScreens,
  seedThroughApi,
} from "../../core/tests/browser/screens.js";

const FAKE_NOTES = [
  {
    title: "Plan the spring offsite",
    body: "Book the venue by Friday. Ask the team for dates that work.",
  },
  {
    title: "Reading list",
    body: "Three articles about calm technology, and one long report about remote teams that has many details.",
  },
  { title: "Short note", body: "" },
];

test("notes pages", async ({ page }) => {
  await captureScreens(page, [
    {
      route: "/notes",
      url: "/notes",
      state: "empty",
      contentRoot: ".ui-app-content",
    },
  ]);
  const ids: string[] = [];
  for (const note of FAKE_NOTES) {
    const { note: created } = await seedThroughApi<{ note: { id: string } }>(
      page,
      "/api/notes",
      note,
    );
    ids.push(created.id);
  }
  await captureScreens(page, [
    { route: "/notes", url: "/notes", contentRoot: ".ui-app-content" },
    {
      route: "/notes/:noteId",
      url: `/notes/${ids[0]}`,
      contentRoot: ".ui-app-content",
    },
  ]);
});
