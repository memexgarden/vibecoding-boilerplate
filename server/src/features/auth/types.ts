/**
 * Who can have an account. A project selects one mode in its configuration,
 * and the live composition root passes it to the auth Logic classes.
 *
 * - `singleOwner`: one account exists, for `ownerEmail`. An operator creates
 *   it with the `auth:setup-owner` command, and nobody can sign up.
 * - `openSignUp`: a visitor makes an account on the sign-up page, and every
 *   account is admitted.
 */
export type AccountPolicy =
  { mode: "singleOwner"; ownerEmail: string } | { mode: "openSignUp" };

// The SDK keeps the end of a lock in a row that the second step finds only
// through its signed cookie. So a refusal gives this full time as the wait.
export const TWO_FACTOR_LOCK_SECONDS = 15 * 60;

export const TWO_FACTOR_MODES = ["off", "optional", "required"] as const;

/**
 * Whether users sign in with a code from an authenticator app.
 *
 * - `off`: nobody can set it up. An account that set it up earlier still
 *   gets the code step at sign-in.
 * - `optional`: each user chooses.
 * - `required`: an account without it reaches only the routes that
 *   `requireTwoFactorSetup` leaves open, until it sets it up.
 */
export type TwoFactorMode = (typeof TWO_FACTOR_MODES)[number];
