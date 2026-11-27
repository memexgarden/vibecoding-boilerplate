import type { WebApp } from "@e2e-dev/web";
import type { Locator, Screen } from "e2e";

export interface SignUpFields {
  name: string;
  email: string;
  password: string;
}

/** The page where a visitor makes an account, or reads that sign-up is closed. */
export class SignUpPageObject {
  readonly #app: WebApp;
  readonly #screen: Screen;

  constructor(app: WebApp, screen: Screen) {
    this.#app = app;
    this.#screen = screen;
  }

  async goto(): Promise<void> {
    await this.#app.open("/sign-up");
  }

  /** The heading of the form. Each project puts its own product name in it. */
  get heading(): Locator {
    return this.#screen.getByRole("heading", {
      name: /^Create your .+ account$/,
    });
  }

  get closedHeading(): Locator {
    return this.#screen.getByRole("heading", { name: "Sign-up is closed" });
  }

  get nameField(): Locator {
    return this.#screen.getByLabel("Name");
  }

  get emailField(): Locator {
    return this.#screen.getByLabel("Email");
  }

  get passwordField(): Locator {
    return this.#screen.getByLabel("Password");
  }

  /** The message below a field that the form refused. */
  fieldMessage(message: string): Locator {
    return this.#screen.getByText(message, { exact: true });
  }

  /** The messages about the last attempt below the form. */
  get messages(): Locator {
    return this.#screen.getByRole("alert");
  }

  async signUp(fields: SignUpFields): Promise<void> {
    await this.nameField.fill(fields.name);
    await this.emailField.fill(fields.email);
    await this.passwordField.fill(fields.password);
    await this.createAccount();
  }

  /** Sends the form with the values that are in its fields now. */
  async createAccount(): Promise<void> {
    await this.#screen.getByRole("button", { name: "Create account" }).click();
  }

  async openSignIn(): Promise<void> {
    await this.#screen.getByRole("link", { name: "Sign in" }).click();
    // The sign-in page also has an "Email" and a "Password" field, so the next
    // step could fill the fields of this page until it goes.
    await this.heading.or(this.closedHeading).waitFor({ state: "hidden" });
  }
}
