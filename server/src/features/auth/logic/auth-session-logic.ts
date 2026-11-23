import { Logic } from "@app/common/features/core/logic/logic";
import type { BackendLogicProps } from "../../core/logic/types.js";
import {
  AppError,
  tooManyAttempts,
  type AppErrorCode,
} from "../../core/errors/app-error.js";
import type {
  AuthUser,
  PasswordSignInResult,
  SecondFactorMethod,
  SecondFactorResult,
  SessionChange,
  SessionRequest,
} from "../services/types.js";
import { TWO_FACTOR_LOCK_SECONDS } from "../types.js";

type AuthSessionProps = BackendLogicProps<never, "auth">;

type SignInFailure = Extract<PasswordSignInResult, { ok: false }>["reason"];

const signInErrors: Record<
  Exclude<SignInFailure, "rateLimited">,
  { code: AppErrorCode; message: string }
> = {
  invalidCredentials: {
    code: "UNAUTHENTICATED",
    message: "Invalid email or password",
  },
  untrustedOrigin: {
    code: "FORBIDDEN",
    message: "Request origin is not allowed",
  },
};

type SecondFactorFailure = Extract<SecondFactorResult, { ok: false }>["reason"];

const secondFactorErrors: Record<
  Exclude<SecondFactorFailure, "rateLimited">,
  AppError
> = {
  // The same shape as a validation failure, so the page shows the message at
  // the code field.
  invalidCode: new AppError({
    code: "INVALID_REQUEST",
    message: "The request is invalid",
    issues: [{ path: "code", message: "The code is not correct" }],
  }),
  challengeEnded: new AppError({
    code: "UNAUTHENTICATED",
    message: "The sign-in expired. Sign in again.",
  }),
  locked: new AppError({
    code: "RATE_LIMITED",
    message:
      "Too many wrong codes. The account accepts no code for up to 15 minutes.",
    retryAfterSeconds: TWO_FACTOR_LOCK_SECONDS,
  }),
  untrustedOrigin: new AppError(signInErrors.untrustedOrigin),
};

export type SignInOutcome =
  | ({ user: AuthUser } & SessionChange)
  | ({ secondFactorRequired: true } & SessionChange);

/** Starts and ends sessions. Admission is still checked on each request. */
export class AuthSessionLogic extends Logic<
  AuthSessionProps,
  Record<string, never>
> {
  constructor(deps: AuthSessionProps) {
    super({ deps, initialState: {} });
  }

  async signIn(
    props: SessionRequest & { email: string; password: string },
  ): Promise<SignInOutcome> {
    const result = await this.deps.services.auth.signInWithPassword(props);
    if (!result.ok) {
      if (result.reason === "rateLimited") {
        const { retryAfterSeconds } = result;
        throw tooManyAttempts({ action: "sign-in", retryAfterSeconds });
      }
      throw new AppError(signInErrors[result.reason]);
    }
    if ("secondFactorRequired" in result) {
      return {
        secondFactorRequired: true,
        responseHeaders: result.responseHeaders,
      };
    }
    return { user: result.user, responseHeaders: result.responseHeaders };
  }

  async verifySecondFactor(
    props: SessionRequest & {
      method: SecondFactorMethod;
      code: string;
      trustDevice: boolean;
    },
  ): Promise<{ user: AuthUser } & SessionChange> {
    const result = await this.deps.services.auth.verifySecondFactor(props);
    if (result.ok) {
      return { user: result.user, responseHeaders: result.responseHeaders };
    }
    if (result.reason === "rateLimited") {
      const { retryAfterSeconds } = result;
      throw tooManyAttempts({ action: "code", retryAfterSeconds });
    }
    throw secondFactorErrors[result.reason];
  }

  signOut(props: SessionRequest): Promise<SessionChange> {
    return this.deps.services.auth.signOut(props);
  }
}
