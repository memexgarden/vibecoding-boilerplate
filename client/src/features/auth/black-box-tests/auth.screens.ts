import { test } from "../../core/black-box-tests/black-box-test.js";
import { captureScreens } from "../../core/tests/browser/screens.js";

test.describe("sign-in page", () => {
  test.use({ authenticated: false });

  test("sign-in page", async ({ page, owner }) => {
    await captureScreens(page, [
      { route: "/login", url: "/login", contentRoot: "#root" },
      {
        route: "/login",
        url: "/login",
        contentRoot: "#root",
        state: "wrong-password",
        responses: [
          {
            url: "**/api/session",
            status: 401,
            json: {
              error: {
                code: "UNAUTHENTICATED",
                message: "Invalid email or password",
              },
            },
          },
        ],
        steps: [
          { label: "Email", action: "fill", value: owner.email },
          { label: "Password", action: "fill", value: "wrong-password" },
          { role: "button", name: "Sign in", action: "click" },
          { name: "Invalid email or password", action: "waitFor" },
        ],
      },
    ]);
  });

  test("session check failure", async ({ page }) => {
    await captureScreens(page, [
      {
        route: "/",
        url: "/",
        state: "session-error",
        responses: [
          {
            url: "**/api/me",
            status: 503,
            json: {
              error: {
                code: "UNAVAILABLE",
                message: "Cannot check your session. Try again.",
              },
            },
          },
        ],
        steps: [
          {
            role: "heading",
            name: "Unable to check your session",
            action: "waitFor",
          },
        ],
      },
    ]);
  });
});

test.describe("sign-up page", () => {
  test.use({ accountMode: "openSignUp", authenticated: false });

  test("sign-in with sign-up open", async ({ page }) => {
    await captureScreens(page, [
      {
        route: "/login",
        url: "/login",
        state: "sign-up-open",
        contentRoot: "#root",
      },
    ]);
  });

  test("sign-up page", async ({ page }) => {
    await captureScreens(page, [
      { route: "/sign-up", url: "/sign-up", contentRoot: "#root" },
    ]);
  });
});
