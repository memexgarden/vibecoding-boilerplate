import { Cause, Effect, Exit } from "effect";
import { type TaskState } from "@app/common/features/core/logic/logic";
import { LogicPlugin } from "@app/common/features/core/logic/logic-plugin";
import {
  ApiRequestError,
  encodeApiParam,
  requireApiSuccess,
} from "../../api/client/api-client.js";
import type { ApiChanges } from "../../api/client/change-events.js";
import type { App } from "../../core/types.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import { CachedLoad } from "../../core/logic/cached-load.js";
import { createReader } from "../../core/logic/global-reader.js";
import {
  keepUnchanged,
  mergeById,
  removeIds,
} from "../../core/logic/keep-unchanged.js";

type NotesGlobalProps = FrontendLogicProps<never, never, "notes"> &
  Pick<App, "apiChangeEvents">;

export interface Note {
  id: string;
  title: string;
  body: string;
  /** ISO 8601 timestamps, as the API sends them. */
  createdAt: string;
  updatedAt: string;
}

interface NotesGlobalState {
  /** The user's notes, newest change first. `null` until the first load ends. */
  notes: Note[] | null;
  /**
   * The newest saved version of each note that an edit page opened. The form
   * starts from it, so that a save does not overwrite a change from another
   * device.
   */
  openedNotes: Record<string, Note>;
  loadNotesState: TaskState;
  loadNotesError: string | null;
  loadNoteState: TaskState;
  loadNoteError: string | null;
}

/** The most notes that stay in `openedNotes` when no page holds them. */
export const OPENED_NOTES_LIMIT = 20;

function initialState(): NotesGlobalState {
  return {
    notes: null,
    openedNotes: {},
    loadNotesState: "pristine",
    loadNotesError: null,
    loadNoteState: "pristine",
    loadNoteError: null,
  };
}

/**
 * The user's notes for the life of the app. It loads only what a page asks
 * for. It merges the `notes` changes of each write, so it never loads again
 * after a write.
 */
export class NotesGlobalPlugin extends LogicPlugin<
  NotesGlobalProps,
  NotesGlobalState
