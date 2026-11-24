/**
 * Tables the auth SDK creates and migrates. The SDK owns their shape and all
 * writes; our code only reads them. Check these against the SDK's schema when
 * upgrading it. A new camelCase field also needs an entry in the column maps
 * of `BetterAuthService`.
 */
export interface AuthTables {
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    image: string | null;
    /** The SDK sets it when the user confirms an authenticator app. */
    twoFactorEnabled: boolean | null;
    createdAt: Date;
    updatedAt: Date;
  };
  /**
   * The authenticator secret and the backup codes of one user, both
   * encrypted with the auth secret. `verified` is false until the user
   * confirms the app with a first code.
   */
  twoFactor: {
    id: string;
    userId: string;
    secret: string;
    backupCodes: string;
    verified: boolean | null;
    /** Wrong codes in a row. The SDK locks the account at 10 for 15 minutes. */
    failedVerificationCount: number | null;
    lockedUntil: Date | null;
  };
  session: {
    id: string;
    userId: string;
    token: string;
    expiresAt: Date;
    ipAddress: string | null;
    userAgent: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  account: {
    id: string;
    userId: string;
    accountId: string;
    providerId: string;
    accessToken: string | null;
    refreshToken: string | null;
    idToken: string | null;
    accessTokenExpiresAt: Date | null;
    refreshTokenExpiresAt: Date | null;
    scope: string | null;
    password: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  verification: {
    id: string;
    identifier: string;
    value: string;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
  };
  /** One row for each caller address and auth route that the rate limits count. */
  rateLimit: {
    id: string;
    /** The caller's address and the auth route, as `<address>|<route>`. */
    key: string;
    count: number;
    /** Milliseconds since the epoch. `pg` returns a string, PGlite a number. */
    lastRequest: string | number;
  };
}
