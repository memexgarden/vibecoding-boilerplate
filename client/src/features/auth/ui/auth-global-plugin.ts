import { Effect } from "effect";
import {
  type TaskFieldErrors,
  type TaskState,
} from "@app/common/features/core/logic/logic";
import { LogicPlugin } from "@app/common/features/core/logic/logic-plugin";
import {
  ApiRequestError,
  requireApiSuccess,
} from "../../api/client/api-client.js";
import type { App } from "../../core/types.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import { forwardAbort } from "../../core/logic/forward-abort.js";
import { LatestRequest } from "../../core/logic/latest-request.js";
import { createReader } from "../../core/logic/global-reader.js";
import type { AuthEvent } from "../types.js";

type AuthProps = FrontendLogicProps<
  never,
  "windowFocus",
  "me" | "session" | "sign-up" | "two-factor"
> &
  Pick<App, "apiAccessEvents">;

/** A code from an authenticator app, or one of the account's backup codes. */
export type SecondFactorMethod = "totp" | "backupCode";

interface AuthState {
  isSignedIn: boolean;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  /** What the server setting `APP_TWO_FACTOR` allows. */
  twoFactorMode: "off" | "optional" | "required";
  twoFactorEnabled: boolean;
  /** The account opens only the two-factor setup until it turns it on. */
  twoFactorSetupRequired: boolean;
  /** After a correct password, an account with two-factor authentication gives a code. */
  signInStep: "password" | "secondFactor";
  secondFactorMethod: SecondFactorMethod;
  secondFactorCode: string;
  /** A later sign-in on this browser asks for no code for 30 days. */
  trustDevice: boolean;
  /** The fields that the sign-in form and the sign-up form share. */
  email: string;
  password: string;
  signUpName: string;
  isSignUpOpen: boolean;
  loadSessionState: TaskState;
  loadSessionError: string | null;
  loadSignUpStatusState: TaskState;
  loadSignUpStatusError: string | null;
  signInState: TaskState;
  signInError: string | null;
  signInFieldErrors: TaskFieldErrors | null;
  verifySecondFactorState: TaskState;
  verifySecondFactorError: string | null;
  verifySecondFactorFieldErrors: TaskFieldErrors | null;
  signUpState: TaskState;
  signUpError: string | null;
  signUpFieldErrors: TaskFieldErrors | null;
  signOutState: TaskState;
  signOutError: string | null;
}

const SIGNED_OUT = {
  isSignedIn: false,
  userId: null,
  userEmail: null,
  userName: null,
  twoFactorMode: "off",
  twoFactorEnabled: false,
  twoFactorSetupRequired: false,
  // A session that ends, or a second step that expires, starts again at the
  // password.
  signInStep: "password",
  secondFactorCode: "",
} satisfies Partial<AuthState>;

/** A plugin of GlobalLogic. The protected backend profile decides access. */
export class AuthGlobalPlugin extends LogicPlugin<
  AuthProps,
  AuthState,
  AuthEvent
