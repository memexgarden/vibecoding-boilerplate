import type { Locator, Page } from "@playwright/test";

export class ComponentLibraryPageObject {
  get unavailableAudioMessage(): Locator {
    return this.audioSection.getByText("Audio unavailable", { exact: true });
  }

  get compactErrorHistory(): Locator {
    return this.section("Compact error history");
  }

  get errorRows(): Locator {
    return this.page
      .getByRole("list", { name: "Tracked errors", exact: true })
      .getByRole("listitem");
  }

  get noMatchingErrors(): Locator {
    return this.page.getByText("No errors match these filters", {
      exact: true,
    });
  }

  async filterErrors(
    name: "level" | "state" | "time",
    value: string,
  ): Promise<void> {
    await this.page
      .getByRole("combobox", { name: `Error ${name}`, exact: true })
      .click();
    await this.page.getByRole("option", { name: value, exact: true }).click();
  }

  get audioSection(): Locator {
    return this.section("Audio");
  }

  get defaultAudioPlayer(): Locator {
    return this.audioSection.getByRole("region", {
      name: "Audio player",
      exact: true,
    });
  }

  get customAudioPlayer(): Locator {
    return this.audioSection.getByRole("region", {
      name: "Audio player with a custom time label",
      exact: true,
    });
  }

  get playAudio(): Locator {
    return this.defaultAudioPlayer.getByRole("button", {
      name: "Play the audio",
      exact: true,
    });
  }

  get pauseAudio(): Locator {
    return this.defaultAudioPlayer.getByRole("button", {
      name: "Pause the audio",
      exact: true,
    });
  }

  get audioPosition(): Locator {
    return this.audioSection.getByRole("slider", {
      name: "Sample audio position",
      exact: true,
    });
  }

  get runningWaveform(): Locator {
    return this.audioSection.getByRole("img", {
      name: "Running live waveform",
      exact: true,
    });
  }

  get pausedWaveform(): Locator {
    return this.audioSection.getByRole("img", {
      name: "Paused live waveform",
      exact: true,
    });
  }

  get unavailableAudio(): Locator {
    return this.audioSection.getByRole("slider", {
      name: "Unavailable audio position",
      exact: true,
    });
  }

  async toggleWaveform(paused: boolean): Promise<void> {
    await this.audioSection
      .getByRole("button", {
        name: paused ? "Pause waveform" : "Resume waveform",
        exact: true,
      })
      .click();
  }

  async toggleAudio(playing: boolean): Promise<void> {
    await (playing ? this.pauseAudio : this.playAudio).click();
  }

  async seekAudio(key: string): Promise<void> {
    await this.audioPosition.focus();
    await this.audioPosition.press(key);
  }

  constructor(private readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto("/components");
  }

  get heading(): Locator {
    return this.page.getByRole("heading", {
      name: "Component library",
      exact: true,
      level: 1,
    });
  }

  get pageHeadings(): Locator {
    return this.page.getByRole("heading", { level: 1 });
  }

  get coreParts(): Locator {
    return this.section("Page layout");
  }

  section(name: string): Locator {
    return this.page.getByRole("region", { name, exact: true });
  }

  get feedbackSection(): Locator {
    return this.section("Badge, Alert, Empty, Spinner, Skeleton, Typography");
  }

  get infoMessage(): Locator {
    return this.feedbackSection
      .getByRole("status")
      .filter({ hasText: "A fact the person should know." });
  }

  get errorMessage(): Locator {
    return this.feedbackSection.getByRole("alert");
  }

  get emptyMessage(): Locator {
    return this.feedbackSection.getByText("No notes yet.", { exact: true });
  }

  get loadingSummary(): Locator {
    return this.feedbackSection.getByRole("status", {
      name: "Loading the summary",
      exact: true,
    });
  }

  get notifications(): Locator {
    return this.section("Settings fields");
  }

  get emailSummarySwitch(): Locator {
    return this.notifications.getByRole("switch", {
      name: "Email summary",
      exact: true,
    });
  }

  get textMessagesSwitch(): Locator {
    return this.notifications.getByRole("switch", {
      name: "Text messages",
      exact: true,
    });
  }

  get nameInput(): Locator {
    return this.page.getByRole("textbox", { name: "Name", exact: true });
  }

  get contactNameInput(): Locator {
    return this.formSection.getByLabel("Contact name", { exact: true });
  }

  get planSelect(): Locator {
    return this.page.getByRole("combobox", { name: "Plan", exact: true });
  }

  planOption(name: string): Locator {
    return this.page.getByRole("option", { name, exact: true });
  }

  get archiveCheckbox(): Locator {
    return this.page.getByRole("checkbox", {
      name: "Include archived items",
      exact: true,
    });
  }

  channelOption(name: string): Locator {
    return this.page
      .getByRole("radiogroup", { name: "Channel", exact: true })
      .getByRole("radio", { name, exact: true });
  }

