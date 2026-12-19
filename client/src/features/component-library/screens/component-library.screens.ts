import { test } from "../../core/tests/browser/browser-test.js";
import { captureScreens } from "../../core/tests/browser/screens.js";

const GALLERY = {
  route: "/components",
  url: "/components",
};

test("component gallery", async ({ page }) => {
  test.setTimeout(240_000);
  await captureScreens(page, [
    GALLERY,
    {
      ...GALLERY,
      state: "errors-compact",
      steps: [{ name: "No errors", action: "waitFor" }],
    },
    {
      ...GALLERY,
      state: "audio-time-label",
      steps: [{ name: "Session 30 / 90 s", action: "waitFor" }],
    },
    {
      ...GALLERY,
      state: "errors-details-focused",
      steps: [
        { role: "combobox", name: "Error level", action: "click" },
        { role: "option", name: "Info", action: "click" },
        { role: "button", name: "Debug details", action: "focus" },
      ],
    },
    {
      ...GALLERY,
      state: "errors-details-open",
      steps: [
        { role: "combobox", name: "Error level", action: "click" },
        { role: "option", name: "Info", action: "click" },
        { role: "button", name: "Debug details", action: "click" },
        {
          label: "Debug details for A newer copy is available",
          action: "waitFor",
        },
      ],
    },
    {
      ...GALLERY,
      state: "audio-unavailable",
      steps: [{ name: "Audio unavailable", action: "waitFor" }],
    },
    {
      ...GALLERY,
      state: "audio-running",
      steps: [
        { role: "img", name: "Running live waveform", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "audio-paused",
      steps: [
        { role: "button", name: "Pause waveform", action: "click" },
        { role: "img", name: "Paused live waveform", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "audio-focused-slider",
      steps: [
        { role: "slider", name: "Sample audio position", action: "focus" },
      ],
    },
    {
      ...GALLERY,
      state: "audio-focused-play",
      steps: [
        {
          within: { role: "region", name: "Audio player" },
          role: "button",
          name: "Play the audio",
          action: "focus",
        },
        { name: "Play the audio", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "audio-playing",
      steps: [
        {
          within: { role: "region", name: "Audio player" },
          role: "button",
          name: "Play the audio",
          action: "click",
        },
        {
          within: { role: "region", name: "Audio player" },
          role: "button",
          name: "Pause the audio",
          action: "waitFor",
        },
      ],
    },
    {
      ...GALLERY,
      state: "sortable-focused",
      steps: [{ role: "button", name: "Move Draft", action: "focus" }],
    },
    {
      ...GALLERY,
      state: "sortable-held",
      steps: [
        {
          action: "drag",
          from: { role: "button", name: "Move Draft" },
          to: { role: "button", name: "Move Publish" },
          hold: true,
        },
        { name: "Draft moved to position 3 of 3.", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "sortable-dropped",
      steps: [
        {
          action: "drag",
          from: { role: "button", name: "Move Draft" },
          to: { role: "button", name: "Move Publish" },
        },
        { name: "Dropped Draft at position 3 of 3.", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "skeleton-toast",
      steps: [
        { role: "button", name: "Show toast", action: "click" },
        { name: "Changes saved", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "action-toast",
      element: { role: "dialog", name: "Note moved to the archive" },
      steps: [
        { role: "button", name: "Show toast with action", action: "click" },
        { name: "Note moved to the archive", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "select-open",
      steps: [
        { role: "combobox", name: "Plan", action: "click" },
        { role: "option", name: "Team", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "name-focused",
      steps: [{ role: "textbox", name: "Name", action: "focus" }],
    },
    {
      ...GALLERY,
      state: "search-focused",
      steps: [
        { role: "searchbox", name: "Search the example text", action: "focus" },
      ],
    },
    {
      ...GALLERY,
      state: "checkbox-focused",
      steps: [
        { role: "checkbox", name: "Include archived items", action: "focus" },
      ],
    },
    {
      ...GALLERY,
      state: "radio-focused",
      steps: [{ role: "radio", name: "Email", action: "focus" }],
    },
    {
      ...GALLERY,
      state: "form-error",
      steps: [
        { role: "button", name: "Save contact", action: "click" },
        { name: "Enter a name", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "menu-open",
      steps: [
        { role: "button", name: "Actions", action: "click" },
        { role: "menu", name: "Actions", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "dialog-open",
      steps: [
        { role: "button", name: "Discard changes", action: "click" },
        { role: "dialog", name: "Discard the changes?", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "responsive-dialog-open",
      steps: [
        { role: "button", name: "Edit profile", action: "click" },
        { role: "dialog", name: "Edit profile", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "responsive-dialog-nested",
      steps: [
        { role: "button", name: "Edit profile", action: "click" },
        { role: "button", name: "Username rules", action: "click" },
        { role: "dialog", name: "Username rules", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "history-open",
      steps: [
        { role: "button", name: "History 2", action: "click" },
        {
          name: "Created on 1 November. Edited on 3 November.",
          action: "waitFor",
        },
      ],
    },
    {
      ...GALLERY,
      state: "popover-open",
      steps: [
        { role: "button", name: "Invoice details", action: "click" },
        { role: "dialog", name: "Invoice details", action: "waitFor" },
      ],
    },
    {
      ...GALLERY,
      state: "help-focused",
      steps: [
        {
          role: "button",
          name: "A short help text, on hover and on focus.",
          action: "focus",
        },
        {
          name: "A short help text, on hover and on focus.",
          action: "waitFor",
        },
      ],
    },
  ]);
});
