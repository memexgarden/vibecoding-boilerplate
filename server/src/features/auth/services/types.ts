export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthSession {
  user: AuthUser;
  session: { id: string; userId: string; expiresAt: Date };
  /** The account asks for a code from an authenticator app at each sign-in. */
  twoFactorEnabled: boolean;
}

export interface AuthConfiguration {
  /** Session secret, at least 32 characters. */
  secret: string;
  /** The server's HTTP(S) origin, without a path. */
  baseUrl: string;
  trustedOrigins: string[];
  /**
   * Lets a visitor make an account with `signUpWithPassword`. The auth Logic
   * decides this first. The provider refuses a second time when it is false.
   */
  allowSignUp: boolean;
}

/** A session change, with headers (such as cookies) the HTTP response must carry. */
export interface SessionChange {
  responseHeaders: Headers;
}

interface RateLimited {
  ok: false;
  reason: "rateLimited";
  /** `undefined` when the provider gives no wait. */
  retryAfterSeconds: number | undefined;
}

export type PasswordSignInResult =
  | ({ ok: true; user: AuthUser } & SessionChange)
  /**
   * The password was correct, and the account has two-factor
   * authentication. The headers hold the cookie of the second step, and no
   * session.
   */
  | ({ ok: true; secondFactorRequired: true } & SessionChange)
  | { ok: false; reason: "invalidCredentials" | "untrustedOrigin" }
  | RateLimited;

/** A code from an authenticator app, or one of the account's backup codes. */
export type SecondFactorMethod = "totp" | "backupCode";

export type SecondFactorResult =
  | ({ ok: true; user: AuthUser } & SessionChange)
  | {
      ok: false;
      /**
       * `invalidCode`: the code is wrong, and the user can try again.
       * `challengeEnded`: the second step has expired, or had too many wrong
       * codes, so the user must give the password again. `locked`: the
       * account had too many wrong codes, and refuses each code for a time.
       */
      reason: "invalidCode" | "challengeEnded" | "locked" | "untrustedOrigin";
    }
  | RateLimited;

export type TwoFactorSetupResult =
  | {
      ok: true;
      /** The `otpauth://` address that an authenticator app reads. */
      totpUri: string;
      backupCodes: string[];
    }
  | { ok: false; reason: "invalidPassword" | "alreadyEnabled" }
  | RateLimited;

export type TwoFactorConfirmResult =
  | ({ ok: true } & SessionChange)
  | { ok: false; reason: "invalidCode" | "notStarted" }
  | RateLimited;

export type BackupCodesResult =
  | { ok: true; backupCodes: string[] }
  | { ok: false; reason: "invalidPassword" | "notEnabled" }
  | RateLimited;

export type PasswordSignUpResult =
  | ({ ok: true; user: AuthUser } & SessionChange)
  | { ok: false; reason: "closed" | "emailTaken" | "untrustedOrigin" }
  | RateLimited;

export type PasswordResetResult =
  | { ok: true; user: AuthUser }
  | { ok: false; reason: "noAccount" }
  | {
      ok: false;
      reason: "passwordLength";
      minLength: number;
      maxLength: number;
    };

/**
 * What the provider needs to know about the caller of a session route. The
 * request headers carry the caller's origin for the provider's origin check.
 * The provider counts attempts for its rate limits by `clientAddress`. Callers
 * without an address share one count.
 */
export interface SessionRequest {
  requestHeaders: Headers;
  clientAddress?: string | undefined;
}

/** Authentication boundary. Session identity belongs to the request, never this Service. */
export interface AuthServiceInterface {
  readonly trustedOrigins: readonly string[];
  getSession(props: { headers: Headers }): Promise<AuthSession | null>;
  signInWithPassword(
    props: SessionRequest & { email: string; password: string },
  ): Promise<PasswordSignInResult>;
  signUpWithPassword(
    props: SessionRequest & { email: string; name: string; password: string },
  ): Promise<PasswordSignUpResult>;
  /**
   * The second step of a sign-in. The request headers carry the cookie that
   * `signInWithPassword` set. With `trustDevice`, a later sign-in on this
   * browser asks for no code for 30 days.
   */
  verifySecondFactor(
    props: SessionRequest & {
      method: SecondFactorMethod;
      code: string;
      trustDevice: boolean;
    },
  ): Promise<SecondFactorResult>;
  /**
   * Make a new authenticator secret and backup codes for the caller's
   * account. The account asks for a code at sign-in only after
   * `confirmTwoFactorSetup`.
   */
  startTwoFactorSetup(
    props: SessionRequest & { password: string },
  ): Promise<TwoFactorSetupResult>;
  /** Turn on two-factor authentication with a first code from the app. */
  confirmTwoFactorSetup(
    props: SessionRequest & { code: string },
  ): Promise<TwoFactorConfirmResult>;
  /** Replace the caller's backup codes. The old codes stop working. */
  replaceBackupCodes(
    props: SessionRequest & { password: string },
  ): Promise<BackupCodesResult>;
  /** End the caller's session. Succeeds when there is no session. */
  signOut(props: SessionRequest): Promise<SessionChange>;
  migrate(): Promise<void>;
  /**
   * Trusted setup code only. It has no public HTTP endpoint, no rate limit,
   * and no check of the account policy.
   */
  createAccount(props: {
    email: string;
    name: string;
    password: string;
  }): Promise<AuthUser>;
  /**
   * Trusted operator code only. It has no public HTTP endpoint and asks for
   * no proof that the caller is the account's user. It also ends each session
   * of the account.
   */
  resetPassword(props: {
    email: string;
    password: string;
  }): Promise<PasswordResetResult>;
  /**
   * Trusted operator code only, for a user who lost the authenticator app
   * and the backup codes. It turns off two-factor authentication, forgets
   * each trusted browser, and ends each session of the account.
   */
  resetTwoFactor(props: {
    email: string;
  }): Promise<
    { ok: true; user: AuthUser } | { ok: false; reason: "noAccount" }
  >;
}