  get searchInput(): Locator {
    return this.page.getByRole("searchbox", {
      name: "Search the example text",
      exact: true,
    });
  }

  get searchMatch(): Locator {
    return this.page.getByText("overdue", { exact: true });
  }

  get emailInput(): Locator {
    return this.page.getByRole("textbox", { name: "Email", exact: true });
  }

  get noteInput(): Locator {
    return this.formSection.getByRole("textbox", { name: "Note", exact: true });
  }

  async cancelContact(): Promise<void> {
    await this.formSection
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
  }

  async fillName(name: string): Promise<void> {
    await this.nameInput.fill(name);
  }

  get disabledButton(): Locator {
    return this.page.getByRole("button", { name: "Disabled", exact: true });
  }

  get busyButton(): Locator {
    return this.page.getByRole("button", { name: "Saving…", exact: true });
  }

  get pageLink(): Locator {
    return this.page.getByRole("link", { name: "Link to a page", exact: true });
  }

  get siteLink(): Locator {
    return this.page.getByRole("link", { name: "Link to a site", exact: true });
  }

  get zoomGroup(): Locator {
    return this.page.getByRole("group", { name: "Zoom", exact: true });
  }

  get editButton(): Locator {
    return this.page.getByRole("button", { name: "Edit", exact: true });
  }

  get removeButton(): Locator {
    return this.section("Button, Group").getByRole("button", {
      name: "Remove",
      exact: true,
    });
  }

  filterTab(name: "Open" | "Closed"): Locator {
    return this.page
      .getByRole("tablist", { name: "Example filter", exact: true })
      .getByRole("tab", {
        name: `${name} ${name === "Open" ? 3 : 1}`,
        exact: true,
      });
  }

  partsTab(name: "Open" | "Closed"): Locator {
    return this.page
      .getByRole("tablist", { name: "Example parts", exact: true })
      .getByRole("tab", { name, exact: true });
  }

  get navigationLink(): Locator {
    return this.page
      .getByRole("navigation", { name: "Example links", exact: true })
      .getByRole("link", { name: "Components", exact: true });
  }

  get actionsTrigger(): Locator {
    return this.page.getByRole("button", { name: "Actions", exact: true });
  }

  get actionsMenu(): Locator {
    return this.page.getByRole("menu", { name: "Actions", exact: true });
  }

  async chooseMenuAction(name: string): Promise<void> {
    await this.actionsMenu.getByRole("menuitem", { name, exact: true }).click();
  }

  lastMenuAction(name: string): Locator {
    return this.page.getByText(`Last menu action: ${name}`, { exact: true });
  }

  get formSection(): Locator {
    return this.section("Field, Fieldset, Form");
  }

  async saveContact(): Promise<void> {
    await this.formSection
      .getByRole("button", { name: "Save contact", exact: true })
      .click();
  }

  get nameError(): Locator {
    return this.formSection.getByText("Enter a name", { exact: true });
  }

  async fillContactName(name: string): Promise<void> {
    await this.formSection.getByLabel("Contact name").fill(name);
  }

  get saved(): Locator {
    return this.formSection.getByText("Saved.", { exact: true });
  }

  get discardTrigger(): Locator {
    return this.section("Menu, Collapsible, Dialog, Popover").getByRole(
      "button",
      { name: "Discard changes", exact: true },
    );
  }

  get dialog(): Locator {
    return this.page.getByRole("dialog", { name: "Discard the changes?" });
  }

  dialogButton(name: string): Locator {
    return this.dialog.getByRole("button", { name, exact: true });
  }

  async clickOutsideDialog(): Promise<void> {
    await this.page.mouse.click(0, 0);
  }

  get profileTrigger(): Locator {
    return this.section("Responsive dialog").getByRole("button", {
      name: "Edit profile",
      exact: true,
    });
  }

  get profileDialog(): Locator {
    return this.page.getByRole("dialog", { name: "Edit profile", exact: true });
  }

  get profileCloseIcon(): Locator {
    return this.profileDialog.getByRole("button", {
      name: "Close",
      exact: true,
    });
  }

  get displayName(): Locator {
    return this.profileDialog.getByLabel("Display name", { exact: true });
  }

  get saveProfile(): Locator {
    return this.profileDialog.getByRole("button", {
      name: "Save profile",
      exact: true,
    });
  }

  get usernameRulesTrigger(): Locator {
    return this.profileDialog.getByRole("button", {
      name: "Username rules",
      exact: true,
    });
  }

  get usernameRules(): Locator {
    return this.page.getByRole("dialog", {
      name: "Username rules",
      exact: true,
    });
  }

  /** The handle is decoration, so it has no role or name. */
  sheetHandle(dialog: Locator): Locator {
    return dialog.locator('[data-slot="drawer-bar"]');
  }

