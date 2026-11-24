import { CheckIcon, CircleX, CopyIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { useLogic } from "../../core/logic/use-logic.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../core/ui/coss/alert.js";
import { Button } from "../../core/ui/coss/button.js";
import { Card, CardPanel, CardTitle } from "../../core/ui/coss/card.js";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "../../core/ui/coss/field.js";
import { Form } from "../../core/ui/coss/form.js";
import { Input } from "../../core/ui/coss/input.js";
import {
  useGlobalPlugin,
  useGlobalReader,
} from "../../core/ui/global-logic-provider.js";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { QrCode } from "../../core/ui/registry/qr-code/qr-code.js";
import { AppCodeInput } from "./second-factor-form.js";
import {
  TwoFactorSetupLogic,
  type CopyTarget,
} from "./two-factor-setup-logic.js";

type SetupLogic = TwoFactorSetupLogic;
type SetupState = SetupLogic["state"];

/**
 * The setup of an authenticator app, and new backup codes. With `required`,
 * the session gate shows it in place of each page, until the account turns
 * two-factor authentication on.
 */
export function TwoFactorPage({ required = false }: { required?: boolean }) {
  const auth = useGlobalPlugin("auth");
  if (!required && auth.state.twoFactorMode === "off") {
    return <Navigate to="/" replace />;
  }
  return <TwoFactorContent required={required} />;
}

function TwoFactorContent({ required }: { required: boolean }) {
  const auth = useGlobalPlugin("auth");
  const app = useFrontendApp();
  const authReader = useGlobalReader("auth");
  const deps = {
    storage: {},
    services: { clipboard: app.services.clipboard },
    api: {},
    auth: authReader,
  };
  const { logic, state } = useLogic({ LogicClass: TwoFactorSetupLogic, deps });
  const enabled = auth.state.twoFactorEnabled;
  return (
    <div className="flex w-full flex-col gap-4">
      <header className="min-w-0">
        <h1>
          {enabled
            ? "Two‑factor authentication"
            : "Set up two‑factor authentication"}
        </h1>
        <p className="mt-1 text-muted-foreground">
          {enabled
            ? "Each sign-in asks for a code from your authenticator app, unless you trust the browser."
            : required
              ? "This app asks each account for a code from an authenticator app at sign-in. Set up the app to continue."
              : "A sign-in then asks for a code from an authenticator app, in addition to your password."}
        </p>
      </header>
      {/* The signed-in layout shows this error on each other page, but the
          required setup renders without that layout. */}
      {required && auth.state.signOutError && (
        <Alert variant="error" role="alert">
          <CircleX aria-hidden="true" />
          <AlertDescription>{auth.state.signOutError}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardPanel>
          {state.backupCodes.length > 0 && enabled ? (
            <NewBackupCodes logic={logic} state={state} />
          ) : enabled ? (
            <PasswordForm
              logic={logic}
              state={state}
              action="replaceBackupCodes"
              label="Make new backup codes"
              failure="No new backup codes"
              description="The new codes replace your old backup codes."
            />
          ) : state.totpUri === null ? (
            <PasswordForm
              logic={logic}
              state={state}
              action="start"
              label="Continue"
              failure="The setup did not start"
              secondAction={
                required ? (
                  <Button
                    type="button"
                    variant="ghost"
                    loading={auth.state.signOutState === "running"}
                    onClick={() => void auth.logic.signOut()}
                  >
                    {"Sign out"}
                  </Button>
                ) : undefined
              }
              description="Enter your password to start the setup."
            />
          ) : (
            <ConfirmSetup logic={logic} state={state} />
          )}
        </CardPanel>
      </Card>
    </div>
  );
}

function PasswordForm({
  logic,
  state,
  action,
  label,
  failure,
  description,
  secondAction,
}: {
  logic: SetupLogic;
  state: SetupState;
  action: "start" | "replaceBackupCodes";
  label: string;
  /** The title of the alert when the request fails. */
  failure: string;
  /** Another action of the page, in the row of the submit button. */
  secondAction?: ReactNode;
  description: string;
}) {
  const running = state[`${action}State`] === "running";
  const fieldErrors = state[`${action}FieldErrors`];
  const error = state[`${action}Error`];
  return (
    <Form
      className="flex w-full flex-col gap-4"
      noValidate
      errors={fieldErrors ?? {}}
      onSubmit={(event) => {
        event.preventDefault();
        void logic[action]();
      }}
    >
      <Field name="password">
        <FieldLabel>{"Password"}</FieldLabel>
        <Input
          autoComplete="current-password"
          required={true}
          disabled={running}
          type="password"
          value={state.password}
          onChange={(event) => logic.setPassword(event.target.value)}
        />
        <FieldDescription>{description}</FieldDescription>
        <FieldError />
      </Field>
      {error && !fieldErrors && (
        <Alert variant="error" role="alert">
          <CircleX aria-hidden="true" />
          <AlertTitle>{failure}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {secondAction ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" loading={running}>
            {label}
          </Button>
          {secondAction}
        </div>
      ) : (
        <Button type="submit" loading={running}>
          {label}
        </Button>
      )}
    </Form>
  );
}

function BackupCodeList({ codes }: { codes: string[] }) {
  return (
    <ul
      aria-label="Backup codes"
      className="grid grid-cols-2 gap-2 font-mono text-sm"
    >
      {codes.map((code) => (
        <li key={code}>{code}</li>
      ))}
    </ul>
  );
}

function SetupStep({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description: string;
  children: ReactNode;
  /** The buttons of the step. They sit apart from the text, as in a form. */
  action?: ReactNode;
}) {
  const content = (
    <div className="flex flex-col gap-2">
      <CardTitle>
        <h2>{title}</h2>
      </CardTitle>
      <p className="text-sm text-muted-foreground">{description}</p>
      {children}
    </div>
  );
  return (
    <section className="flex flex-col gap-4" aria-label={title}>
      {content}
      {action && (
        <div className="flex flex-wrap items-center gap-2">{action}</div>
      )}
    </section>
  );
}

function ConfirmSetup({
  logic,
  state,
}: {
  logic: SetupLogic;
  state: SetupState;
}) {
  const confirming = state.confirmState === "running";
  return (
    <Form
      className="flex w-full flex-col gap-4"
      noValidate
      errors={state.confirmFieldErrors ?? {}}
      onSubmit={(event) => {
        event.preventDefault();
        void logic.confirm();
      }}
    >
      <SetupStep
        title="1. Add the account to your app"
        description="Scan the QR code with your authenticator app. Or add an account in the app and enter the setup key. On a phone, the button opens the app."
        action={
          <>
            <CopyButton logic={logic} state={state} target="setupKey" />
            <Button
              render={
                <a href={state.totpUri ?? undefined}>{"Open in the app"}</a>
              }

              variant="outline"
            />
          </>
        }
      >
        {state.totpUri && (
          <QrCode
            value={state.totpUri}
            label="QR code for your authenticator app"
          />
        )}
        <dl className="flex flex-col gap-1">
          <dt className="text-sm font-medium">{"Setup key"}</dt>
          <dd className="font-mono text-sm break-words">
            {state.setupKey?.match(/.{1,4}/g)?.join(" ")}
          </dd>
        </dl>
      </SetupStep>
      <SetupStep
        title="2. Save your backup codes"
        description="Keep them in a safe place. Without your phone, each code signs you in one time."
        action={<CopyButton logic={logic} state={state} target="backupCodes" />}
      >
        <BackupCodeList codes={state.backupCodes} />
      </SetupStep>
      <SetupStep
        title="3. Enter the code from the app"
        description="The app shows a new code each 30 seconds."
      >
        <Field name="code">
          <FieldLabel className="sr-only">{"Code from the app"}</FieldLabel>
          <AppCodeInput
            value={state.code}
            disabled={confirming}
            onChange={(value) => logic.setCode(value)}
          />
          <FieldError />
        </Field>
      </SetupStep>
      <CopyError state={state} />
      {state.confirmError && !state.confirmFieldErrors && (
        <Alert variant="error" role="alert">
          <CircleX aria-hidden="true" />
          <AlertTitle>{"The setup failed"}</AlertTitle>
          <AlertDescription>{state.confirmError}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" loading={confirming}>
          {"Turn on"}
        </Button>
        <Button
          type="button"
          disabled={confirming}

          variant="ghost"
          onClick={() => logic.cancel()}
        >
          {"Start again"}
        </Button>
      </div>
    </Form>
  );
}

function NewBackupCodes({
  logic,
  state,
}: {
  logic: SetupLogic;
  state: SetupState;
}) {
  return (
    <SetupStep
      title="Your new backup codes"
      description="Keep them in a safe place. The old codes do not work now."
      action={
        <>
          <CopyButton logic={logic} state={state} target="backupCodes" />
          <Button variant="outline" onClick={() => logic.closeBackupCodes()}>
            {"I saved the codes"}
          </Button>
        </>
      }
    >
      <BackupCodeList codes={state.backupCodes} />
      <CopyError state={state} />
    </SetupStep>
  );
}

const COPY_LABELS: Record<CopyTarget, string> = {
  setupKey: "Copy the setup key",
  backupCodes: "Copy the backup codes",
};

/** The copy button of coss particle p-button-36. */
function CopyButton({
  logic,
  state,
  target,
}: {
  logic: SetupLogic;
  state: SetupState;
  target: CopyTarget;
}) {
  const copied = state.copied === target;
  return (
    <Button
      type="button"

      variant="outline"
      aria-label={
        copied ? `${COPY_LABELS[target]}, copied` : COPY_LABELS[target]
      }
      onClick={() => void logic.copy(target)}
    >
      {copied ? (
        <>
          <CheckIcon aria-hidden="true" />
          {"Copied"}
        </>
      ) : (
        <>
          <CopyIcon aria-hidden="true" />
          {"Copy"}
        </>
      )}
    </Button>
  );
}

function CopyError({ state }: { state: SetupState }) {
  if (!state.copyError) {
    return null;
  }
  return (
    <Alert variant="error" role="alert">
      <CircleX aria-hidden="true" />
      <AlertTitle>{"The copy failed"}</AlertTitle>
      <AlertDescription>
        {"Select the text and copy it with the keyboard."}
      </AlertDescription>
    </Alert>
  );
}
