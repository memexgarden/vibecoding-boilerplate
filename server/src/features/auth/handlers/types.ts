import type { TwoFactorState } from "../logic/auth-two-factor-logic.js";
import type { AuthSession } from "../services/types.js";

/** Verified identity is scoped to a single HTTP request. */
export interface AuthEnvironment {
  Variables: { auth: AuthSession; twoFactor: TwoFactorState };
}
