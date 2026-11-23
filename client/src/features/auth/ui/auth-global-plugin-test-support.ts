import { AuthGlobalPlugin } from "./auth-global-plugin.js";
import type { AuthEvent } from "../types.js";
import {
  type FullApplication,
  type TestDatabase,
} from "../../core/tests/full-application.js";
import { TEST_OWNER_CREDENTIALS } from "../../core/tests/test-owner.js";

export function readUser(db: TestDatabase, email: string) {
  return db
    .selectFrom("user")
    .select(["id", "email", "name"])
    .where("email", "=", email)
    .executeTakeFirst();
}

export async function readUserEmails(db: TestDatabase) {
  const users = await db
    .selectFrom("user")
    .select("email")
    .orderBy("createdAt")
    .execute();
  return users.map((user) => user.email);
}

export async function readSessionUserIds(db: TestDatabase) {
  const sessions = await db.selectFrom("session").select("userId").execute();
  return sessions.map((session) => session.userId);
}

/**
 * The auth SDK counts the attempts on one of its routes, such as
 * `/sign-in/email`, in one row for each caller address.
 */
export async function readAttemptCounts(db: TestDatabase, route: string) {
  const rows = await db
    .selectFrom("rateLimit")
    .select("count")
    .where("key", "like", `%${route}`)
    .execute();
  return rows.map((row) => row.count);
}

export const VISITOR = {
  name: "New User",
  email: "new-user@example.test",
  password: "a-test-password-for-sign-up",
};

/** Every event that the Logic sends from now on, in order. */
export function hearEvents(logic: AuthGlobalPlugin): AuthEvent[] {
  const heard: AuthEvent[] = [];
  logic.events.listen((event) => {
    heard.push(event);
  });
  return heard;
}

export function fillSignUpForm(
  logic: AuthGlobalPlugin,
  fields: typeof VISITOR = VISITOR,
) {
  logic.setSignUpName(fields.name);
  logic.setEmail(fields.email);
  logic.setPassword(fields.password);
}

/**
 * Turn on two-factor authentication for the signed-in owner, through the
 * routes of the setup page. Returns the setup key and the backup codes.
 */
export async function turnOnTwoFactor(
  app: Pick<FullApplication, "global" | "backend">,
) {
  const { auth } = app.global.plugins;
  const { totpUri, backupCodes } = await auth.reader.startTwoFactorSetup(
    TEST_OWNER_CREDENTIALS.password,
  );
  const setupKey = new URL(totpUri).searchParams.get("secret") ?? "";
  await auth.reader.confirmTwoFactorSetup(
    app.backend.authenticator.totpCode(setupKey),
  );
  return { setupKey, backupCodes };
}

export async function readTwoFactor(db: TestDatabase, userId: string) {
  const user = await db
    .selectFrom("user")
    .select("twoFactorEnabled")
    .where("id", "=", userId)
    .executeTakeFirstOrThrow();
  const secrets = await db
    .selectFrom("twoFactor")
    .select(["verified", "backupCodes"])
    .where("userId", "=", userId)
    .execute();
  return { enabled: user.twoFactorEnabled === true, secrets };
}

/** The browsers that the user trusts, as the SDK stores them. */
export async function countTrustedBrowsers(db: TestDatabase, userId: string) {
  const rows = await db
    .selectFrom("verification")
    .select("id")
    .where("value", "=", userId)
    .where("identifier", "like", "trust-device-%")
    .execute();
  return rows.length;
}
