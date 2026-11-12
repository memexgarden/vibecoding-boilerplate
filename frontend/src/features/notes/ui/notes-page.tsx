import { Fragment, useMemo } from "react";
import { Link } from "react-router";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import {
  useAuthEvents,
  useSignedInUser,
} from "../../core/ui/signed-in-user.js";
import { useLogic } from "../../core/logic/use-logic.js";
import { Button } from "../../core/ui/shadcn/button.js";
import { Card, CardContent } from "../../core/ui/shadcn/card.js";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
} from "../../core/ui/shadcn/item.js";
import { Field, FieldGroup } from "../../core/ui/shadcn/field.js";
import { Spinner } from "../../core/ui/shadcn/spinner.js";
import { Page } from "../../core/ui/components/layout.js";
import { Loading } from "../../core/ui/components/loading.js";
import {
  PageHeader,
  SectionHeader,
} from "../../core/ui/components/page-header.js";
import { EmptyState, Notice } from "../../core/ui/components/text.js";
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

      <Card>
        <CardContent>
          <form
            aria-labelledby="add-note-heading"
            onSubmit={(event) => {
              event.preventDefault();
              void logic.create();
            }}
          >
            <FieldGroup>
              <div id="add-note-heading">
                <SectionHeader title="Add a note" />
              </div>
              <NoteFormFields
                draft={logic.plugins.draft}
                fieldErrors={state.createFieldErrors}
                disabled={creating}
              />
              {state.createError && !state.createFieldErrors && (
                <Notice tone="error">{state.createError}</Notice>
              )}
              <Field orientation="horizontal">
                <Button
                  type="submit"
                  aria-busy={creating || undefined}
                  disabled={creating}
                >
                  {creating && <Spinner aria-hidden="true" />}
                  {creating ? "Adding…" : "Add note"}
                </Button>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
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
          <CardContent>
            <ItemGroup aria-label="Your notes">
              {state.notes.map((note, index) => (
                <Fragment key={note.id}>
                  {index > 0 && <ItemSeparator />}
                  <Item render={<li />}>
                    <ItemContent className="min-w-0">
                      <ItemTitle className="max-w-full line-clamp-none wrap-anywhere">
                        {note.title}
                      </ItemTitle>
                      <ItemDescription className="line-clamp-none whitespace-pre-wrap wrap-anywhere">
                        {note.body}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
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
                    </ItemActions>
                  </Item>
                </Fragment>
              ))}
            </ItemGroup>
          </CardContent>
        </Card>
      )}
    </Page>
  );
}
