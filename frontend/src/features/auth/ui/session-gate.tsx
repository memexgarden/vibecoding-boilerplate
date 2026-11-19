import {
  Alert,
  AlertAction,
  AlertDescription,
} from "../../core/ui/coss/alert.js";
import { CircleXIcon } from "lucide-react";
import { Spinner } from "../../core/ui/coss/spinner.js";
import { Navigate, Outlet, useLocation } from "react-router";
import { Button } from "../../core/ui/coss/button.js";
import { useLogicValue } from "../../core/logic/use-logic.js";
import { useGlobalPluginLogic } from "../../core/ui/global-logic-provider.js";
export function SessionGate() {
  const logic = useGlobalPluginLogic("auth");
  const isSignedIn = useLogicValue(logic, (state) => state.isSignedIn);
  const loadSessionState = useLogicValue(
    logic,
    (state) => state.loadSessionState,
  );
  const loadSessionError = useLogicValue(
    logic,
    (state) => state.loadSessionError,
  );
  const signOutState = useLogicValue(logic, (state) => state.signOutState);
  const location = useLocation();
  if (isSignedIn) {
    return <Outlet />;
  }
  if (loadSessionState === "pristine" || loadSessionState === "running") {
    return (
      <main className="ui-page-content">
        <output className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden="true" />
          {"Checking your session…"}
        </output>
      </main>
    );
  }
  if (loadSessionState === "error") {
    return (
      <main className="ui-page-content">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1>Unable to check your session</h1>
          </div>
        </header>
        <Alert variant="error">
          <CircleXIcon aria-hidden="true" />
          <AlertDescription>{loadSessionError}</AlertDescription>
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
        signOutState !== "running" && signOutState !== "success"
          ? { returnTo: location.pathname + location.search + location.hash }
          : undefined
      }
    />
  );
}
