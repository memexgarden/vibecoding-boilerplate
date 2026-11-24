import { createApp } from "../../core/live/index.js";

try {
  const app = createApp();
  try {
    await app.logic.authTwoFactor.initialize();
    const { user, mode } = await app.logic.authTwoFactor.reset({
      email: process.argv[2],
    });
    const next =
      mode === "required"
        ? "At the next sign-in, the user must set up an authenticator app again."
        : "The next sign-in asks for no code.";
    console.log(
      `Two-factor authentication of ${user.email} is off, each trusted browser is forgotten, and each session of the account is ended. ${next}`,
    );
  } finally {
    await app.close();
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "The two-factor reset failed",
  );
  process.exitCode = 1;
}