> {
  readonly reader = createReader(this, {
    ensureNotes: () => this.notesLoad.ensure(),
    holdNotes: () => this.notesLoad.hold(),
    // The form starts from the newest saved version, so it always loads.
    ensureNote: (noteId: string) => this.noteLoad.refresh(noteId),
    holdNote: (noteId: string) => this.noteLoad.hold(noteId),
    removeNote: (noteId: string) =>
      Effect.runPromise(this.removeNoteEffect(noteId), { signal: this.signal }),
    removeNoteEffect: (noteId: string) => this.removeNoteEffect(noteId),
    saveNote: (noteId: string, content: { title: string; body: string }) =>
      Effect.runPromise(this.saveNoteEffect(noteId, content), {
        signal: this.signal,
      }),
    saveNoteEffect: (
      noteId: string,
      content: { title: string; body: string },
    ) => this.saveNoteEffect(noteId, content),
    createNote: (content: { title: string; body: string }) =>
      Effect.runPromise(this.createNoteEffect(content), {
        signal: this.signal,
      }),
    createNoteEffect: (content: { title: string; body: string }) =>
      this.createNoteEffect(content),
  });
  private readonly notesLoad = new CachedLoad<void, Note[]>({
    signal: () => this.signal,
    runEffect: (work) => this.executeTask("loadNotes", work),
    fetch: () => this.fetchNotes(),
    // A reload that ends during a delete must not show the note again.
    store: (_key, notes) =>
      this.setState({
        notes: keepUnchanged(
          this.state.notes,
          notes.filter(({ id }) => !this.pendingDeletes.has(id)),
        ),
      }),
  });
  private readonly pendingDeletes = new Set<string>();
  private readonly noteLoad = new CachedLoad<string, Note>({
    signal: () => this.signal,
    runEffect: (work) => this.executeTask("loadNote", work),
    fetch: (noteId) => this.fetchNote(noteId),
    store: (noteId, note) =>
      this.setState({
        openedNotes: keepUnchanged(this.state.openedNotes, {
          ...this.state.openedNotes,
          [noteId]: note,
        }),
      }),
    limit: OPENED_NOTES_LIMIT,
    evict: (noteId) => this.removeOpenedNote(noteId),
  });

  constructor(deps: NotesGlobalProps) {
    super({ deps, initialState: initialState() });
  }

  protected override async onInitialize(): Promise<void> {
    this.listen(this.deps.apiChangeEvents, ({ changes, startedAt }) => {
      if (changes.notes && startedAt >= this.resetAt) {
        this.mergeChanges(changes.notes);
      }
    });
  }

  /** A write that a reset overtook must not put one user's note in the next user's list. */
  private resets = 0;
  private resetAt = -Infinity;

  /** Back to the state of a new app, for the next user. */
  reset(): void {
    this.resets += 1;
    this.resetAt = performance.now();
    this.notesLoad.reset();
    this.noteLoad.reset();
    // A delete that a reset overtook does not restore its note on failure,
    // so the next list must show the note until the server removes it.
    this.pendingDeletes.clear();
    this.setState(initialState());
  }

  private mergeChanges({
    upsert = [],
    remove = [],
  }: NonNullable<ApiChanges["notes"]>): void {
    const removed = new Set(remove);
    for (const noteId of remove) {
      this.noteLoad.forget(noteId);
    }
    const { notes, openedNotes } = this.state;
    const opened = Object.fromEntries(
      upsert
        .filter(({ id }) => Object.hasOwn(openedNotes, id))
        .map((note) => [note.id, note]),
    );
    this.setState({
      openedNotes: removeIds(mergeById(openedNotes, opened), remove),
      notes:
        notes && keepUnchanged(notes, mergeNoteList(notes, upsert, removed)),
    });
    // A load that runs now read the data before this write.
    this.notesLoad.writeMerged();
    this.noteLoad.writeMerged();
  }

  private fetchNotes(): Effect.Effect<Note[], unknown> {
    return Effect.tryPromise({
      try: async (signal) => {
        const response = await this.deps.api.notes.$get(undefined, {
          init: { signal },
        });
        await requireApiSuccess(response);
        if (response.status !== 200) {
          throw new Error("Unexpected notes response");
        }
        return (await response.json()).notes;
      },
      catch: (error) => error,
    });
  }

  private fetchNote(noteId: string): Effect.Effect<Note, unknown> {
    return Effect.tapError(
      Effect.tryPromise({
        try: async (signal) => {
          const response = await this.deps.api.notes[":noteId"].$get(
            { param: { noteId: encodeApiParam(noteId) } },
            { init: { signal } },
          );
          await requireApiSuccess(response);
          if (response.status !== 200) {
            throw new Error("Unexpected notes response");
          }
          return (await response.json()).note;
        },
        catch: (error) => error,
      }),
      (error) =>
        Effect.sync(() => {
          if (error instanceof ApiRequestError && error.code === "NOT_FOUND") {
            this.forgetNote(noteId);
          }
        }),
    );
  }

  /**
   * Optimistic. The caller runs it in its own task, so the task state and the
   * error show at the place of the change.
   */
  private removeNoteEffect(noteId: string): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      const previous = this.state.notes;
      const index = previous?.findIndex((note) => note.id === noteId) ?? -1;
      const removed = index >= 0 ? previous?.[index] : undefined;
      // Another delete can put its note back first, so the note goes back
      // before the first note that came after it, not at its old index.
      const later = new Set(previous?.slice(index + 1).map((note) => note.id));
      if (previous && removed) {
        this.setState({ notes: previous.filter((note) => note.id !== noteId) });
      }
      this.forgetNote(noteId);
      const resets = this.resets;
      this.pendingDeletes.add(noteId);
      return Effect.onExit(
        Effect.tryPromise({
          try: async (signal) => {
            const response = await this.deps.api.notes[":noteId"].$delete(
              { param: { noteId: encodeApiParam(noteId) } },
              { init: { signal: AbortSignal.any([this.signal, signal]) } },
            );
            await requireApiSuccess(response);
          },
          catch: (error) => error,
        }),
        (exit) =>
          Effect.sync(() => {
            this.pendingDeletes.delete(noteId);
            if (!Exit.isFailure(exit) || resets !== this.resets) {
              return;
            }
            const error = Cause.squash(exit.cause);
            const gone =
              error instanceof ApiRequestError && error.code === "NOT_FOUND";
            if (gone) {
              return;
            }
            const current = this.state.notes;
            if (
              current &&
              removed &&
              !current.some((note) => note.id === noteId)
            ) {
              const notes = [...current];
              const at = notes.findIndex((note) => later.has(note.id));
              notes.splice(at < 0 ? notes.length : at, 0, removed);
              this.setState({ notes });
            }
          }),
      );
    });
  }

  /**
   * The backend gives the ID, so the note shows when the response's changes
   * arrive. The caller runs it in its own task, so the task state and the
   * error show at the place of the change.
   */
  private createNoteEffect(content: {
    title: string;
    body: string;
  }): Effect.Effect<void, unknown> {
    return Effect.tryPromise({
      try: async (signal) => {
        const response = await this.deps.api.notes.$post(
          { json: content },
          { init: { signal: AbortSignal.any([this.signal, signal]) } },
        );
        await requireApiSuccess(response);
      },
      catch: (error) => error,
    });
  }

  /**
   * Optimistic. The caller reports the failure, so the request does not
   * capture it. A failure puts back the saved version, unless a later change
   * replaced the optimistic one.
   */
  private saveNoteEffect(
    noteId: string,
    content: { title: string; body: string },
  ): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      const before = {
        opened: this.state.openedNotes[noteId],
        listed: this.state.notes?.find(({ id }) => id === noteId),
      };
      const optimistic = {
        opened: before.opened && { ...before.opened, ...content },
        listed: before.listed && { ...before.listed, ...content },
      };
      this.replaceNote(before, optimistic);
      const resets = this.resets;
      return Effect.onExit(
        Effect.tryPromise({
          try: async (signal) => {
            const response = await this.deps.api.notes[":noteId"].$put(
              { param: { noteId: encodeApiParam(noteId) }, json: content },
              {
                init: {
                  signal: AbortSignal.any([this.signal, signal]),
                  capture: false,
                },
              },
            );
            await requireApiSuccess(response);
          },
          catch: (error) => error,
        }),
        (exit) =>
          Effect.sync(() => {
            if (Exit.isFailure(exit) && resets === this.resets) {
              this.replaceNote(optimistic, before);
            }
          }),
      );
    });
  }

  // A rollback compares by identity, so that it does not undo a change that
  // a later write or a change envelope made after the optimistic update.
  private replaceNote(
    current: { opened: Note | undefined; listed: Note | undefined },
    next: { opened: Note | undefined; listed: Note | undefined },
  ): void {
    const { notes, openedNotes } = this.state;
    const opened = current.opened && next.opened;
    this.setState({
      openedNotes:
        opened && openedNotes[opened.id] === current.opened
          ? { ...openedNotes, [opened.id]: opened }
          : openedNotes,
      notes:
        notes?.map((note) =>
          note === current.listed && next.listed ? next.listed : note,
        ) ?? null,
    });
  }

  private forgetNote(noteId: string): void {
    this.noteLoad.forget(noteId);
    this.removeOpenedNote(noteId);
  }

  private removeOpenedNote(noteId: string): void {
    this.setState({
      openedNotes: removeIds(this.state.openedNotes, [noteId]),
    });
  }
}

/** The list stays in the order of the server: the newest change first. */
function mergeNoteList(
  notes: Note[],
  upsert: Note[],
  removed: ReadonlySet<string>,
): Note[] {
  const upserted = new Map(upsert.map((note) => [note.id, note]));
  const kept = notes
    .filter(({ id }) => !removed.has(id))
    .map((note) => upserted.get(note.id) ?? note);
  const added = upsert.filter(
    ({ id }) => !notes.some((note) => note.id === id),
  );
  return [...added, ...kept].toSorted((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}
