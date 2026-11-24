import type { AuthGlobalPlugin } from "./ui/auth-global-plugin.js";
import type { EventEmitter } from "@app/common/features/core/events/event-emitter";

/** Sent when the user signs out. A session that the backend ends sends nothing. */
export type AuthEvent = { type: "signedOut"; userId: string };

export type AuthEvents = Pick<EventEmitter<AuthEvent>, "listen">;

/** What a Logic of another screen gets in `deps` to read the session and load it again. */
export type AuthReader = AuthGlobalPlugin["reader"];
