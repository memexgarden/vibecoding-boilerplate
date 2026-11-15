import { Alert, AlertDescription } from "../../core/ui/coss/alert.js";
import { CircleXIcon } from "lucide-react";
import { APP_NAME } from "@app/common/features/core/utils/app-name";
import { Link, Navigate } from "react-router";
import { Button } from "../../core/ui/coss/button.js";
import {
  Card,
  CardPanel,
  CardHeader,
  CardTitle,
  CardAction,
} from "../../core/ui/coss/card.js";
import { Form } from "../../core/ui/coss/form.js";
import { Field, FieldError, FieldLabel } from "../../core/ui/coss/field.js";
import { Input } from "../../core/ui/coss/input.js";
import { Spinner } from "../../core/ui/coss/spinner.js";
import { useAuth } from "./auth-context.js";

export function SignUpPage() {
  const { logic, state } = useAuth();
  if (state.isSignedIn) {
    return <Navigate to="/" replace />;
  }
  if (
    state.loadSignUpStatusState === "pristine" ||
    state.loadSignUpStatusState === "running"
  ) {
    return (
      <output className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" />
        {"Checking if sign-up is open…"}
      </output>
    );
  }
  if (state.loadSignUpStatusState === "error") {
    return (
      <div className="mx-auto my-8 w-full max-w-xs">
        <Card>
          <CardPanel className="flex flex-col gap-3">
            <header className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-2xl leading-(--leading-page-title) font-semibold text-balance">
                  Unable to check if sign-up is open
                </h1>
              </div>
            </header>
            <Alert variant="error">
              <CircleXIcon aria-hidden="true" />
              <AlertDescription className="flex flex-col gap-2">
                {state.loadSignUpStatusError}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => void logic.loadSignUpStatus()}
                  >
                    Try again
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          </CardPanel>
        </Card>
      </div>
    );
  }
  if (!state.isSignUpOpen) {
    return (
      <div className="mx-auto my-8 w-full max-w-xs">
        <Card>
          <CardPanel className="flex flex-col gap-3">
            <header className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-2xl leading-(--leading-page-title) font-semibold text-balance">
                  Sign-up is closed
                </h1>
              </div>
            </header>
            <p className="text-base leading-relaxed">
              You cannot make an account here.
            </p>
            <p className="text-base leading-relaxed">
              <Link
                className="text-foreground underline underline-offset-4"
                to="/login"
              >
                Sign in
              </Link>
            </p>
          </CardPanel>
        </Card>
      </div>
    );
  }

  const signingUp = state.signUpState === "running";
  return (
    <div className="mx-auto my-8 w-full max-w-xs">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1>{`Create your ${APP_NAME} account`}</h1>
          </CardTitle>
          <CardAction>
            <Link
              className="text-sm text-muted-foreground hover:underline"
              to="/login"
            >
              Sign in
            </Link>
          </CardAction>
        </CardHeader>
        <CardPanel className="flex flex-col gap-3">
          <Form
            aria-label="Create your account"
            onSubmit={(event) => {
              event.preventDefault();
              void logic.signUp();
            }}
          >
            <div className="flex flex-col gap-4">
              <Field invalid={Boolean(state.signUpFieldErrors?.name)}>
                <FieldLabel htmlFor="sign-up-name">Name</FieldLabel>
                <Input
                  id="sign-up-name"
                  name="name"
                  autoComplete="name"
                  required
                  value={state.signUpName}
                  onChange={(event) => logic.setSignUpName(event.target.value)}
                  aria-invalid={Boolean(state.signUpFieldErrors?.name)}
                  aria-describedby={
                    state.signUpFieldErrors?.name
                      ? "sign-up-name-error"
                      : undefined
                  }
                  disabled={signingUp}
                />
                <FieldError
                  id="sign-up-name-error"
                  role="alert"
                  match={Boolean(state.signUpFieldErrors?.name)}
                >
                  {state.signUpFieldErrors?.name}
                </FieldError>
              </Field>
              <Field invalid={Boolean(state.signUpFieldErrors?.email)}>
                <FieldLabel htmlFor="sign-up-email">Email</FieldLabel>
                <Input
                  id="sign-up-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={state.email}
                  onChange={(event) => logic.setEmail(event.target.value)}
                  aria-invalid={Boolean(state.signUpFieldErrors?.email)}
                  aria-describedby={
                    state.signUpFieldErrors?.email
                      ? "sign-up-email-error"
                      : undefined
                  }
                  disabled={signingUp}
                />
                <FieldError
                  id="sign-up-email-error"
                  role="alert"
                  match={Boolean(state.signUpFieldErrors?.email)}
                >
                  {state.signUpFieldErrors?.email}
                </FieldError>
              </Field>
              <Field invalid={Boolean(state.signUpFieldErrors?.password)}>
                <FieldLabel htmlFor="sign-up-password">Password</FieldLabel>
                <Input
                  id="sign-up-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={state.password}
                  onChange={(event) => logic.setPassword(event.target.value)}
                  aria-invalid={Boolean(state.signUpFieldErrors?.password)}
                  aria-describedby={
                    state.signUpFieldErrors?.password
                      ? "sign-up-password-error"
                      : undefined
                  }
                  disabled={signingUp}
                />
                <FieldError
                  id="sign-up-password-error"
                  role="alert"
                  match={Boolean(state.signUpFieldErrors?.password)}
                >
                  {state.signUpFieldErrors?.password}
                </FieldError>
              </Field>
              {state.signUpError && !state.signUpFieldErrors && (
                <Alert variant="error">
                  <CircleXIcon aria-hidden="true" />
                  <AlertDescription>{state.signUpError}</AlertDescription>
                </Alert>
              )}
              <Field className="flex-row items-center">
                <Button
                  type="submit"
                  aria-busy={signingUp || undefined}
                  disabled={signingUp}
                >
                  {signingUp && <Spinner aria-hidden="true" />}
                  {signingUp ? "Creating your account…" : "Create account"}
                </Button>
              </Field>
            </div>
          </Form>
        </CardPanel>
      </Card>
    </div>
  );
}
