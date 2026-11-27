import { test } from "../tests/browser/browser-test.js";
import { captureScreens } from "../tests/browser/screens.js";

test("root redirect", async ({ page }) => {
  await captureScreens(page, [
    { route: "/", url: "/", contentRoot: ".ui-app-content" },
    {
      route: "/",
      url: "/",
      state: "navigation-toggled",
      contentRoot: ".ui-app-content",
      steps: [
        { role: "button", name: "Toggle Sidebar", action: "click" },
        { role: "dialog", name: "Sidebar", action: "waitFor", width: "phone" },
      ],
    },
    {
      route: "/",
      url: "/",
      state: "navigation-focused",
      contentRoot: ".ui-app-content",
      steps: [{ role: "button", name: "Toggle Sidebar", action: "focus" }],
    },
  ]);
});

test("not-found page", async ({ page }) => {
  await captureScreens(page, [
    { route: "*", url: "/no-such-page", contentRoot: ".ui-app-content" },
  ]);
});

test("app error fallback", async ({ page }) => {
  await captureScreens(page, [
    {
      route: "*",
      url: "/no-such-page",
      state: "app-error",
      responses: [
        {
          url: "**/api/me",
          status: 200,
          json: {
            user: {
              id: "broken",
              email: "owner@example.test",
              name: { not: "text" },
            },
          },
        },
      ],
      steps: [
        {
          role: "button",
          name: "Toggle Sidebar",
          action: "click",
          width: "phone",
        },
        { role: "heading", name: "Something went wrong", action: "waitFor" },
      ],
    },
  ]);
});

test("sign-out failure", async ({ page }) => {
  await captureScreens(page, [
    {
      route: "*",
      url: "/no-such-page",
      state: "sign-out-error",
      contentRoot: ".ui-app-content",
      offlineBeforeSteps: true,
      steps: [
        {
          role: "button",
          name: "Toggle Sidebar",
          action: "click",
          width: "phone",
        },
        { role: "dialog", name: "Sidebar", action: "waitFor", width: "phone" },
        { role: "button", name: "Sign out", action: "click" },
        { role: "alert", name: "", action: "waitFor" },
      ],
    },
  ]);
});
