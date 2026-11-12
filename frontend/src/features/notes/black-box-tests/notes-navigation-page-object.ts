import type { Locator, Page } from "@playwright/test";

export class NotesNavigationPageObject {
  constructor(private readonly page: Page) {}

  async goto(path: string): Promise<void> {
    await this.page.goto(path);
  }

  get notesLink(): Locator {
    return this.page
      .getByRole("navigation", { name: "Main navigation", exact: true })
      .getByRole("link", { name: "Notes", exact: true });
  }
}
