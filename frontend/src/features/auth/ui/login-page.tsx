import { Alert, AlertDescription } from "../../core/ui/coss/alert.js";
import { CircleXIcon } from "lucide-react";
import { APP_NAME } from "@app/common/features/core/utils/app-name";
import { Link, Navigate, useLocation } from "react-router";
import {
  Card,
  CardPanel,
  CardHeader,
  CardTitle,
  CardAction,
} from "../../core/ui/coss/card.js";
import { Button } from "../../core/ui/coss/button.js";
import { Field, FieldError, FieldLabel } from "../../core/ui/coss/field.js";
import { Input } from "../../core/ui/coss/input.js";
import { Spinner } from "../../core/ui/coss/spinner.js";
import { Form } from "../../core/ui/coss/form.js";
import { useAuth } from "./auth-context.js";

export function LoginPage() {
  const { logic, state } = useAuth();
  const location = useLocation();
  const returnTo: unknown = location.state?.returnTo;
  const destination =
    typeof returnTo === "string" &&
    returnTo.startsWith("/") &&
    !returnTo.startsWith("//") &&
    !returnTo.includes("\\") &&
    !returnTo.startsWith("/login")
      ? returnTo
      : "/";
  if (state.isSignedIn) {
    return <Navigate to={destination} replace />;
  }
  const checkingSession =
    state.loadSessionState === "pristine" ||
    state.loadSessionState === "running";
  const signingIn = state.signInState === "running";
  const error = state.signInError ?? state.loadSessionError;
  return (
    <div className="mx-auto my-8 w-full max-w-xs">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1>{`Sign in to ${APP_NAME}`}</h1>
          </CardTitle>
          {state.isSignUpOpen && (
            <CardAction>
              <Link
                className="text-sm text-muted-foreground hover:underline"
                to="/sign-up"
              >
                Sign up
              </Link>
            </CardAction>
          )}
        </CardHeader>
        <CardPanel className="flex flex-col gap-3">
          <Form
            aria-label="Sign in"
            onSubmit={(event) => {
              event.preventDefault();
              void logic.signIn();
            }}
          >
            <div className="flex flex-col gap-4">
              <Field invalid={Boolean(state.signInFieldErrors?.email)}>
                <FieldLabel htmlFor="sign-in-email">Email</FieldLabel>
                <Input
                  id="sign-in-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={state.email}
                  onChange={(event) => logic.setEmail(event.target.value)}
                  aria-invalid={Boolean(state.signInFieldErrors?.email)}
                  aria-describedby={
                    state.signInFieldErrors?.email
                      ? "sign-in-email-error"
                      : undefined
                  }
                  disabled={signingIn || checkingSession}
                />
                <FieldError
                  id="sign-in-email-error"
                  role="alert"
                  match={Boolean(state.signInFieldErrors?.email)}
                >
                  {state.signInFieldErrors?.email}
                </FieldError>
              </Field>
              <Field invalid={Boolean(state.signInFieldErrors?.password)}>
                <FieldLabel htmlFor="sign-in-password">Password</FieldLabel>
                <Input
                  id="sign-in-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={state.password}
                  onChange={(event) => logic.setPassword(event.target.value)}
                  aria-invalid={Boolean(state.signInFieldErrors?.password)}
                  aria-describedby={
                    state.signInFieldErrors?.password
                      ? "sign-in-password-error"
                      : undefined
                  }
                  disabled={signingIn || checkingSession}
                />
                <FieldError
                  id="sign-in-password-error"
                  role="alert"
                  match={Boolean(state.signInFieldErrors?.password)}
                >
                  {state.signInFieldErrors?.password}
                </FieldError>
              </Field>
              {error && !state.signInFieldErrors && (
                <Alert variant="error">
                  <CircleXIcon aria-hidden="true" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              {checkingSession && (
                <output className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Spinner aria-hidden="true" />
                  {"Checking your session…"}
                </output>
              )}
              <Field className="flex-row items-center">
                <Button
                  type="submit"
                  aria-busy={signingIn || undefined}
                  disabled={signingIn || checkingSession}
                >
                  {signingIn && <Spinner aria-hidden="true" />}
                  {signingIn ? "Signing in…" : "Sign in"}
                </Button>
              </Field>
            </div>
          </Form>
          {state.isSignUpOpen && (
            <p className="text-base leading-relaxed">
              Do you not have an account?{" "}
              <Link
                className="text-foreground underline underline-offset-4"
                to="/sign-up"
              >
                Create an account
              </Link>
            </p>
          )}
        </CardPanel>
      </Card>
    </div>
  );
}
