import {
  Logic,
  type TaskFieldErrors,
  type TaskState,
} from "@app/common/features/core/logic/logic";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import type { AuthReader } from "../types.js";

type TwoFactorSetupProps = FrontendLogicProps<never, "clipboard", never> & {
  auth: AuthReader;
};

/** The secrets that the user copies to keep them, such as in a password manager. */
export type CopyTarget = "setupKey" | "backupCodes";

interface TwoFactorSetupState {
  password: string;
  code: string;
  /** The `otpauth://` address that an authenticator app opens. `null` before the password. */
  totpUri: string | null;
  /** The secret of `totpUri`, for a user who types it into the app. */
  setupKey: string | null;
  /** Codes that the user saves. Each one signs in once without the app. */
  backupCodes: string[];
  startState: TaskState;
  startError: string | null;
  startFieldErrors: TaskFieldErrors | null;
  confirmState: TaskState;
  confirmError: string | null;
  confirmFieldErrors: TaskFieldErrors | null;
  /** What the last copy put on the clipboard, until the secrets change. */
  copied: CopyTarget | null;
  copyState: TaskState;
  copyError: string | null;
  replaceBackupCodesState: TaskState;
  replaceBackupCodesError: string | null;
  replaceBackupCodesFieldErrors: TaskFieldErrors | null;
}

const NO_SETUP = {
  copied: null,
  code: "",
  totpUri: null,
  setupKey: null,
  backupCodes: [],
} satisfies Partial<TwoFactorSetupState>;

/**
 * The setup of an authenticator app for the signed-in account, and new
 * backup codes. The password proves that the user at the screen owns the
 * account. The account asks for a code at sign-in only after the first code
 * from the app is correct.
 */
export class TwoFactorSetupLogic extends Logic<
  TwoFactorSetupProps,
  TwoFactorSetupState
> {
  constructor(deps: TwoFactorSetupProps) {
    super({
      deps,
      initialState: {
        ...NO_SETUP,
        password: "",
        startState: "pristine",
        startError: null,
        startFieldErrors: null,
        confirmState: "pristine",
        confirmError: null,
        confirmFieldErrors: null,
        copyState: "pristine",
        copyError: null,
        replaceBackupCodesState: "pristine",
        replaceBackupCodesError: null,
        replaceBackupCodesFieldErrors: null,
      },
    });
  }

  setPassword(password: string): void {
    this.setState({ password });
  }

  setCode(code: string): void {
    this.setState({ code });
  }

  /** Make a new secret and backup codes. The account does not ask for a code yet. */
  async start(): Promise<void> {
    if (this.isBusy()) {
      return;
    }
    await this.executeTask("start", async () => {
      try {
        const { totpUri, backupCodes } =
          await this.deps.auth.startTwoFactorSetup(this.state.password);
        this.setState({
          totpUri,
          setupKey: new URL(totpUri).searchParams.get("secret"),
          backupCodes,
          code: "",
          confirmState: "pristine",
          confirmError: null,
          confirmFieldErrors: null,
        });
      } finally {
        this.setState({ password: "" });
      }
    });
  }

  /** Turn two-factor authentication on with the first code from the app. */
  async confirm(): Promise<void> {
    if (this.isBusy() || this.state.totpUri === null) {
      return;
    }
    await this.executeTask("confirm", async () => {
      await this.deps.auth.confirmTwoFactorSetup(this.state.code.trim());
      // The secret must not stay on the screen. The backup codes go with it,
      // because the user saw them before the code.
      this.setState(NO_SETUP);
    });
  }

  /** Start again with the password, such as after the user lost the screen of the app. */
  cancel(): void {
    if (this.isBusy()) {
      return;
    }
    this.setState({
      ...NO_SETUP,
      startState: "pristine",
      startError: null,
      startFieldErrors: null,
      confirmState: "pristine",
      confirmError: null,
      confirmFieldErrors: null,
    });
  }

  /** Replace the backup codes of an account that has two-factor authentication. */
  async replaceBackupCodes(): Promise<void> {
    if (this.isBusy()) {
      return;
    }
    await this.executeTask("replaceBackupCodes", async () => {
      try {
        const backupCodes = await this.deps.auth.replaceBackupCodes(
          this.state.password,
        );
        this.setState({ backupCodes, copied: null });
      } finally {
        this.setState({ password: "" });
      }
    });
  }

  closeBackupCodes(): void {
    this.setState({ backupCodes: [], copied: null });
  }

  async copy(target: CopyTarget): Promise<void> {
    const text =
      target === "setupKey"
        ? this.state.setupKey
        : this.state.backupCodes.join("\n");
    if (!text) {
      return;
    }
    await this.executeTask("copy", async () => {
      this.setState({ copied: null });
      await this.deps.services.clipboard.writeText(text);
      this.setState({ copied: target });
    });
  }

  private isBusy(): boolean {
    return (
      this.state.startState === "running" ||
      this.state.confirmState === "running" ||
      this.state.replaceBackupCodesState === "running"
    );
  }
}
