import {
  Logic,
  type TaskFieldErrors,
  type TaskState,
} from "@app/common/features/core/logic/logic";
import type { AuthEvents } from "../../auth/types.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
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
  removeState: TaskState;
  removeError: string | null;
}

/**
 * The notes page: the form that creates a note, and the changes to the list.
 * The list is in the global `notes` plugin, and the form's fields are in the
 * `draft` plugin.
 */
export class NotesLogic extends Logic<
  NotesProps,
  NotesState,
  never,
  { draft: NoteDraftPlugin }
> {
  constructor(deps: NotesProps) {
    super({
      deps,
      initialState: {
        createState: "pristine",
        createError: null,
        createFieldErrors: null,
        removeState: "pristine",
        removeError: null,
      },
      plugins: {
        draft: ({ storage, userId, authEvents }) =>
          new NoteDraftPlugin({
            storage,
            authEvents,
            owner: { userId, noteId: null },
          }),
      },
    });
  }

  protected override async onInitialize(): Promise<void> {
    this.registerCleanup(this.deps.notes.holdNotes());
    await this.deps.notes.ensureNotes();
  }

  async create(): Promise<void> {
    await this.executeTask("create", async () => {
      const { title, body } = this.plugins.draft.state;
      await this.deps.notes.createNote({ title, body });
      this.plugins.draft.discard();
    });
  }

  /** Delete a note, and the unsaved changes to it in browser storage. */
  async remove(noteId: string): Promise<void> {
    await this.executeTask("remove", async () => {
      await this.deps.notes.removeNote(noteId);
      // oxlint-disable-next-line architecture/logic-signal -- The server deleted the note, so its draft must go also after the page closed.
      this.deps.storage.notesDrafts.remove({
        userId: this.deps.userId,
        noteId,
      });
    });
  }
}
