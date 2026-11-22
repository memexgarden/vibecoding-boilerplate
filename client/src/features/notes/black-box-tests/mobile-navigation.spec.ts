import { expect } from "@playwright/test";
import { test } from "../../core/black-box-tests/black-box-test.js";
import { AppShellPageObject } from "../../core/black-box-tests/app-shell-page-object.js";
import { SignInPageObject } from "../../auth/black-box-tests/sign-in-page-object.js";
import { NotesNavigationPageObject } from "./notes-navigation-page-object.js";

test.use({ viewport: { width: 390, height: 844 } });

test("should keep the title and navigation trigger visible at 780px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 780, height: 900 });
  const shell = new AppShellPageObject(page);
  const notes = new NotesNavigationPageObject(page);
  await shell.goto();

  await expect(notes.heading).toBeVisible();
  await expect(shell.sidebarTrigger).toBeVisible();
  await expect(shell.navigation).toBeHidden();
  await shell.openNavigation();
  await expect(shell.sidebarDialog).toBeVisible();
  await expect(notes.notesLink).toBeVisible();
});

test("should open phone navigation with the keyboard and return focus on Escape", async ({
  page,
  owner,
}) => {
  const shell = new AppShellPageObject(page);
  const notes = new NotesNavigationPageObject(page);
  await shell.goto();

  await expect(notes.heading).toBeVisible();
  await expect(shell.navigation).toBeHidden();
  await shell.sidebarTrigger.press("Enter");
  await expect(shell.sidebarDialog).toBeVisible();
  await expect(shell.userName(owner.name)).toBeVisible();
  await expect(notes.notesLink).toHaveAttribute("aria-current", "page");

  await shell.closeNavigation();
  await expect(shell.sidebarTrigger).toBeFocused();
  await expect(shell.sidebarDialog).toBeHidden();
});

test("should close phone navigation after following Notes", async ({
  page,
}) => {
  const shell = new AppShellPageObject(page);
  const notes = new NotesNavigationPageObject(page);
  await notes.goto("/no-such-page");
  await shell.openNavigation();
  await expect(shell.sidebarDialog).toBeVisible();

  await notes.notesLink.click();

  await expect(notes.heading).toBeVisible();
  await expect(shell.sidebarDialog).toBeHidden();
});

test("should sign out from phone navigation", async ({ page }) => {
  const shell = new AppShellPageObject(page);
  const signIn = new SignInPageObject(page);
  await shell.goto();
  await shell.openNavigation();
  await expect(shell.sidebarDialog).toBeVisible();

  await shell.signOut();

  await expect(signIn.heading).toBeVisible();
  await expect(shell.sidebarDialog).toBeHidden();
});
