import { Alert, AlertDescription } from "../../core/ui/shadcn/alert.js";
import { CircleXIcon, StickyNoteIcon } from "lucide-react";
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
import { Skeleton } from "../../core/ui/shadcn/skeleton.js";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../core/ui/shadcn/empty.js";
import { Page } from "../../core/ui/core/page.js";
import { PageHeader } from "../../core/ui/core/page-header.js";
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
                <h2 className="mb-3 text-lg leading-(--leading-section-title) font-semibold">
                  Add a note
                </h2>
              </div>
              <NoteFormFields
                draft={logic.plugins.draft}
                fieldErrors={state.createFieldErrors}
                disabled={creating}
              />
              {state.createError && !state.createFieldErrors && (
                <Alert variant="destructive">
                  <CircleXIcon aria-hidden="true" />
                  <AlertDescription>{state.createError}</AlertDescription>
                </Alert>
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
      {state.loadError && (
        <Alert variant="destructive">
          <CircleXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-col gap-2">
            {state.loadError}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => void logic.load()}>
                Try again
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      {state.removeError && (
        <Alert variant="destructive">
          <CircleXIcon aria-hidden="true" />
          <AlertDescription>{state.removeError}</AlertDescription>
        </Alert>
      )}
      {state.loadState === "success" && state.notes.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <StickyNoteIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>You have no notes yet.</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}

      {state.notes.length > 0 && (
        <Card>
          <CardContent>
            <ItemGroup aria-label="Your notes">
              {state.notes.map((note, index) => (
                <Fragment key={note.id}>
                  {index > 0 && <ItemSeparator />}
                  <Item size="xs" className="border-0 px-0" render={<li />}>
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
