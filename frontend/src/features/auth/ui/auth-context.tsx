import { createContext, useContext, type ReactNode } from "react";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { useLogic } from "../../core/logic/use-logic.js";
import { AuthLogic } from "./auth-logic.js";
type AuthContextValue = {
  logic: AuthLogic;
  state: AuthLogic["state"];
};
const AuthContext = createContext<AuthContextValue | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const app = useFrontendApp();
  const value = useLogic({
    LogicClass: AuthLogic,
    deps: {
      storage: {},
      services: { windowFocus: app.services.windowFocus },
      api: app.api,
      apiAccessEvents: app.apiAccessEvents,
    },
  });
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return value;
}
