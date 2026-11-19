// First, because it declares the order of the CSS layers. When a component's
// CSS loads before it, the base layer overrides each shared component.
import "./features/core/ui/app.css";
import { ToastProvider } from "./features/core/ui/coss/toast.js";
import { TooltipProvider } from "./features/core/ui/coss/tooltip.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { ErrorBoundary } from "./features/core/ui/error-boundary.js";
import { AppErrorFallback } from "./features/core/ui/error-fallbacks.js";
import { FrontendAppProvider } from "./features/core/ui/frontend-app-context.js";
import { AppRoutes } from "./features/core/ui/routes.js";
import { createApp } from "./features/core/live/index.js";
import {
  GlobalLogicProvider,
  useGlobalPluginLogic,
  useResetGlobalData,
} from "./features/core/ui/global-logic-provider.js";
import { useLogicValue } from "./features/core/logic/use-logic.js";
import {
  ErrorTrackingProvider,
  useErrors,
} from "./features/core/ui/registry/errors/error-tracking-provider.js";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("The root element is missing from index.html");
}

const app = createApp({
  // An empty value in a `.env` file also means the page's own origin.
  baseUrl: import.meta.env.VITE_API_BASE_URL || window.location.origin,
  browserStorage: window.localStorage,
  // The console shows every entry in development, and only problems in a build.
  logLevel: import.meta.env.DEV ? "debug" : "warn",
});
const { logger } = app.services;

function TrackedApplication() {
  const errors = useErrors();
  const logic = useGlobalPluginLogic("auth");
  const resetGlobalData = useResetGlobalData();
  return (
    <ErrorBoundary
      Fallback={AppErrorFallback}
      beforeReset={async () => {
        resetGlobalData();
        await logic.refresh();
      }}
      capture={errors}
    >
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </ErrorBoundary>
  );
}

function Application() {
  const userId = useLogicValue(
    useGlobalPluginLogic("auth"),
    (state) => state.userId,
  );
  return (
    <ErrorTrackingProvider userId={userId}>
      <TrackedApplication />
    </ErrorTrackingProvider>
  );
}

createRoot(rootElement, {
  // React reports every rendering error here: one that an error boundary
  // caught, and one that nothing caught.
  onCaughtError: (error, { componentStack }) => {
    logger.error("A component failed to render", { error, componentStack });
  },
  onUncaughtError: (error, { componentStack }) => {
    logger.error("A component failed to render outside an error boundary", {
      error,
      componentStack,
    });
    void app.services.errorCapture.capture({
      level: "error",
      key: "render:uncaught",
      title: "The app could not render",
      message:
        "Open the page again. If the problem continues, reload the page.",
      source: "frontend",
      path: window.location.pathname,
      details: {
        message: error instanceof Error ? error.message : String(error),
        componentStack: componentStack ?? null,
      },
    });
  },
}).render(
  <StrictMode>
    <FrontendAppProvider app={app}>
      <TooltipProvider>
        <ToastProvider portalProps={{ className: "wrap-anywhere" }}>
          <GlobalLogicProvider>
            <Application />
          </GlobalLogicProvider>
        </ToastProvider>
      </TooltipProvider>
    </FrontendAppProvider>
  </StrictMode>,
);
