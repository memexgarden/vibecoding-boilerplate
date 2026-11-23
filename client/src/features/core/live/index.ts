import { BrowserConnectionService } from "../../connection/services/browser-connection-service.js";
import {
  createApiClient,
  type ApiClientProps,
} from "../../api/client/api-client.js";
import type { App, FrontendServices, FrontendStorage } from "../types.js";
import { EventEmitter } from "@app/common/features/core/events/event-emitter";
import { ConsoleLoggerService } from "@app/common/features/core/services/console-logger-service";
import type { LogLevel } from "@app/common/features/core/services/types";
import type { ApiAccessEvent } from "../../api/client/access-events.js";
import type { ApiChangeEvent } from "../../api/client/change-events.js";
import { NotesDraftStorage } from "../../notes/storage/notes-draft-storage.js";
import { BrowserClipboardService } from "../../clipboard/services/browser-clipboard-service.js";
import { BrowserWindowFocusService } from "../../window-focus/services/browser-window-focus-service.js";
import { BrowserWindowScrollService } from "../../window-scroll/services/browser-window-scroll-service.js";
import type { BrowserKeyValueStore } from "../storage/types.js";
import { BrowserColorSchemeService } from "../../color-scheme/services/browser-color-scheme-service.js";
import { BrowserErrorCaptureService } from "../services/browser-error-capture-service.js";

interface LiveAppProps extends ApiClientProps {
  /** The browser's `localStorage`. Only `main.tsx` may name that global. */
  browserStorage: BrowserKeyValueStore;
  logLevel?: LogLevel;
}

export function createApp({
  browserStorage,
  logLevel = "warn",
  ...apiProps
}: LiveAppProps): App {
  new BrowserColorSchemeService().start();
  const errorCapture = new BrowserErrorCaptureService();
  errorCapture.start();
  const storage: FrontendStorage = {
    notesDrafts: new NotesDraftStorage({ store: browserStorage }),
  };
  const services: FrontendServices = {
    errorCapture,
    logger: new ConsoleLoggerService({ minLevel: logLevel }),
    connection: new BrowserConnectionService(),
    clipboard: new BrowserClipboardService(),
    windowFocus: new BrowserWindowFocusService(),
    windowScroll: new BrowserWindowScrollService(),
  };

  const apiAccessEvents = new EventEmitter<ApiAccessEvent>();
  const apiChangeEvents = new EventEmitter<ApiChangeEvent>();
  return {
    storage,
    services,
    apiAccessEvents,
    apiChangeEvents,
    api: createApiClient({
      ...apiProps,
      errorCapture,
      onSessionRejected: () =>
        apiAccessEvents.emitDetached({ type: "sessionRejected" }),
      onChanges: (event) => apiChangeEvents.emitDetached(event),
    }),
  };
}
