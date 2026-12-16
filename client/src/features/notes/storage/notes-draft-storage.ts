import type { BrowserKeyValueStore } from "../../core/storage/types.js";
import type { NoteDraft, NoteDraftOwner } from "./types.js";

interface NotesDraftStorageDeps {
  store: BrowserKeyValueStore;
}

type DraftListener = (change: "write" | "remove") => void;

function userKeyPrefix(userId: string): string {
  return `notes.draft.${userId}.`;
}

function storeKey({ userId, noteId }: NoteDraftOwner): string {
  return `${userKeyPrefix(userId)}${noteId ?? "new"}`;
}

/** Unsaved note text, kept in the browser so that a reload does not lose it. */
export class NotesDraftStorage {
  private readonly listeners = new Map<string, Set<DraftListener>>();

  constructor(private readonly deps: NotesDraftStorageDeps) {}

  /** Returns `null` when nothing is stored, or when the stored value is not a draft. */
  read(owner: NoteDraftOwner): NoteDraft | null {
    const stored = this.deps.store.getItem(storeKey(owner));
    if (stored === null) {
      return null;
    }
    try {
      const value: unknown = JSON.parse(stored);
      if (
        typeof value === "object" &&
        value !== null &&
        "title" in value &&
        typeof value.title === "string" &&
        "body" in value &&
        typeof value.body === "string"
      ) {
        return { title: value.title, body: value.body };
      }
    } catch {
      // Another version of the app, or the user, wrote something else here.
    }
    return null;
  }

  onChange(owner: NoteDraftOwner, listener: DraftListener): () => void {
    const key = storeKey(owner);
    const existing = this.listeners.get(key);
    const listeners = existing ?? new Set<DraftListener>();
    if (!existing) {
      this.listeners.set(key, listeners);
    }
    listeners.add(listener);
    return () => {
      if (listeners.delete(listener) && listeners.size === 0) {
        this.listeners.delete(key);
      }
    };
  }

  write(owner: NoteDraftOwner, { title, body }: NoteDraft): void {
    const key = storeKey(owner);
    this.deps.store.setItem(key, JSON.stringify({ title, body }));
    this.notify(key, "write");
  }

  remove(owner: NoteDraftOwner): void {
    const key = storeKey(owner);
    const hadItem = this.deps.store.getItem(key) !== null;
    this.deps.store.removeItem(key);
    if (hadItem) {
      this.notify(key, "remove");
    }
  }

  removeAllOf({ userId }: Pick<NoteDraftOwner, "userId">): void {
    const { store } = this.deps;
    const prefix = userKeyPrefix(userId);
    // A removal changes the index of each later key, so find the keys first.
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key?.startsWith(prefix)) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      store.removeItem(key);
      this.notify(key, "remove");
    }
  }

  private notify(key: string, change: "write" | "remove"): void {
    const listeners = this.listeners.get(key);
    if (!listeners) {
      return;
    }
    for (const listener of Array.from(listeners)) {
      listener(change);
    }
  }
}
