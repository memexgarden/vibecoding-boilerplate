import { Effect } from "effect";
import {
  Logic,
  type TaskFieldErrors,
  type TaskState,
} from "@app/common/features/core/logic/logic";
import { isReportableApiFailure } from "../../api/client/api-client.js";
import type { AuthEvents } from "../../auth/types.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import { NoteDraftPlugin } from "./note-draft-plugin.js";
import type { NotesReader } from "../types.js";

type NoteEditProps = FrontendLogicProps<
  "notesDrafts",
  "errorCapture",
  "notes"
> & {
  /** The signed-in user, who owns the drafts in browser storage. */
  userId: string;
  authEvents: AuthEvents;
  noteId: string;
  notes: NotesReader;
};

interface NoteEditState {
  loadState: TaskState;
  loadError: string | null;
  saveState: TaskState;
  saveError: string | null;
  saveFieldErrors: TaskFieldErrors | null;
  /** True after the user saved or cancelled. The page then returns to the list. */
  isDone: boolean;
}

/**
 * The page that changes one note. The form's fields are in the `draft` plugin,
 * which starts from the user's unsaved changes when there are some, and from
 * the saved note when there are none.
 */
export class NoteEditLogic extends Logic<
  NoteEditProps,
  NoteEditState,
  never,
  { draft: NoteDraftPlugin }
> {
  constructor(deps: NoteEditProps) {
    super({
      deps,
      initialState: {
        loadState: "pristine",
        loadError: null,
        saveState: "pristine",
        saveError: null,
        saveFieldErrors: null,
        isDone: false,
      },
      plugins: {
        draft: ({ storage, userId, authEvents, noteId }) =>
          new NoteDraftPlugin({
            storage,
            authEvents,
            owner: { userId, noteId },
          }),
      },
    });
  }

  protected override async onInitialize(): Promise<void> {
    this.registerCleanup(this.deps.notes.holdNote(this.deps.noteId));
    await this.load();
  }

  // A kept route does not initialize again when it shows, so a failed load
  // would stay on the page with no way back but a full reload.
  protected override onActiveChange(active: boolean): void {
    if (active && this.state.loadState === "error") {
      void this.load();
    }
  }

  load(): Promise<void> {
    return this.executeTask("load", () =>
      Effect.gen({ self: this }, function* () {
        const { notes, noteId } = this.deps;
        yield* Effect.tryPromise({
          try: () => notes.ensureNote(noteId),
          catch: (error) => error,
        });
        const note = notes.state.openedNotes[noteId];
        if (!note || notes.state.loadNoteState === "error") {
          return yield* Effect.fail(
            new Error(notes.state.loadNoteError ?? "Unable to open the note"),
          );
        }
        this.plugins.draft.startFrom(note);
      }),
    );
  }

  save(): Promise<void> {
    return this.executeTask("save", () => {
      const signal = this.signal;
      const submission = this.plugins.draft.snapshot();
      return Effect.tapError(
        // A submitted save must finish after page close so the global cache
        // merges the response; the global signal still cancels on teardown.
        Effect.uninterruptible(
          Effect.gen({ self: this }, function* () {
            yield* this.deps.notes.saveNoteEffect(
              this.deps.noteId,
              submission.draft,
            );
            const stillCurrent = this.plugins.draft.completeSubmission(
              submission,
              { clearForm: !signal.aborted },
            );
            if (!signal.aborted && stillCurrent) {
              this.setState({ isDone: true });
            }
            // The server saved the note, so the save error is resolved also after the page closed.
            yield* Effect.tryPromise({
              try: () => this.deps.services.errorCapture.resolve("notes:save"),
              catch: (error) => error,
            });
          }),
        ),
        (failure) =>
          !signal.aborted && isReportableApiFailure(failure)
            ? Effect.tryPromise({
                try: () =>
                  this.deps.services.errorCapture.capture({
                    level: "error",
                    key: "notes:save",
                    title: "The note could not be saved",
                    message:
                      failure instanceof Error
                        ? failure.message
                        : String(failure),
                    source: "frontend",
                  }),
                catch: (error) => error,
              })
            : Effect.void,
      );
    });
  }

  cancel(): void {
    this.plugins.draft.discard();
    this.setState({ isDone: true });
  }
}
