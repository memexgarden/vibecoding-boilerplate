import {
  Alert,
  AlertAction,
  AlertDescription,
} from "../../core/ui/coss/alert.js";
import { CircleXIcon } from "lucide-react";
import { Spinner } from "../../core/ui/coss/spinner.js";
import { Navigate, Outlet, useLocation } from "react-router";
import { Button } from "../../core/ui/coss/button.js";
import { useGlobalPlugin } from "../../core/ui/global-logic-provider.js";
import { TwoFactorPage } from "./two-factor-page.js";
export function SessionGate() {
  const { logic, state } = useGlobalPlugin("auth");
  const location = useLocation();
  if (state.isSignedIn) {
    // The backend refuses each other route until the setup ends, so the page
    // shows only the setup.
    if (state.twoFactorSetupRequired) {
      return (
        <main className="ui-page-content">
          <TwoFactorPage required />
        </main>
      );
    }
    return <Outlet />;
  }
  if (
    state.loadSessionState === "pristine" ||
    state.loadSessionState === "running"
  ) {
    return (
      <main className="ui-page-content">
        <output className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden="true" />
          {"Checking your session…"}
        </output>
      </main>
    );
  }
  if (state.loadSessionState === "error") {
    return (
      <main className="ui-page-content">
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
