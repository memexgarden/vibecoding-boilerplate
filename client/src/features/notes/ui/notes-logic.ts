import { Effect } from "effect";
import { derived } from "@app/common/features/core/logic/derived";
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

interface MissingNoteError {
  noteId: string;
  error: string;
}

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

  /**
   * The delete errors of notes that are not in the list, so no row can show
   * them: a failed delete puts its note back, but a note that the backend no
   * longer has stays away.
   */
  readonly missingNoteErrors = derived({
    sources: [this.plugins.saves, this.deps.notes],
    compute: (saves, notes): readonly MissingNoteError[] =>
      Object.entries(saves.errorsByKey)
        .filter(([noteId]) => !notes.notes?.some(({ id }) => id === noteId))
        .map(([noteId, error]) => ({ noteId, error })),
    // A new array with the same entries is no change.
    equals: (previous, next) =>
      previous.length === next.length &&
      previous.every(
        (entry, index) =>
          entry.noteId === next[index]?.noteId &&
          entry.error === next[index]?.error,
      ),
  });

  protected override async onInitialize(): Promise<void> {
    this.registerCleanup(this.deps.notes.holdNotes());
    await this.deps.notes.ensureNotes();
  }

  create(): Promise<void> {
    return this.executeTask("create", () => {
      // A submitted create must update the global cache even after page cleanup.
      return Effect.uninterruptible(
        this.plugins.draft
          .submit({
            signal: this.signal,
            write: (draft) => this.deps.notes.createNoteEffect(draft),
          })
          .pipe(Effect.asVoid),
      );
    });
  }

  /** Delete a note, and the unsaved changes to it in browser storage. */
  remove(noteId: string): Promise<boolean> {
    return this.plugins.saves.save(noteId, () =>
      Effect.gen({ self: this }, function* () {
        yield* this.deps.notes.removeNoteEffect(noteId);
        // oxlint-disable-next-line architecture/logic-signal -- A deleted note cannot keep its draft after page cleanup.
        this.deps.storage.notesDrafts.remove({
          userId: this.deps.userId,
          noteId,
        });
      }),
    );
  }
}
