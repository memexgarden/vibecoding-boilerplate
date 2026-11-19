import { createContext, useContext, type ReactNode } from "react";
import {
  useLogic,
  useLogicInstance,
  type LogicStateStore,
} from "../logic/use-logic.js";
import { useFrontendApp } from "./frontend-app-context.js";
import { GlobalLogic } from "./global-logic.js";
import type { GlobalPlugins } from "./global-plugins.js";

// The context gives the Logic, which stays the same object. A value with the
// state would be new on each state change, and each consumer would render
// again.
const GlobalLogicContext = createContext<GlobalLogic | null>(null);

export function GlobalLogicProvider({ children }: { children: ReactNode }) {
  const app = useFrontendApp();
  const { logic } = useLogic({
    LogicClass: GlobalLogic,
    // `app.api` is stable. A route such as `app.api.me` is a new object on
    // each read, so it must not be here.
    deps: {
      storage: app.storage,
      services: app.services,
      api: app.api,
      apiAccessEvents: app.apiAccessEvents,
      apiWriteEvents: app.apiWriteEvents,
    },
  });
  return (
    <GlobalLogicContext.Provider value={logic}>
      {children}
    </GlobalLogicContext.Provider>
  );
}

function useGlobalLogic(): GlobalLogic {
  const logic = useContext(GlobalLogicContext);
  if (!logic) {
    throw new Error("useGlobalLogic must be used inside GlobalLogicProvider");
  }
  return logic;
}

/** One plugin and its state. The component renders again only for that plugin. */
export function useGlobalPlugin<Name extends keyof GlobalPlugins>(
  name: Name,
): {
  logic: GlobalPlugins[Name];
  state: Readonly<GlobalPlugins[Name]["state"]>;
} {
  const plugin = useGlobalPluginLogic(name);
  // TypeScript cannot resolve the state type of a plugin that `Name` picks.
  const state = useLogicInstance(
    plugin as LogicStateStore<GlobalPlugins[Name]["state"]>,
  );
  return { logic: plugin, state };
}

/**
 * One plugin, without its state. A component reads the state with
 * `useLogicValue` for each field, and renders again only when one of those
 * fields changes.
 */
export function useGlobalPluginLogic<Name extends keyof GlobalPlugins>(
  name: Name,
): GlobalPlugins[Name] {
  return useGlobalLogic().plugins[name];
}

export function useGlobalReader<Name extends keyof GlobalPlugins>(
  name: Name,
): GlobalPlugins[Name]["reader"] {
  return useGlobalLogic().plugins[name].reader;
}

/** Forgets the global data, as an error boundary does before it retries. */
export function useResetGlobalData(): () => void {
  const logic = useGlobalLogic();
  return () => logic.resetData();
}
