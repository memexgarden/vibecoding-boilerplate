import { useMemo } from "react";
import { Link } from "react-router";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import {
  useAuthEvents,
  useSignedInUser,
} from "../../core/ui/signed-in-user.js";
import { useLogic } from "../../core/logic/use-logic.js";
import { Button } from "../../core/ui/shadcn/button.js";
import { Card, List, ListItem } from "../../core/ui/components/card.js";
import { Form, FormActions } from "../../core/ui/components/form.js";
import { Page } from "../../core/ui/components/layout.js";
import { Loading } from "../../core/ui/components/loading.js";
import { PageHeader } from "../../core/ui/components/page-header.js";
import { EmptyState, Notice, Text } from "../../core/ui/components/text.js";
import { NoteFormFields } from "./note-form-fields.js";
import { NotesLogic } from "./notes-logic.js";

export function NotesPage() {
  const app = useFrontendApp();
  const user = useSignedInUser();
  const authEvents = useAuthEvents();
  const deps = useMemo(
    () => ({
      storage: app.storage,
      services: app.services,
      api: { notes: app.api.notes },
      userId: user.id,
      authEvents,
    }),
    [app, user.id, authEvents],
  );
  const { logic, state } = useLogic({ LogicClass: NotesLogic, deps });
  const loading =
    state.loadState === "pristine" || state.loadState === "running";
  const creating = state.createState === "running";
  const removing = state.removeState === "running";

  return (
    <Page>
      <PageHeader title="Notes" />

      <Card stack>
        <Form
          title="Add a note"
          onSubmit={() => {
            void logic.create();
          }}
        >
          <NoteFormFields
            draft={logic.plugins.draft}
            fieldErrors={state.createFieldErrors}
            disabled={creating}
          />
          {state.createError && !state.createFieldErrors && (
            <Notice tone="error">{state.createError}</Notice>
          )}
          <FormActions
            submitLabel="Add note"
            busyLabel="Adding…"
            busy={creating}
          />
        </Form>
      </Card>

      {loading && <Loading label="Loading your notes…" />}
      {state.loadError && (
        <Notice
          tone="error"
          actions={
            <Button variant="outline" onClick={() => void logic.load()}>
              Try again
            </Button>
          }
        >
          {state.loadError}
        </Notice>
      )}
      {state.removeError && <Notice tone="error">{state.removeError}</Notice>}
      {state.loadState === "success" && state.notes.length === 0 && (
        <EmptyState variant="block" icon="notes">
          You have no notes yet.
        </EmptyState>
      )}

      {state.notes.length > 0 && (
        <Card>
          <List label="Your notes">
            {state.notes.map((note) => (
              <ListItem
                key={note.id}
                title={note.title}
                actions={
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      nativeButton={false}
                      render={({ role: _role, ...props }) => (
                        <Link {...props} to={`/notes/${note.id}`} />
                      )}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={removing}
                      onClick={() => void logic.remove(note.id)}
                    >
                      Delete
                    </Button>
                  </>
                }
              >
                <Text preserveLines>{note.body}</Text>
              </ListItem>
            ))}
          </List>
        </Card>
      )}
    </Page>
  );
}
