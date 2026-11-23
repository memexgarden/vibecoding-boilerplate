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

  test("second step of the sign-in", async ({ page, owner }) => {
    const signIn = [
      { label: "Email", action: "fill", value: owner.email },
      { label: "Password", action: "fill", value: "a-password" },
      { role: "button", name: "Sign in", action: "click" },
      {
        role: "heading",
        name: "Two‑factor authentication",
        action: "waitFor",
      },
    ] as const;
    const askForCode = {
      url: "**/api/session",
      status: 200,
      json: { secondFactorRequired: true },
    };
    const backupCode = [
      ...signIn,
      { role: "button", name: "Use a backup code", action: "click" },
      { label: "Backup code", action: "fill", value: "abcde-fghij" },
      { role: "button", name: "Verify", action: "click" },
    ] as const;
    await captureScreens(page, [
      {
        route: "/login",
        url: "/login",
        contentRoot: "#root",
        state: "second-factor",
        responses: [askForCode],
        steps: [...signIn],
      },
      {
        route: "/login",
        url: "/login",
        contentRoot: "#root",
        state: "second-factor-wrong-code",
        responses: [
          askForCode,
          {
            url: "**/api/session/second-factor",
            status: 400,
            json: {
              error: {
                code: "INVALID_REQUEST",
                message: "The request is invalid",
                issues: [{ path: "code", message: "The code is not correct" }],
              },
            },
          },
        ],
        steps: [
          ...backupCode,
          { name: "The code is not correct", action: "waitFor" },
        ],
      },
      {
        route: "/login",
        url: "/login",
        contentRoot: "#root",
        state: "second-factor-expired",
        responses: [
          askForCode,
          {
            url: "**/api/session/second-factor",
            status: 401,
            json: {
              error: {
                code: "UNAUTHENTICATED",
                message: "The sign-in expired. Sign in again.",
              },
            },
          },
        ],
        steps: [
          ...backupCode,
          { name: "The sign-in expired. Sign in again.", action: "waitFor" },
        ],
      },
      {
        route: "/login",
        url: "/login",
        contentRoot: "#root",
        state: "second-factor-unavailable",
        responses: [
          askForCode,
          {
            url: "**/api/session/second-factor",
            status: 503,
            json: {
              error: {
                code: "UNAVAILABLE",
                message: "The service is not available. Try again later.",
              },
            },
          },
        ],
        steps: [...backupCode, { role: "alert", name: "", action: "waitFor" }],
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

const SETUP = {
  totpUri:
    "otpauth://totp/Example:owner%40example.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Example&digits=6&period=30",
  backupCodes: [
    "a1b2c-d3e4f",
    "g5h6i-j7k8l",
    "m9n0o-p1q2r",
    "s3t4u-v5w6x",
    "y7z8a-b9c0d",
    "e1f2g-h3i4j",
    "k5l6m-n7o8p",
    "q9r0s-t1u2v",
    "w3x4y-z5a6b",
    "c7d8e-f9g0h",
  ],
};

function me(
  owner: { email: string; name: string },
  twoFactor: {
    mode?: "optional" | "required";
    enabled: boolean;
    setupRequired: boolean;
  },
) {
  return {
    url: "**/api/me",
    status: 200,
    json: {
      // The black box tests know no ID, and the page shows none.
      user: { id: "screen-owner", email: owner.email, name: owner.name },
      twoFactor: { mode: "optional", ...twoFactor },
    },
  };
}

const start = [
  { label: "Password", action: "fill", value: "a-password" },
  { role: "button", name: "Continue", action: "click" },
  {
    role: "heading",
    name: "1. Add the account to your app",
    action: "waitFor",
  },
] as const;
const setupResponse = {
  url: "**/api/two-factor/setup",
  status: 200,
  json: SETUP,
};

test.describe("two-factor page", () => {
  // The copy buttons write to the clipboard, which a browser allows only with this permission.
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("two-factor setup", async ({ page, owner }) => {
    const profile = me(owner, { enabled: false, setupRequired: false });
    await captureScreens(page, [
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        responses: [profile],
      },
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "wrong-password",
        responses: [
          profile,
          {
            url: "**/api/two-factor/setup",
            status: 400,
            json: {
              error: {
                code: "INVALID_REQUEST",
                message: "The request is invalid",
                issues: [
                  { path: "password", message: "The password is not correct" },
                ],
              },
            },
          },
        ],
        steps: [
          { label: "Password", action: "fill", value: "wrong-password" },
          { role: "button", name: "Continue", action: "click" },
          { name: "The password is not correct", action: "waitFor" },
        ],
      },
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "start-unavailable",
        responses: [
          profile,
          {
            url: "**/api/two-factor/setup",
            status: 503,
            json: {
              error: {
                code: "UNAVAILABLE",
                message: "The service is not available. Try again later.",
              },
            },
          },
        ],
        steps: [
          { label: "Password", action: "fill", value: "a-password" },
          { role: "button", name: "Continue", action: "click" },
          { name: "The setup did not start", action: "waitFor" },
        ],
      },
    ]);
  });

  test("two-factor setup steps", async ({ page, owner }) => {
    const profile = me(owner, { enabled: false, setupRequired: false });
    await captureScreens(page, [
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "setup",
        responses: [profile, setupResponse],
        steps: [...start],
      },
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "setup-copied",
        responses: [profile, setupResponse],
        steps: [
          ...start,
          { role: "button", name: "Copy the setup key", action: "click" },
          {
            role: "button",
            name: "Copy the setup key, copied",
            action: "waitFor",
          },
        ],
      },
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "setup-wrong-code",
        responses: [
          profile,
          setupResponse,
          {
            url: "**/api/two-factor/setup/confirm",
            status: 400,
            json: {
              error: {
                code: "INVALID_REQUEST",
                message: "The request is invalid",
                issues: [{ path: "code", message: "The code is not correct" }],
              },
            },
          },
        ],
        steps: [
          ...start,
          { role: "button", name: "Turn on", action: "click" },
          { name: "The code is not correct", action: "waitFor" },
        ],
      },
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "setup-unavailable",
        responses: [
          profile,
          setupResponse,
          {
            url: "**/api/two-factor/setup/confirm",
            status: 503,
            json: {
              error: {
                code: "UNAVAILABLE",
                message: "The service is not available. Try again later.",
              },
            },
          },
        ],
        steps: [
          ...start,
          { role: "button", name: "Turn on", action: "click" },
          { name: "The setup failed", action: "waitFor" },
        ],
      },
    ]);
  });

  test("two-factor management", async ({ page, owner }) => {
    await captureScreens(page, [
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "navigation-toggled",
        responses: [me(owner, { enabled: false, setupRequired: false })],
        steps: [
          { role: "button", name: "Toggle Sidebar", action: "click" },
          {
            role: "dialog",
            name: "Sidebar",
            action: "waitFor",
            width: "phone",
          },
          {
            role: "link",
            name: "Two-factor authentication",
            action: "waitFor",
          },
        ],
      },
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "enabled",
        responses: [me(owner, { enabled: true, setupRequired: false })],
      },
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "new-backup-codes",
        responses: [
          me(owner, { enabled: true, setupRequired: false }),
          {
            url: "**/api/two-factor/backup-codes",
            status: 200,
            json: { backupCodes: SETUP.backupCodes },
          },
        ],
        steps: [
          { label: "Password", action: "fill", value: "a-password" },
          { role: "button", name: "Make new backup codes", action: "click" },
          { role: "button", name: "I saved the codes", action: "waitFor" },
        ],
      },
      {
        route: "/two-factor",
        url: "/notes",
        contentRoot: "main.ui-page-content",
        state: "required",
        responses: [
          me(owner, { mode: "required", enabled: false, setupRequired: true }),
        ],
        steps: [
          {
            role: "heading",
            name: "Set up two‑factor authentication",
            action: "waitFor",
          },
        ],
      },
      {
        route: "/two-factor",
        url: "/two-factor",
        contentRoot: ".ui-app-content",
        state: "new-backup-codes-unavailable",
        responses: [
          me(owner, { enabled: true, setupRequired: false }),
          {
            url: "**/api/two-factor/backup-codes",
            status: 503,
            json: {
              error: {
                code: "UNAVAILABLE",
                message: "The service is not available. Try again later.",
              },
            },
          },
        ],
        steps: [
          { label: "Password", action: "fill", value: "a-password" },
          { role: "button", name: "Make new backup codes", action: "click" },
          { name: "No new backup codes", action: "waitFor" },
        ],
      },
    ]);
  });
});
