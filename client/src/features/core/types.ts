import type { ConnectionServiceInterface } from "../connection/services/types.js";
import type { LoggerServiceInterface } from "@app/common/features/core/services/types";
import type { BackendApi } from "../api/client/api-client.js";
import type { ApiAccessEvents } from "../api/client/access-events.js";
import type { ApiChangeEvents } from "../api/client/change-events.js";
import type { NotesDraftStorage } from "../notes/storage/notes-draft-storage.js";
import type { ClipboardServiceInterface } from "../clipboard/services/types.js";
import type { WindowFocusServiceInterface } from "../window-focus/services/types.js";
import type { WindowScrollServiceInterface } from "../window-scroll/services/types.js";
import type { ErrorCaptureServiceInterface } from "./services/types.js";

export interface FrontendStorage {
  notesDrafts: NotesDraftStorage;
}

/**
 * Core Services. Any Service, Storage, or Logic class may depend on one. See
 * docs/agents/code-architecture.md (Class roles).
 */
interface FrontendCoreServices {
  logger: LoggerServiceInterface;
  errorCapture: ErrorCaptureServiceInterface;
}

export interface FrontendServices extends FrontendCoreServices {
  clipboard: ClipboardServiceInterface;
  windowFocus: WindowFocusServiceInterface;
  windowScroll: WindowScrollServiceInterface;
  connection: ConnectionServiceInterface;
}

export interface App {
  api: BackendApi;
  apiAccessEvents: ApiAccessEvents;
  /** The changes of each write, for the global plugins to merge. */
  apiChangeEvents: ApiChangeEvents;
  storage: FrontendStorage;
  services: FrontendServices;
}