> {
  readonly reader = createReader(this, {
    startTwoFactorSetup: (password: string) =>
      this.startTwoFactorSetup(password),
    confirmTwoFactorSetup: (code: string) => this.confirmTwoFactorSetup(code),
    replaceBackupCodes: (password: string) => this.replaceBackupCodes(password),
  });
  private readonly sessionChecks = new LatestRequest(() => this.signal);
  private confirmingTwoFactorSetup = false;

  constructor(deps: AuthProps) {
    super({
      deps,
      initialState: {
        ...SIGNED_OUT,
        email: "",
        password: "",
        signUpName: "",
        isSignUpOpen: false,
        loadSessionState: "pristine",
        loadSessionError: null,
        loadSignUpStatusState: "pristine",
        loadSignUpStatusError: null,
        signInState: "pristine",
        signInError: null,
        signInFieldErrors: null,
        secondFactorMethod: "totp",
        trustDevice: false,
        verifySecondFactorState: "pristine",
        verifySecondFactorError: null,
        verifySecondFactorFieldErrors: null,
        signUpState: "pristine",
        signUpError: null,
        signUpFieldErrors: null,
        signOutState: "pristine",
        signOutError: null,
      },
    });
  }

  protected override async onInitialize(): Promise<void> {
    this.listen(this.deps.apiAccessEvents, () => {
      this.sessionChecks.cancel();
      this.setState({ ...SIGNED_OUT, password: "" });
    });
    this.registerCleanup(
      this.deps.services.windowFocus.listen(() => {
        // Only an open session can end while the user is away.
        if (this.state.isSignedIn) {
          void this.refresh();
        }
      }),
    );
    await Promise.all([this.refresh(), this.loadSignUpStatus()]);
  }

  setEmail(email: string): void {
    this.setState({ email });
  }

  setPassword(password: string): void {
    this.setState({ password });
  }

  setSignUpName(signUpName: string): void {
    this.setState({ signUpName });
  }

  setSecondFactorCode(secondFactorCode: string): void {
    this.setState({ secondFactorCode });
  }

  setSecondFactorMethod(secondFactorMethod: SecondFactorMethod): void {
    this.setState({
      secondFactorMethod,
      secondFactorCode: "",
      verifySecondFactorState: "pristine",
      verifySecondFactorError: null,
      verifySecondFactorFieldErrors: null,
    });
  }

  setTrustDevice(trustDevice: boolean): void {
    this.setState({ trustDevice });
  }

  /** Go back to the password, such as to sign in with another account. */
  cancelSecondFactor(): void {
    if (this.state.verifySecondFactorState === "running") {
      return;
    }
    this.setState({
      signInStep: "password",
      secondFactorCode: "",
      verifySecondFactorState: "pristine",
      verifySecondFactorError: null,
      verifySecondFactorFieldErrors: null,
    });
  }

  async refresh(): Promise<void> {
    if (this.isChangingSession()) {
      return;
    }
    await this.executeTask("loadSession", () => this.checkSessionEffect());
  }

  async signIn(): Promise<void> {
    if (this.isChangingSession()) {
      return;
    }
    await this.executeTask("signIn", async () => {
      this.sessionChecks.cancel();
      // An error of an earlier second step must not stay beside a new password.
      this.setState({
        verifySecondFactorState: "pristine",
        verifySecondFactorError: null,
        verifySecondFactorFieldErrors: null,
      });
      try {
        const response = await this.deps.api.session.$post(
          {
            json: {
              email: this.state.email.trim(),
              password: this.state.password,
            },
          },
          { init: { signal: this.signal } },
        );
        await requireApiSuccess(response);
        const body = await response.json();
        if ("secondFactorRequired" in body) {
          this.setState({
            signInStep: "secondFactor",
            secondFactorMethod: "totp",
            secondFactorCode: "",
          });
          return;
        }
        await this.checkSession();
        if (!this.state.isSignedIn) {
          throw new Error("Sign-in did not start a session");
        }
      } finally {
        this.setState({ password: "" });
      }
    });
  }

  async verifySecondFactor(): Promise<void> {
    if (this.isChangingSession() || this.state.signInStep !== "secondFactor") {
      return;
    }
    await this.executeTask("verifySecondFactor", async () => {
      this.sessionChecks.cancel();
      const response = await this.deps.api.session["second-factor"].$post(
        {
          json: {
            method: this.state.secondFactorMethod,
            code: this.state.secondFactorCode.trim(),
            trustDevice: this.state.trustDevice,
          },
        },
        { init: { signal: this.signal } },
      );
      await requireApiSuccess(response);
      await this.checkSession();
      if (!this.state.isSignedIn) {
        throw new Error("Sign-in did not start a session");
      }
      this.setState({ signInStep: "password", secondFactorCode: "" });
    });
  }

  /**
   * Make a new authenticator secret and backup codes. The account asks for
   * no code until `confirmTwoFactorSetup`. It throws on a refusal, for the
   * task of the caller.
   */
  private async startTwoFactorSetup(
    password: string,
  ): Promise<{ totpUri: string; backupCodes: string[] }> {
    const response = await this.deps.api["two-factor"].setup.$post(
      { json: { password } },
      { init: { signal: this.signal } },
    );
    await requireApiSuccess(response);
    if (response.status !== 200) {
      throw new Error("Unexpected setup response");
    }
    return response.json();
  }

  private async confirmTwoFactorSetup(code: string): Promise<void> {
    if (this.isChangingSession()) {
      throw new Error("The session is changing. Try again.");
    }
    this.confirmingTwoFactorSetup = true;
    try {
      const response = await this.deps.api["two-factor"].setup.confirm.$post(
        { json: { code } },
        { init: { signal: this.signal } },
      );
      await requireApiSuccess(response);
    } finally {
      this.confirmingTwoFactorSetup = false;
    }
    // The backend now admits the account to each page that it may open.
    this.setState({ twoFactorEnabled: true, twoFactorSetupRequired: false });
    await this.executeTask("loadSession", () => this.checkSessionEffect());
  }

  /** Replace the backup codes. The old codes stop working. */
  private async replaceBackupCodes(password: string): Promise<string[]> {
    const response = await this.deps.api["two-factor"]["backup-codes"].$post(
      { json: { password } },
      { init: { signal: this.signal } },
    );
    await requireApiSuccess(response);
    if (response.status !== 200) {
      throw new Error("Unexpected backup codes response");
    }
    const { backupCodes } = await response.json();
    return backupCodes;
  }

  async loadSignUpStatus(): Promise<void> {
    await this.executeTask("loadSignUpStatus", () =>
      Effect.gen({ self: this }, function* () {
        const isOpen = yield* Effect.tryPromise({
          try: async (signal) => {
            const response = await this.deps.api["sign-up"].$get(undefined, {
              init: { signal },
            });
            await requireApiSuccess(response);
            if (response.status !== 200) {
              throw new Error("Unexpected sign-up status response");
            }
            return (await response.json()).isOpen;
          },
          catch: (error) => error,
        });
        this.setState({ isSignUpOpen: isOpen });
      }),
    );
  }

  /** Make an account from the form's fields. The backend also starts its session. */
  async signUp(): Promise<void> {
    if (this.isChangingSession()) {
      return;
    }
    await this.executeTask("signUp", async () => {
      this.sessionChecks.cancel();
      const response = await this.deps.api["sign-up"].$post(
        {
          json: {
            name: this.state.signUpName.trim(),
            email: this.state.email.trim(),
            password: this.state.password,
          },
        },
        { init: { signal: this.signal } },
      );
      await requireApiSuccess(response);
      await this.checkSession();
      if (!this.state.isSignedIn) {
        throw new Error("Sign-up did not start a session");
      }
      // After a refusal the fields stay, so the user corrects only one of them.
      this.setState({ signUpName: "", password: "" });
    });
  }

  async signOut(): Promise<void> {
    if (this.isChangingSession()) {
      return;
    }
    await this.executeTask("signOut", async () => {
      this.sessionChecks.cancel();
      const response = await this.deps.api.session.$delete(undefined, {
        init: { signal: this.signal },
      });
      await requireApiSuccess(response);
      const { userId } = this.state;
      if (userId !== null) {
        // Before the state change, which unmounts the pages whose Logic
        // listens.
        // oxlint-disable-next-line architecture/logic-signal -- The server ended the session, so the listeners must drop the user's data.
        this.events.emitDetached({ type: "signedOut", userId });
      }
      this.setState({ ...SIGNED_OUT, password: "" });
    });
  }

  /**
   * Sign-in, sign-up, sign-out, and the confirmation of a two-factor setup
   * each replace the session, so none overlaps another. A sign-out that ends
   * before a confirmation answers would get the new session cookie of the
   * confirmation and sign the user in again.
   */
  private isChangingSession(): boolean {
    return (
      this.confirmingTwoFactorSetup ||
      this.state.signInState === "running" ||
      this.state.verifySecondFactorState === "running" ||
      this.state.signUpState === "running" ||
      this.state.signOutState === "running"
    );
  }

  private checkSession(): Promise<void> {
    return Effect.runPromise(this.checkSessionEffect(), {
      signal: this.signal,
    });
  }

  /**
   * Ask the backend who is signed in and store the answer. A cancelled check
   * stores nothing, because the action that cancelled it owns the result.
   */
  private checkSessionEffect(): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      const runSignal = this.signal;
      const requestSignal = this.sessionChecks.start();
      const capture = this.state.isSignedIn;
      return Effect.gen({ self: this }, function* () {
        const profile = yield* Effect.catch(
          Effect.tryPromise({
            try: async (effectSignal) => {
              const request = new AbortController();
              const unlinkRequest = forwardAbort(requestSignal, request);
              const unlinkEffect = forwardAbort(effectSignal, request);
              try {
                const response = await this.deps.api.me.$get(undefined, {
                  init: { signal: request.signal, capture },
                });
                await requireApiSuccess(response);
                if (response.status !== 200) {
                  throw new Error("Unexpected session response");
                }
                return await response.json();
              } finally {
                unlinkRequest();
                unlinkEffect();
              }
            },
            catch: (error) => error,
          }),
          (error): Effect.Effect<null, unknown> => {
            if (runSignal.aborted) {
              return Effect.interrupt;
            }
            if (requestSignal.aborted) {
              return Effect.succeed(null);
            }
            // Having no session is an answer, not a failure.
            if (
              error instanceof ApiRequestError &&
              error.code === "UNAUTHENTICATED"
            ) {
              return Effect.sync(() => {
                this.setState(SIGNED_OUT);
                return null;
              });
            }
            // A failed check says nothing about the session, so a signed-in user
            // stays signed in, and the open page keeps its state.
            return Effect.fail(error);
          },
        );
        if (runSignal.aborted) {
          return yield* Effect.interrupt;
        }
        if (!profile || requestSignal.aborted) {
          return;
        }
        const { user, twoFactor } = profile;
        this.setState({
          isSignedIn: true,
          // A later session expiry must keep returnTo after an earlier sign-out.
          signOutState: "pristine",
          userId: user.id,
          userEmail: user.email,
          userName: user.name,
          twoFactorMode: twoFactor.mode,
          twoFactorEnabled: twoFactor.enabled,
          twoFactorSetupRequired: twoFactor.setupRequired,
        });
      });
    });
  }
}
