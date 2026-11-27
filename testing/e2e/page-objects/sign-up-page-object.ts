import type { WebApp } from "@e2e-dev/web";
import type { Locator, Screen } from "e2e";

export interface SignUpFields {
  name: string;
  email: string;
  password: string;
}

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

  // Each project puts its own product name in this heading.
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

  fieldMessage(message: string): Locator {
    return this.#screen.getByText(message, { exact: true });
  }

  get messages(): Locator {
    return this.#screen.getByRole("alert");
  }

  async signUp(fields: SignUpFields): Promise<void> {
    await this.nameField.fill(fields.name);
    await this.emailField.fill(fields.email);
    await this.passwordField.fill(fields.password);
    await this.createAccount();
  }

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
