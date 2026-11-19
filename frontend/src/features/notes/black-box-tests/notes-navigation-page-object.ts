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

  get heading(): Locator {
    return this.page.getByRole("heading", {
      name: "Notes",
      level: 1,
      exact: true,
    });
  }

  get editHeading(): Locator {
    return this.page.getByRole("heading", {
      name: "Edit note",
      level: 1,
      exact: true,
    });
  }

  get loadingNotes(): Locator {
    return this.page.getByRole("status", {
      name: "Loading your notes…",
      exact: true,
    });
  }

  noteListItem(title: string): Locator {
    return this.page
      .getByRole("list", { name: "Your notes", exact: true })
      .getByRole("listitem")
      .filter({ hasText: title });
  }

  async openNotesList(): Promise<void> {
    await this.notesLink.click();
    await this.heading.waitFor();
  }

  async cancelEdit(): Promise<void> {
    await this.page
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await this.heading.waitFor();
  }

  get formHeading(): Locator {
    return this.page.getByRole("heading", {
      name: "Add a note",
      level: 2,
      exact: true,
    });
  }

  async addNote(title: string, body = ""): Promise<void> {
    await this.page
      .getByRole("textbox", { name: "Title", exact: true })
      .fill(title);
    await this.page
      .getByRole("textbox", { name: "Note", exact: true })
      .fill(body);
    await this.page
      .getByRole("button", { name: "Add note", exact: true })
      .click();
    await this.page.getByRole("listitem").filter({ hasText: title }).waitFor();
  }

  async editNote(title: string): Promise<void> {
    await this.page
      .getByRole("listitem")
      .filter({ hasText: title })
      .getByRole("link", { name: "Edit", exact: true })
      .click();
    await this.heading.waitFor({ state: "hidden" });
  }

  get saveFailureToast(): Locator {
    return this.page.getByRole("dialog", {
      name: "The note could not be saved",
      exact: true,
    });
  }

  async saveNote(title: string): Promise<void> {
    await this.page
      .getByRole("textbox", { name: "Title", exact: true })
      .fill(title);
    await this.page.getByRole("button", { name: "Save", exact: true }).click();
  }

  get saveError(): Locator {
    return this.page.getByRole("alert");
  }
}
