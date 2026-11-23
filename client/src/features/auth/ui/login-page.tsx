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
import { useGlobalPlugin } from "../../core/ui/global-logic-provider.js";
import { SecondFactorForm } from "./second-factor-form.js";

export function LoginPage() {
  const { logic, state } = useGlobalPlugin("auth");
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
  const secondStep = state.signInStep === "secondFactor";
  // A second step that expired ends at the password, with its reason.
  const error =
    state.signInError ??
    (secondStep ? null : state.verifySecondFactorError) ??
    state.loadSessionError;
  return (
    <Card className="w-full max-w-xs">
      <CardHeader>
        <CardTitle>
          <h1>
            {secondStep
              ? "Two‑factor authentication"
              : `Sign in to ${APP_NAME}`}
          </h1>
        </CardTitle>
        {secondStep && (
          <CardAction>
            <Button
              type="button"
              variant="link"
              size="xs"
              className="text-muted-foreground"
              disabled={state.verifySecondFactorState === "running"}
              onClick={() => logic.cancelSecondFactor()}
            >
              {"Back"}
            </Button>
          </CardAction>
        )}
        {!secondStep && state.isSignUpOpen && (
          <CardAction>
            <Link
              className="text-muted-foreground text-sm leading-4.5 hover:underline"
              to="/sign-up"
            >
              Sign up
            </Link>
          </CardAction>
        )}
      </CardHeader>
      <CardPanel>
        {secondStep ? (
          <SecondFactorForm />
        ) : (
          <Form
            errors={state.signInFieldErrors ?? {}}
            className="flex w-full flex-col gap-4"
            aria-label="Sign in"
            onSubmit={(event) => {
              event.preventDefault();
              void logic.signIn();
            }}
          >
            <Field name="email">
              <FieldLabel>Email</FieldLabel>
              <Input
                name="email"
                type="email"
                autoComplete="username"
                required
                value={state.email}
                onChange={(event) => logic.setEmail(event.target.value)}
                disabled={signingIn || checkingSession}
              />
              <FieldError />
            </Field>
            <Field name="password">
              <FieldLabel>Password</FieldLabel>
              <Input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={state.password}
                onChange={(event) => logic.setPassword(event.target.value)}
                disabled={signingIn || checkingSession}
              />
              <FieldError />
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
            <Button
              type="submit"
              aria-label="Sign in"
              loading={signingIn}
              disabled={signingIn || checkingSession}
            >
              Sign in
            </Button>
          </Form>
        )}
      </CardPanel>
    </Card>
  );
}
