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

test("should not mark Notes as current for a similar path prefix", async ({
  page,
}) => {
  const navigation = new NotesNavigationPageObject(page);
  await navigation.goto("/notes-archive");

  await expect(navigation.notesLink).not.toHaveAttribute("aria-current");
});
