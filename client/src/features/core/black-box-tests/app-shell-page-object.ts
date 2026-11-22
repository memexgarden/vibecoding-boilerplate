import type { Locator, Page } from "@playwright/test";

/** The start path, and the header that every page behind the session gate has. */
export class AppShellPageObject {
  constructor(private readonly page: Page) {}

  /**
   * The start path shows the start page to a signed-in user, and sends a
   * visitor to the sign-in page. The test checks which page shows.
   */
  async goto(): Promise<void> {
    await this.page.goto("/");
  }

  userName(name: string): Locator {
    return this.page.getByRole("banner").getByText(name, { exact: true });
  }

  get sidebarTrigger(): Locator {
    return this.page.getByRole("button", {
      name: "Toggle Sidebar",
      exact: true,
    });
  }

  get sidebarDialog(): Locator {
    return this.page.getByRole("dialog", { name: "Sidebar", exact: true });
  }

  get navigation(): Locator {
    return this.page.getByRole("navigation", {
      name: "Main navigation",
      exact: true,
    });
  }

  async openNavigation(): Promise<void> {
    await this.sidebarTrigger.click();
  }

  async closeNavigation(): Promise<void> {
    await this.sidebarDialog.press("Escape");
  }

  /**
   * The reason for a sign-out that failed. It shows below the header. A page
   * can also show an alert, so a test checks the text.
   */
  get signOutMessage(): Locator {
    return this.page.getByRole("alert");
  }

  async signOut(): Promise<void> {
    await this.page
      .getByRole("banner")
      .getByRole("button", { name: "Sign out" })
      .click();
  }
}
