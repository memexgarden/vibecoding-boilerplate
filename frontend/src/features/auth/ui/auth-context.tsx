import { createContext, useContext, type ReactNode } from "react";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { useLogic } from "../../core/logic/use-logic.js";
import { AuthLogic } from "./auth-logic.js";
// The context gives the Logic, which stays the same object. A value with the
// state would be new on each state change, and each consumer would render
// again.
const AuthContext = createContext<AuthLogic | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const app = useFrontendApp();
  const { logic } = useLogic({
    LogicClass: AuthLogic,
    deps: {
      storage: {},
      services: { windowFocus: app.services.windowFocus },
      api: app.api,
      apiAccessEvents: app.apiAccessEvents,
    },
  });
  return <AuthContext.Provider value={logic}>{children}</AuthContext.Provider>;
}
/**
 * The session's Logic. A component reads its state with `useLogicValue` for
 * each field, or with `useLogicInstance` when it reads most of the fields.
 */
export function useAuth(): AuthLogic {
  const logic = useContext(AuthContext);
  if (!logic) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return logic;
}
