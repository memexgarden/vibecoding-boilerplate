import { Effect } from "effect";
import {
  Logic,
  type TaskFieldErrors,
  type TaskState,
} from "@app/common/features/core/logic/logic";
import type { AuthEvents } from "../../auth/types.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import { KeyedSavesPlugin } from "../../core/logic/keyed-saves-plugin.js";
import { NoteDraftPlugin } from "./note-draft-plugin.js";
import type { NotesReader } from "../types.js";

type NotesProps = FrontendLogicProps<"notesDrafts", never, "notes"> & {
  /** The signed-in user, who owns the drafts in browser storage. */
  userId: string;
  authEvents: AuthEvents;
  notes: NotesReader;
};

interface NotesState {
  createState: TaskState;
  createError: string | null;
  createFieldErrors: TaskFieldErrors | null;
}

/**
 * The notes page: the form that creates a note, and the changes to the list.
 * The list is in the global `notes` plugin, and the form's fields are in the
 * `draft` plugin. The deletes run in the `saves` plugin, by note ID, so a
 * delete of one note does not wait for the delete of another.
 */
export class NotesLogic extends Logic<
  NotesProps,
  NotesState,
  never,
  { draft: NoteDraftPlugin; saves: KeyedSavesPlugin }
> {
  constructor(deps: NotesProps) {
    super({
      deps,
      initialState: {
        createState: "pristine",
        createError: null,
        createFieldErrors: null,
      },
      plugins: {
        draft: ({ storage, userId, authEvents }) =>
          new NoteDraftPlugin({
            storage,
            authEvents,
            owner: { userId, noteId: null },
          }),
        saves: () => new KeyedSavesPlugin(),
      },
    });
  }

  protected override async onInitialize(): Promise<void> {
    this.registerCleanup(this.deps.notes.holdNotes());
    await this.deps.notes.ensureNotes();
  }

  create(): Promise<void> {
    return this.executeTask("create", () => {
      const signal = this.signal;
      const submission = this.plugins.draft.snapshot();
      // A submitted create must finish after page close so the global cache
      // merges the response; the global signal still cancels on teardown.
      return Effect.uninterruptible(
        Effect.gen({ self: this }, function* () {
          yield* this.deps.notes.createNoteEffect(submission.draft);
          this.plugins.draft.completeSubmission(submission, {
            clearForm: !signal.aborted,
          });
        }),
      );
    });
  }

  /** Delete a note, and the unsaved changes to it in browser storage. */
  remove(noteId: string): Promise<boolean> {
    return this.plugins.saves.save(noteId, () =>
      Effect.gen({ self: this }, function* () {
        yield* this.deps.notes.removeNoteEffect(noteId);
        // The server deleted the note, so its draft must go also after the page closed.
        this.deps.storage.notesDrafts.remove({
          userId: this.deps.userId,
          noteId,
        });
      }),
    );
  }
}
