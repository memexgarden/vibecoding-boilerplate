import { Logic } from "@app/common/features/core/logic/logic";
import type { BackendLogicProps } from "../../core/logic/types.js";
import { AppError, tooManyAttempts } from "../../core/errors/app-error.js";
import type {
  AuthSession,
  AuthUser,
  SessionChange,
  SessionRequest,
} from "../services/types.js";
import type { AccountPolicy, TwoFactorMode } from "../types.js";

type AuthTwoFactorProps = BackendLogicProps<never, "auth"> & {
  accountPolicy: AccountPolicy;
  twoFactor: TwoFactorMode;
};

/** What the page and the gate need to know about the caller's account. */
export interface TwoFactorState {
  mode: TwoFactorMode;
  enabled: boolean;
  /** The account must turn it on before it uses the app. */
  setupRequired: boolean;
}

// The same shape as a validation failure, so the page shows the message at
// the field.
function fieldRefusal(path: string, message: string): AppError {
  return new AppError({
    code: "INVALID_REQUEST",
    message: "The request is invalid",
    issues: [{ path, message }],
  });
}

const WRONG_PASSWORD = () =>
  fieldRefusal("password", "The password is not correct");

/** The setup of an authenticator app, its backup codes, and the operator's reset. */
export class AuthTwoFactorLogic extends Logic<
  AuthTwoFactorProps,
  Record<string, never>
> {
  constructor(deps: AuthTwoFactorProps) {
    super({ deps, initialState: {} });
  }

  stateOf({ auth }: { auth: AuthSession }): TwoFactorState {
    const { twoFactor: mode } = this.deps;
    return {
      mode,
      enabled: auth.twoFactorEnabled,
      setupRequired: mode === "required" && !auth.twoFactorEnabled,
    };
  }

  // The plugin stays installed when the mode is `off`, so an account that set
  // it up earlier keeps its code step. Only a new setup is refused.
  private refuseWhenOff() {
    if (this.deps.twoFactor === "off") {
      throw new AppError({
        code: "FORBIDDEN",
        message: "Two-factor authentication is off",
      });
    }
  }

  async startSetup(
    props: SessionRequest & { password: string },
  ): Promise<{ totpUri: string; backupCodes: string[] }> {
    this.refuseWhenOff();
    const result = await this.deps.services.auth.startTwoFactorSetup(props);
    if (result.ok) {
      return { totpUri: result.totpUri, backupCodes: result.backupCodes };
    }
    switch (result.reason) {
      case "invalidPassword":
        throw WRONG_PASSWORD();
      case "alreadyEnabled":
        throw new AppError({
          code: "CONFLICT",
          message: "Two-factor authentication is on already",
        });
      case "rateLimited":
        throw tooManyAttempts({
          action: "setup",
          retryAfterSeconds: result.retryAfterSeconds,
        });
    }
  }

  async confirmSetup(
    props: SessionRequest & { code: string },
  ): Promise<SessionChange> {
    this.refuseWhenOff();
    const result = await this.deps.services.auth.confirmTwoFactorSetup(props);
    if (result.ok) {
      return { responseHeaders: result.responseHeaders };
    }
    switch (result.reason) {
      case "invalidCode":
        throw fieldRefusal("code", "The code is not correct");
      case "notStarted":
        throw new AppError({
          code: "CONFLICT",
          message: "Start the setup again",
        });
      case "rateLimited":
        throw tooManyAttempts({
          action: "code",
          retryAfterSeconds: result.retryAfterSeconds,
        });
    }
  }

  async replaceBackupCodes(
    props: SessionRequest & { password: string },
  ): Promise<{ backupCodes: string[] }> {
    const result = await this.deps.services.auth.replaceBackupCodes(props);
    if (result.ok) {
      return { backupCodes: result.backupCodes };
    }
    switch (result.reason) {
      case "invalidPassword":
        throw WRONG_PASSWORD();
      case "notEnabled":
        throw new AppError({
          code: "CONFLICT",
          message: "Two-factor authentication is not on",
        });
      case "rateLimited":
        throw tooManyAttempts({
          action: "password",
          retryAfterSeconds: result.retryAfterSeconds,
        });
    }
  }

  /**
   * Trusted operator workflow for a user who lost the authenticator app and
   * the backup codes. It is never an HTTP endpoint. In single-owner mode
   * with no `email`, it resets the owner's account.
   */
  async reset({
    email,
  }: {
    email?: string | undefined;
  }): Promise<{ user: AuthUser; mode: TwoFactorMode }> {
    const { accountPolicy } = this.deps;
    const accountEmail =
      email?.trim().toLowerCase() ||
      (accountPolicy.mode === "singleOwner" ? accountPolicy.ownerEmail : "");
    if (!accountEmail) {
      throw new Error("Give the email address of the account");
    }
    const result = await this.deps.services.auth.resetTwoFactor({
      email: accountEmail,
    });
    if (!result.ok) {
      throw new Error(`No account has the email address ${accountEmail}`);
    }
    return { user: result.user, mode: this.deps.twoFactor };
  }
}
