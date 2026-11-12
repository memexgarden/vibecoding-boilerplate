import { Alert, AlertDescription } from "../../core/ui/shadcn/alert.js";
import { CircleXIcon } from "lucide-react";
import { APP_NAME } from "@app/common/features/core/utils/app-name";
import { Link, Navigate } from "react-router";
import { Button } from "../../core/ui/shadcn/button.js";
import { Card, CardContent } from "../../core/ui/shadcn/card.js";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "../../core/ui/shadcn/field.js";
import { Input } from "../../core/ui/shadcn/input.js";
import { Spinner } from "../../core/ui/shadcn/spinner.js";
import { PageHeader } from "../../core/ui/components/page-header.js";
import { useAuth } from "./auth-context.js";

/** The page where a visitor makes an account. It works only in open sign-up mode. */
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
      <div className="login-panel">
        <Card>
          <CardContent className="flex flex-col gap-3">
            <PageHeader title="Unable to check if sign-up is open" />
            <Alert variant="destructive">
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
          </CardContent>
        </Card>
      </div>
    );
  }
  if (!state.isSignUpOpen) {
    return (
      <div className="login-panel">
        <Card>
          <CardContent className="flex flex-col gap-3">
            <PageHeader title="Sign-up is closed" />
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
          </CardContent>
        </Card>
      </div>
    );
  }

  const signingUp = state.signUpState === "running";
  return (
    <div className="login-panel">
      <Card>
        <CardContent className="flex flex-col gap-3">
          <PageHeader title={`Create your ${APP_NAME} account`} />
          <form
            aria-label="Create your account"
            onSubmit={(event) => {
              event.preventDefault();
              void logic.signUp();
            }}
          >
            <FieldGroup>
              <Field data-invalid={Boolean(state.signUpFieldErrors?.name)}>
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
                <FieldError id="sign-up-name-error">
                  {state.signUpFieldErrors?.name}
                </FieldError>
              </Field>
              <Field data-invalid={Boolean(state.signUpFieldErrors?.email)}>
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
                <FieldError id="sign-up-email-error">
                  {state.signUpFieldErrors?.email}
                </FieldError>
              </Field>
              <Field data-invalid={Boolean(state.signUpFieldErrors?.password)}>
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
                <FieldError id="sign-up-password-error">
                  {state.signUpFieldErrors?.password}
                </FieldError>
              </Field>
              {state.signUpError && !state.signUpFieldErrors && (
                <Alert variant="destructive">
                  <CircleXIcon aria-hidden="true" />
                  <AlertDescription>{state.signUpError}</AlertDescription>
                </Alert>
              )}
              <Field orientation="horizontal">
                <Button
                  type="submit"
                  aria-busy={signingUp || undefined}
                  disabled={signingUp}
                >
                  {signingUp && <Spinner aria-hidden="true" />}
                  {signingUp ? "Creating your account…" : "Create account"}
                </Button>
              </Field>
            </FieldGroup>
          </form>
          <p className="text-base leading-relaxed">
            Do you have an account?{" "}
            <Link
              className="text-foreground underline underline-offset-4"
              to="/login"
            >
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
