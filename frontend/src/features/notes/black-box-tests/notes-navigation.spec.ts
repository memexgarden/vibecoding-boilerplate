import { expect } from "@playwright/test";
import { test } from "../../core/black-box-tests/black-box-test.js";
import { NotesNavigationPageObject } from "./notes-navigation-page-object.js";

test("should put the add form below the page heading", async ({ page }) => {
  const navigation = new NotesNavigationPageObject(page);
  await navigation.goto("/notes");

  await expect(navigation.heading).toBeVisible();
  await expect(navigation.formHeading).toBeVisible();
});

for (const path of ["/notes", "/notes/missing", "/NOTES"]) {
  test(`should mark Notes as current at ${path}`, async ({ page }) => {
    const navigation = new NotesNavigationPageObject(page);
    await navigation.goto(path);

    await expect(navigation.notesLink).toHaveAttribute("aria-current", "page");
  });
}

test("should show the list at once when the user comes back to it", async ({
  page,
  context,
}) => {
  const navigation = new NotesNavigationPageObject(page);
  await navigation.goto("/notes");
  await navigation.addNote("Shopping list");
  await navigation.editNote("Shopping list");
  await expect(navigation.editHeading).toBeVisible();

  // Offline, the list cannot load again. Only the list that the first visit
  // loaded can be on the page.
  await context.setOffline(true);
  await navigation.openNotesList();

  await expect(navigation.noteListItem("Shopping list")).toBeVisible();
  await expect(navigation.loadingNotes).toBeHidden();
});

test("should not mark Notes as current for a similar path prefix", async ({
  page,
}) => {
  const navigation = new NotesNavigationPageObject(page);
  await navigation.goto("/notes-archive");

  await expect(navigation.notesLink).not.toHaveAttribute("aria-current");
});

test("should go back to the list with no new request", async ({ page }) => {
  const navigation = new NotesNavigationPageObject(page);
  await navigation.goto("/notes");
  await navigation.addNote("Trip plan");
  await navigation.editNote("Trip plan");
  await expect(navigation.editHeading).toBeVisible();
  const listLoads: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "GET" &&
      new URL(request.url()).pathname === "/api/notes"
    ) {
      listLoads.push(request.url());
    }
  });

  await page.goBack();

  await expect(navigation.noteListItem("Trip plan")).toBeVisible();
  await expect(navigation.loadingNotes).toBeHidden();
  expect(listLoads).toEqual([]);
});

test("should keep the scroll position of the list when the user comes back to it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 400 });
  const navigation = new NotesNavigationPageObject(page);
  await navigation.goto("/notes");
  for (const title of ["First", "Second", "Third", "Fourth"]) {
    await navigation.addNote(title, "A body that takes room on the page.");
  }
  await navigation.noteListItem("First").scrollIntoViewIfNeeded();
  await expect(navigation.heading).not.toBeInViewport();

  await navigation.editNote("First");
  await expect(navigation.editHeading).toBeInViewport();
  await page.goBack();

  await expect(navigation.noteListItem("First")).toBeInViewport();
  await expect(navigation.heading).not.toBeInViewport();
});
