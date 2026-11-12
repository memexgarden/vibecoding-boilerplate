import { APP_NAME } from "@app/common/features/core/utils/app-name";
import { Link, Navigate, useLocation } from "react-router";
import { Card } from "../../core/ui/components/card.js";
import { Form, FormActions } from "../../core/ui/components/form.js";
import { TextInput } from "../../core/ui/components/field.js";
import { Loading } from "../../core/ui/components/loading.js";
import { PageHeader } from "../../core/ui/components/page-header.js";
import { Notice, Text } from "../../core/ui/components/text.js";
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
    <div className="login-panel">
      <Card stack>
        <PageHeader title={`Sign in to ${APP_NAME}`} />
        <Form
          label="Sign in"
          onSubmit={() => {
            void logic.signIn();
          }}
        >
          <TextInput
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
            required
            value={state.email}
            onChange={(email) => logic.setEmail(email)}
            error={state.signInFieldErrors?.email}
            disabled={signingIn || checkingSession}
          />
          <TextInput
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={state.password}
            onChange={(password) => logic.setPassword(password)}
            error={state.signInFieldErrors?.password}
            disabled={signingIn || checkingSession}
          />
          {error && !state.signInFieldErrors && (
            <Notice tone="error">{error}</Notice>
          )}
          {checkingSession && <Loading label="Checking your session…" />}
          <FormActions
            submitLabel="Sign in"
            busyLabel="Signing in…"
            busy={signingIn}
            disabled={checkingSession}
          />
        </Form>
        {state.isSignUpOpen && (
          <Text>
            Do you not have an account?{" "}
            <Link to="/sign-up">Create an account</Link>
          </Text>
        )}
      </Card>
    </div>
  );
}
