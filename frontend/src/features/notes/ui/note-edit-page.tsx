import { useMemo } from "react";
import { Navigate, useParams } from "react-router";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import {
  useAuthEvents,
  useSignedInUser,
} from "../../core/ui/signed-in-user.js";
import { useLogic } from "../../core/logic/use-logic.js";
import { Card } from "../../core/ui/components/card.js";
import { Link } from "react-router";
import { Button } from "../../core/ui/shadcn/button.js";
import { Form, FormActions } from "../../core/ui/components/form.js";
import { Page } from "../../core/ui/components/layout.js";
import { Loading } from "../../core/ui/components/loading.js";
import { PageHeader } from "../../core/ui/components/page-header.js";
import { Notice } from "../../core/ui/components/text.js";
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
    return <Loading label="Loading the note…" />;
  }
  if (state.loadState === "error") {
    return (
      <Page>
        <PageHeader title="Unable to open the note" />
        <Notice
          tone="error"
          actions={
            <Button
              variant="outline"
              nativeButton={false}
              render={({ role: _role, ...props }) => (
                <Link {...props} to="/notes" />
              )}
            >
              Go to your notes
            </Button>
          }
        >
          {state.loadError}
        </Notice>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader title="Edit note" />
      <Card>
        <Form
          label="Edit note"
          onSubmit={() => {
            void logic.save();
          }}
        >
          <NoteFormFields
            draft={logic.plugins.draft}
            fieldErrors={state.saveFieldErrors}
            disabled={saving}
          />
          {state.saveError && !state.saveFieldErrors && (
            <Notice tone="error">{state.saveError}</Notice>
          )}
          <FormActions
            submitLabel="Save"
            busyLabel="Saving…"
            busy={saving}
            onCancel={() => logic.cancel()}
          />
        </Form>
      </Card>
    </Page>
  );
}
