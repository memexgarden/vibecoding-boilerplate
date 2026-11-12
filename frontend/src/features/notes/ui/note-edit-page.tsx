import { Alert, AlertDescription } from "../../core/ui/shadcn/alert.js";
import { CircleXIcon } from "lucide-react";
import { useMemo } from "react";
import { Navigate, useParams } from "react-router";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import {
  useAuthEvents,
  useSignedInUser,
} from "../../core/ui/signed-in-user.js";
import { useLogic } from "../../core/logic/use-logic.js";
import { Card, CardContent } from "../../core/ui/shadcn/card.js";
import { Link } from "react-router";
import { Button } from "../../core/ui/shadcn/button.js";
import { Field, FieldGroup } from "../../core/ui/shadcn/field.js";
import { Spinner } from "../../core/ui/shadcn/spinner.js";
import { Page } from "../../core/ui/components/layout.js";
import { PageHeader } from "../../core/ui/components/page-header.js";
import { NoteEditLogic } from "./note-edit-logic.js";
import { NoteFormFields } from "./note-form-fields.js";

export function NoteEditPage() {
  const app = useFrontendApp();
  const user = useSignedInUser();
  const authEvents = useAuthEvents();
  const { noteId = "" } = useParams();
  const deps = useMemo(
    () => ({
      storage: app.storage,
      services: app.services,
      api: { notes: app.api.notes },
      userId: user.id,
      authEvents,
      noteId,
    }),
    [app, user.id, authEvents, noteId],
  );
  const { logic, state } = useLogic({ LogicClass: NoteEditLogic, deps });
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
      <Page>
        <PageHeader title="Unable to open the note" />
        <Alert variant="destructive">
          <CircleXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-col gap-2">
            {state.loadError}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                nativeButton={false}
                render={({ role: _role, ...props }) => (
                  <Link {...props} to="/notes" />
                )}
              >
                Go to your notes
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader title="Edit note" />
      <Card>
        <CardContent className="flex flex-col gap-3">
          <form
            aria-label="Edit note"
            onSubmit={(event) => {
              event.preventDefault();
              void logic.save();
            }}
          >
            <FieldGroup>
              <NoteFormFields
                draft={logic.plugins.draft}
                fieldErrors={state.saveFieldErrors}
                disabled={saving}
              />
              {state.saveError && !state.saveFieldErrors && (
                <Alert variant="destructive">
                  <CircleXIcon aria-hidden="true" />
                  <AlertDescription>{state.saveError}</AlertDescription>
                </Alert>
              )}
              <Field orientation="horizontal">
                <Button
                  type="submit"
                  aria-busy={saving || undefined}
                  disabled={saving}
                >
                  {saving && <Spinner aria-hidden="true" />}
                  {saving ? "Saving…" : "Save"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => logic.cancel()}
                  disabled={saving}
                >
                  Cancel
                </Button>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </Page>
  );
}
