import { AuthGlobalPlugin } from "./auth-global-plugin.js";
import type { AuthEvent } from "../types.js";
import { type TestDatabase } from "../../core/tests/full-application.js";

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
