import { APP_NAME } from "@app/common/features/core/utils/app-name";
import { Link, Navigate } from "react-router";
import { Button } from "../../core/ui/shadcn/button.js";
import { Card } from "../../core/ui/components/card.js";
import { Form, FormActions } from "../../core/ui/components/form.js";
import { TextInput } from "../../core/ui/components/field.js";
import { Loading } from "../../core/ui/components/loading.js";
import { PageHeader } from "../../core/ui/components/page-header.js";
import { Notice, Text } from "../../core/ui/components/text.js";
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
    return <Loading label="Checking if sign-up is open…" />;
  }
  if (state.loadSignUpStatusState === "error") {
    return (
      <div className="login-panel">
        <Card stack>
          <PageHeader title="Unable to check if sign-up is open" />
          <Notice
            tone="error"
            actions={
              <Button
                variant="outline"
                onClick={() => void logic.loadSignUpStatus()}
              >
                Try again
              </Button>
            }
          >
            {state.loadSignUpStatusError}
          </Notice>
        </Card>
      </div>
    );
  }
  if (!state.isSignUpOpen) {
    return (
      <div className="login-panel">
        <Card stack>
          <PageHeader title="Sign-up is closed" />
          <Text>You cannot make an account here.</Text>
          <Text>
            <Link to="/login">Sign in</Link>
          </Text>
        </Card>
      </div>
    );
  }

  const signingUp = state.signUpState === "running";
  return (
    <div className="login-panel">
      <Card stack>
        <PageHeader title={`Create your ${APP_NAME} account`} />
        <Form
          label="Create your account"
          onSubmit={() => {
            void logic.signUp();
          }}
        >
          <TextInput
            label="Name"
            name="name"
            autoComplete="name"
            required
            value={state.signUpName}
            onChange={(name) => logic.setSignUpName(name)}
            error={state.signUpFieldErrors?.name}
            disabled={signingUp}
          />
          <TextInput
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
            required
            value={state.email}
            onChange={(email) => logic.setEmail(email)}
            error={state.signUpFieldErrors?.email}
            disabled={signingUp}
          />
          <TextInput
            label="Password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            value={state.password}
            onChange={(password) => logic.setPassword(password)}
            error={state.signUpFieldErrors?.password}
            disabled={signingUp}
          />
          {state.signUpError && !state.signUpFieldErrors && (
            <Notice tone="error">{state.signUpError}</Notice>
          )}
          <FormActions
            submitLabel="Create account"
            busyLabel="Creating your account…"
            busy={signingUp}
          />
        </Form>
        <Text>
          Do you have an account? <Link to="/login">Sign in</Link>
        </Text>
      </Card>
    </div>
  );
}
