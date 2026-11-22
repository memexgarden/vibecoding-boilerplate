import {
  Alert,
  AlertAction,
  AlertDescription,
} from "../../core/ui/coss/alert.js";
import { CircleXIcon } from "lucide-react";
import { Navigate, useParams } from "react-router";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { useGlobalReader } from "../../core/ui/global-logic-provider.js";
import { useSignedInUser } from "../../core/ui/signed-in-user.js";
import { useLogic } from "../../core/logic/use-logic.js";
import { Card, CardPanel } from "../../core/ui/coss/card.js";
import { Link } from "react-router";
import { Button } from "../../core/ui/coss/button.js";
import { Form } from "../../core/ui/coss/form.js";
import { Spinner } from "../../core/ui/coss/spinner.js";
import { NoteEditLogic } from "./note-edit-logic.js";
import { NoteFormFields } from "./note-form-fields.js";

export function NoteEditPage() {
  const app = useFrontendApp();
  const user = useSignedInUser();
  const { events: authEvents } = useGlobalReader("auth");
  const notes = useGlobalReader("notes");
  const { noteId = "" } = useParams();
  const { logic, state } = useLogic({
    LogicClass: NoteEditLogic,
    deps: {
      storage: app.storage,
      services: app.services,
      api: app.api,
      userId: user.id,
      authEvents,
      noteId,
      notes,
    },
  });
  const saving = state.saveState === "running";

  if (state.isDone) {
    return <Navigate to="/notes" replace />;
  }
  if (state.loadState === "pristine" || state.loadState === "running") {
    return (
      <output className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" />
        {"Loading the note…"}
      </output>
    );
  }
  if (state.loadState === "error") {
    return (
      <>
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1>Unable to open the note</h1>
          </div>
        </header>
        <Alert variant="error">
          <CircleXIcon aria-hidden="true" />
          <AlertDescription>{state.loadError}</AlertDescription>
          <AlertAction>
            <Button variant="outline" render={<Link to="/notes" />}>
              Go to your notes
            </Button>
          </AlertAction>
        </Alert>
      </>
    );
  }

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1>Edit note</h1>
        </div>
      </header>
      <Card>
        <CardPanel>
          <Form
            errors={state.saveFieldErrors ?? {}}
            className="flex w-full flex-col gap-4"
            aria-label="Edit note"
            onSubmit={(event) => {
              event.preventDefault();
              void logic.save();
            }}
          >
            <NoteFormFields draft={logic.plugins.draft} disabled={saving} />
            {state.saveError && !state.saveFieldErrors && (
              <Alert variant="error">
                <CircleXIcon aria-hidden="true" />
                <AlertDescription>{state.saveError}</AlertDescription>
              </Alert>
            )}
            <div className="flex gap-2">
              <Button type="submit" aria-label="Save" loading={saving}>
                Save
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => logic.cancel()}
                disabled={saving}
              >
                Cancel
              </Button>
            </div>
          </Form>
        </CardPanel>
      </Card>
    </>
  );
}
