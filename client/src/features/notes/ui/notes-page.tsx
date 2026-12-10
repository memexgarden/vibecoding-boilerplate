import {
  Alert,
  AlertAction,
  AlertDescription,
} from "../../core/ui/coss/alert.js";
import { CircleXIcon, StickyNoteIcon } from "lucide-react";
import { Link } from "react-router";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import {
  useGlobalPlugin,
  useGlobalReader,
} from "../../core/ui/global-logic-provider.js";
import { useSignedInUser } from "../../core/ui/signed-in-user.js";
import { useLogic } from "../../core/logic/use-logic.js";
import { useLogicState } from "../../core/logic/use-logic-state.js";
import { Button } from "../../core/ui/coss/button.js";
import {
  Card,
  CardPanel,
  CardHeader,
  CardTitle,
} from "../../core/ui/coss/card.js";
import { Form } from "../../core/ui/coss/form.js";
import { Spinner } from "../../core/ui/coss/spinner.js";
import { Skeleton } from "../../core/ui/coss/skeleton.js";
import { MessagePanel } from "../../core/ui/registry/message-panel/message-panel.js";
import { NoteFormFields } from "./note-form-fields.js";
import { NotesLogic } from "./notes-logic.js";

export function NotesPage() {
  const app = useFrontendApp();
  const user = useSignedInUser();
  const { events: authEvents } = useGlobalReader("auth");
  const notesReader = useGlobalReader("notes");
  const { state: notesState } = useGlobalPlugin("notes");
  const { logic, state } = useLogic({
    LogicClass: NotesLogic,
    deps: {
      storage: app.storage,
      services: app.services,
      api: app.api,
      userId: user.id,
      authEvents,
      notes: notesReader,
    },
  });
  const saves = useLogicState(logic.plugins.saves);
  const notes = notesState.notes;
  const loading = notes === null && notesState.loadNotesState !== "error";
  const creating = state.createState === "running";

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1>Notes</h1>
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 id="add-note-heading">Add a note</h2>
          </CardTitle>
        </CardHeader>
        <CardPanel>
          <Form
            errors={state.createFieldErrors ?? {}}
            className="flex w-full flex-col gap-4"
            aria-labelledby="add-note-heading"
            onSubmit={(event) => {
              event.preventDefault();
              void logic.create();
            }}
          >
            <NoteFormFields draft={logic.plugins.draft} disabled={creating} />
            {state.createError && !state.createFieldErrors && (
              <Alert variant="error">
                <CircleXIcon aria-hidden="true" />
                <AlertDescription>{state.createError}</AlertDescription>
              </Alert>
            )}
            <Button type="submit" aria-label="Add note" loading={creating}>
              Add note
            </Button>
          </Form>
        </CardPanel>
      </Card>

      {loading && (
        <output
          className="flex flex-col gap-3"
          aria-label="Loading your notes…"
        >
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner aria-hidden="true" />
            Loading your notes…
          </span>
          <Skeleton className="h-16 w-full" aria-hidden="true" />
          <Skeleton className="h-16 w-full" aria-hidden="true" />
          <Skeleton className="h-16 w-full" aria-hidden="true" />
        </output>
      )}
      {notesState.loadNotesError && (
        <Alert variant="error">
          <CircleXIcon aria-hidden="true" />
          <AlertDescription>{notesState.loadNotesError}</AlertDescription>
          <AlertAction>
            <Button
              variant="outline"
              onClick={() => void notesReader.ensureNotes()}
            >
              Try again
            </Button>
          </AlertAction>
        </Alert>
      )}
      {/* A failed delete puts its note back, and the row shows the error.
          A note that the backend no longer has stays away, so its error
          shows here. */}
      {Object.entries(saves.errorsByKey)
        .filter(([noteId]) => !notes?.some((note) => note.id === noteId))
        .map(([noteId, error]) => (
          <Alert key={noteId} variant="error">
            <CircleXIcon aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ))}
      {notes !== null && (
        <Card>
          <CardPanel>
            {notes.length === 0 && (
              <MessagePanel
                icon={<StickyNoteIcon aria-hidden="true" />}
                title="You have no notes yet."
              />
            )}

            {notes.length > 0 && (
              <ul className="divide-y" aria-label="Your notes">
                {notes.map((note) => (
                  <li
                    key={note.id}
                    className="flex flex-wrap items-center gap-3 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium wrap-anywhere">
                        {note.title}
                      </div>
                      <p className="text-sm text-muted-foreground whitespace-pre-wrap wrap-anywhere">
                        {note.body}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      render={<Link to={`/notes/${note.id}`} />}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      aria-label="Delete"
                      loading={Boolean(saves.pendingByKey[note.id])}
                      onClick={() => void logic.remove(note.id)}
                    >
                      Delete
                    </Button>
                    {saves.errorsByKey[note.id] && (
                      <p
                        role="alert"
                        className="basis-full text-xs text-destructive-foreground"
                      >
                        {saves.errorsByKey[note.id]}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardPanel>
        </Card>
      )}
    </>
  );
}
