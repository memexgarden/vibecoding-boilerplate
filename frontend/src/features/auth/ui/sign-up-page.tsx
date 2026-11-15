import {
  Alert,
  AlertAction,
  AlertDescription,
} from "../../core/ui/coss/alert.js";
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
      <>
        <Card className="w-full max-w-xs">
          <CardHeader>
            <CardTitle>
              <h1>Unable to check if sign-up is open</h1>
            </CardTitle>
          </CardHeader>
          <CardPanel className="flex flex-col gap-3">
            <Alert variant="error">
              <CircleXIcon aria-hidden="true" />
              <AlertDescription>{state.loadSignUpStatusError}</AlertDescription>
              <AlertAction>
                <Button
                  variant="outline"
                  onClick={() => void logic.loadSignUpStatus()}
                >
                  Try again
                </Button>
              </AlertAction>
            </Alert>
          </CardPanel>
        </Card>
      </>
    );
  }
  if (!state.isSignUpOpen) {
    return (
      <>
        <Card className="w-full max-w-xs">
          <CardHeader>
            <CardTitle>
              <h1>Sign-up is closed</h1>
            </CardTitle>
          </CardHeader>
          <CardPanel className="flex flex-col gap-3">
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
      </>
    );
  }

  const signingUp = state.signUpState === "running";
  return (
    <>
      <Card className="w-full max-w-xs">
        <CardHeader>
          <CardTitle>
            <h1>{`Create your ${APP_NAME} account`}</h1>
          </CardTitle>
          <CardAction>
            <Link
              className="text-muted-foreground text-sm leading-4.5 hover:underline"
              to="/login"
            >
              Sign in
            </Link>
          </CardAction>
        </CardHeader>
        <CardPanel>
          <Form
            errors={state.signUpFieldErrors ?? {}}
            className="flex w-full flex-col gap-4"
            aria-label="Create your account"
            onSubmit={(event) => {
              event.preventDefault();
              void logic.signUp();
            }}
          >
            <Field name="name">
              <FieldLabel>Name</FieldLabel>
              <Input
                name="name"
                autoComplete="name"
                required
                value={state.signUpName}
                onChange={(event) => logic.setSignUpName(event.target.value)}
                disabled={signingUp}
              />
              <FieldError />
            </Field>
            <Field name="email">
              <FieldLabel>Email</FieldLabel>
              <Input
                name="email"
                type="email"
                autoComplete="username"
                required
                value={state.email}
                onChange={(event) => logic.setEmail(event.target.value)}
                disabled={signingUp}
              />
              <FieldError />
            </Field>
            <Field name="password">
              <FieldLabel>Password</FieldLabel>
              <Input
                name="password"
                type="password"
                autoComplete="new-password"
                required
                value={state.password}
                onChange={(event) => logic.setPassword(event.target.value)}
                disabled={signingUp}
              />
              <FieldError />
            </Field>
            {state.signUpError && !state.signUpFieldErrors && (
              <Alert variant="error">
                <CircleXIcon aria-hidden="true" />
                <AlertDescription>{state.signUpError}</AlertDescription>
              </Alert>
            )}
            <Button
              type="submit"
              aria-label="Create account"
              loading={signingUp}
            >
              Create account
            </Button>
          </Form>
        </CardPanel>
      </Card>
    </>
  );
}
