import {
  Alert,
  AlertAction,
  AlertDescription,
} from "../../core/ui/coss/alert.js";
import { CircleXIcon } from "lucide-react";
import { Spinner } from "../../core/ui/coss/spinner.js";
import { Navigate, Outlet, useLocation } from "react-router";
import { Button } from "../../core/ui/coss/button.js";
import { useAuth } from "./auth-context.js";
export function SessionGate() {
  const { logic, state } = useAuth();
  const location = useLocation();
  if (state.isSignedIn) {
    return <Outlet />;
  }
  if (
    state.loadSessionState === "pristine" ||
    state.loadSessionState === "running"
  ) {
    return (
      <main className="mx-auto flex w-full max-w-(--width-page) flex-col gap-4 px-4 py-8">
        <output className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden="true" />
          {"Checking your session…"}
        </output>
      </main>
    );
  }
  if (state.loadSessionState === "error") {
    return (
      <main className="mx-auto flex w-full max-w-(--width-page) flex-col gap-4 px-4 py-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1>Unable to check your session</h1>
          </div>
        </header>
        <Alert variant="error">
          <CircleXIcon aria-hidden="true" />
          <AlertDescription>{state.loadSessionError}</AlertDescription>
          <AlertAction>
            <Button variant="outline" onClick={() => void logic.refresh()}>
              Try again
            </Button>
          </AlertAction>
        </Alert>
      </main>
    );
  }
  return (
    <Navigate
      to="/login"
      replace
      state={
        // The sign-out makes the session end before its task ends, so a
        // running sign-out must not keep the page as the return address. A
        // failed sign-out keeps the session, so a later expiry keeps the page.
        state.signOutState !== "running" && state.signOutState !== "success"
          ? { returnTo: location.pathname + location.search + location.hash }
          : undefined
      }
    />
  );
}