  async swipeDown(dialog: Locator): Promise<void> {
    const box = await dialog.boundingBox();
    if (!box) {
      throw new Error("The sheet is not visible.");
    }
    const x = box.x + box.width / 2;
    const session = await this.page.context().newCDPSession(this.page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: y === undefined ? [] : [{ x, y }],
      });
    await touch("touchStart", box.y + 8);
    for (let step = 1; step <= 12; step += 1) {
      await touch("touchMove", box.y + 8 + ((box.height - 16) * step) / 12);
    }
    await touch("touchEnd");
    await session.detach();
  }

  get historyTrigger(): Locator {
    return this.page.getByRole("button", { name: "History 2", exact: true });
  }

  get history(): Locator {
    return this.page.getByText("Created on 1 November. Edited on 3 November.", {
      exact: true,
    });
  }

  get helpTrigger(): Locator {
    return this.page.getByRole("button", {
      name: "A short help text, on hover and on focus.",
      exact: true,
    });
  }

  get help(): Locator {
    return this.page.getByText("A short help text, on hover and on focus.", {
      exact: true,
    });
  }

  get popoverTrigger(): Locator {
    return this.page.getByRole("button", {
      name: "Invoice details",
      exact: true,
    });
  }

  get popover(): Locator {
    return this.page.getByRole("dialog", {
      name: "Invoice details",
      exact: true,
    });
  }

  get invoiceList(): Locator {
    return this.page.getByRole("list", { name: "Example list", exact: true });
  }

  get invoiceItems(): Locator {
    return this.invoiceList.getByRole("listitem");
  }

  get invoiceTable(): Locator {
    return this.page.getByRole("table", {
      name: "Example invoices",
      exact: true,
    });
  }

  invoiceAmount(name: string): Locator {
    return this.invoiceTable.getByRole("row", { name, exact: true });
  }

  get invoiceDetails(): Locator {
    return this.section("Card, List, Table").getByRole("definition");
  }

  get publishingSteps(): Locator {
    return this.section("Sortable list").getByRole("list", {
      name: "Publishing steps",
      exact: true,
    });
  }

  get publishingItems(): Locator {
    return this.publishingSteps.getByRole("listitem");
  }

  get sortableAnnouncement(): Locator {
    return this.section("Sortable list").getByRole("status");
  }

  moveHandle(name: string): Locator {
    return this.publishingSteps.getByRole("button", {
      name: `Move ${name}`,
      exact: true,
    });
  }

  async dragStep(from: string, to: string, hold = false): Promise<void> {
    await this.publishingSteps.scrollIntoViewIfNeeded();
    const start = await this.moveHandle(from).boundingBox();
    const end = await this.moveHandle(to).boundingBox();
    if (!start || !end) {
      throw new Error("The publishing step handles are not visible.");
    }
    await this.page.mouse.move(
      start.x + start.width / 2,
      start.y + start.height / 2,
    );
    await this.page.mouse.down();
    await this.page.mouse.move(
      start.x + start.width / 2,
      end.y + end.height / 2,
      { steps: 12 },
    );
    if (!hold) {
      await this.releaseStep();
    }
  }

  async releaseStep(): Promise<void> {
    await this.page.mouse.up();
  }

  get draggedStep(): Locator {
    return this.section("Sortable list")
      .getByText("Draft", { exact: true })
      .nth(1);
  }

  async dragStepWithTouch(from: string, to: string): Promise<void> {
    await this.publishingSteps.scrollIntoViewIfNeeded();
    const start = await this.moveHandle(from).boundingBox();
    const end = await this.moveHandle(to).boundingBox();
    if (!start || !end) {
      throw new Error("The publishing step handles are not visible.");
    }
    const session = await this.page.context().newCDPSession(this.page);
    try {
      const touchX = start.x + start.width / 2;
      const startY = start.y + start.height / 2;
      const endY = end.y + end.height / 2;
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: touchX, y: startY }],
      });
      for (let step = 1; step <= 12; step++) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            { x: touchX, y: startY + ((endY - startY) * step) / 12 },
          ],
        });
      }
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } finally {
      await session.detach();
    }
  }

  async moveStepWithKeyboard(
    name: string,
    key: "ArrowDown" | "ArrowUp",
    cancel = false,
  ): Promise<void> {
    await this.publishingSteps.scrollIntoViewIfNeeded();
    const items = await this.publishingItems.allTextContents();
    const position = items.indexOf(name) + (key === "ArrowDown" ? 2 : 0);
    const handle = this.moveHandle(name);
    await handle.focus();
    await handle.press("Space", { delay: 50 });
    await this.publishingSteps
      .getByRole("button", { name: `Move ${name}`, exact: true, pressed: true })
      .waitFor();
    await this.sortableAnnouncement
      .filter({
        hasText: `${name} moved to position ${items.indexOf(name) + 1} of ${items.length}.`,
      })
      .waitFor();
    await handle.press(key);
    await this.sortableAnnouncement
      .filter({
        hasText: `${name} moved to position ${position} of ${items.length}.`,
      })
      .waitFor();
    await handle.press(cancel ? "Escape" : "Space");
  }
}
