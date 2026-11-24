import { FakeConnectionService } from "../../connection/services/fake-connection-service.js";
import { createApiClient } from "../../api/client/api-client.js";
import type { App } from "../types.js";
import { EventEmitter } from "@app/common/features/core/events/event-emitter";
import { MemoryLoggerService } from "@app/common/features/core/services/memory-logger-service";
import type { ApiAccessEvent } from "../../api/client/access-events.js";
import type { ApiChangeEvent } from "../../api/client/change-events.js";
import { NotesDraftStorage } from "../../notes/storage/notes-draft-storage.js";
import { FakeClipboardService } from "../../clipboard/services/fake-clipboard-service.js";
import { FakeWindowFocusService } from "../../window-focus/services/fake-window-focus-service.js";
import { FakeWindowScrollService } from "../../window-scroll/services/fake-window-scroll-service.js";
import { MemoryKeyValueStore } from "./memory-key-value-store.js";
import { BrowserErrorCaptureService } from "../services/browser-error-capture-service.js";

export interface TestApp extends App {
  browserStorage: MemoryKeyValueStore;
  services: {
    errorCapture: BrowserErrorCaptureService;
    logger: MemoryLoggerService;
    clipboard: FakeClipboardService;
    windowFocus: FakeWindowFocusService;
    windowScroll: FakeWindowScrollService;
    connection: FakeConnectionService;
  };
}

interface TestAppProps {
  /** Supply an in-memory handler transport or an explicit unit-test transport. */
  fetch: typeof globalThis.fetch;
  baseUrl?: string;
}

/** Test composition never defaults to a real network request. */
export function createApp({
  fetch,
  baseUrl = "http://app.test",
}: TestAppProps): TestApp {
  const apiAccessEvents = new EventEmitter<ApiAccessEvent>();
  const apiChangeEvents = new EventEmitter<ApiChangeEvent>();
  const browserStorage = new MemoryKeyValueStore();
  const errorCapture = new BrowserErrorCaptureService();
  return {
    browserStorage,
    storage: {
      notesDrafts: new NotesDraftStorage({ store: browserStorage }),
    },
    services: {
      errorCapture,
      logger: new MemoryLoggerService(),
      connection: new FakeConnectionService(),
      clipboard: new FakeClipboardService(),
      windowFocus: new FakeWindowFocusService(),
      windowScroll: new FakeWindowScrollService(),
    },
    apiAccessEvents,
    apiChangeEvents,
    api: createApiClient({
      fetch,
      baseUrl,
      errorCapture,
      onSessionRejected: () =>
        apiAccessEvents.emitDetached({ type: "sessionRejected" }),
      onChanges: (event) => apiChangeEvents.emitDetached(event),
    }),
  };
}
