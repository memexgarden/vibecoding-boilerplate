import { Fieldset, FieldsetLegend } from "../../core/ui/coss/fieldset.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../core/ui/coss/alert.js";
import {
  InfoIcon,
  TriangleAlertIcon,
  CircleCheckIcon,
  CircleXIcon,
  StickyNoteIcon,
} from "lucide-react";
import { Spinner } from "../../core/ui/coss/spinner.js";
import { Skeleton } from "../../core/ui/coss/skeleton.js";
import {
  Card,
  CardPanel,
  CardHeader,
  CardTitle,
} from "../../core/ui/coss/card.js";
import { Field, FieldDescription } from "../../core/ui/coss/field.js";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../core/ui/coss/empty.js";
import { Badge } from "../../core/ui/coss/badge.js";
import { Button } from "../../core/ui/coss/button.js";
import { Link } from "react-router";
import { useLogic } from "../../core/logic/use-logic.js";
import {
  BadgeExamples,
  ButtonExamples,
  TabsExamples,
} from "./control-examples.js";
import { ComponentLibraryLogic } from "./component-library-logic.js";
import { FieldExamples, FormExamples } from "./form-examples.js";
import { ContainerExamples } from "./container-examples.js";
import { OverlayExamples } from "./overlay-examples.js";
import { IconExamples } from "./icon-examples.js";

const DEPS = { storage: {}, services: {}, api: {} };

export function ComponentLibraryPage() {
  const { logic, state } = useLogic({
    LogicClass: ComponentLibraryLogic,
    deps: DEPS,
  });

  return (
    <div
      data-slot="page"
      className="mx-auto flex w-full min-w-0 max-w-(--width-page) flex-col gap-4 px-4 pt-6 pb-8 in-data-[slot=sidebar-inset]:max-w-(--width-content) in-data-[slot=sidebar-inset]:px-3 in-data-[slot=sidebar-inset]:pt-0 md:in-data-[slot=sidebar-inset]:px-8"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl leading-(--leading-page-title) font-semibold text-balance">
            Component library
          </h1>
          <p className="mt-1 text-muted-foreground">
            The shared components of the app. A page composes these, and has no
            styles of its own.
          </p>
        </div>
      </header>

      <section aria-label="Page layout">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Page layout</h2>
            </CardTitle>
          </CardHeader>
          <CardPanel>
            <p>
              Pages use plain markup for width, padding, and spacing. Each page
              supplies its heading and subtitle above the content and imports
              coss parts directly.
            </p>
          </CardPanel>
        </Card>
      </section>

      <ButtonExamples />

      <section aria-label="Badge, Alert, Empty, Spinner, Skeleton, Typography">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Badge, Alert, Empty, Spinner, Skeleton, Typography</h2>
            </CardTitle>
          </CardHeader>
          <CardPanel className="flex flex-col gap-3">
            <BadgeExamples />
            <output>
              <Alert role="presentation" variant="info">
                <InfoIcon aria-hidden="true" />
                <AlertTitle>{"Info"}</AlertTitle>
                <AlertDescription>
                  A fact the person should know.
                </AlertDescription>
              </Alert>
            </output>
            <output>
              <Alert role="presentation" variant="warning">
                <TriangleAlertIcon aria-hidden="true" />
                <AlertDescription>
                  A fact that can change what they do.
                </AlertDescription>
              </Alert>
            </output>
            <output>
              <Alert role="presentation" variant="success">
                <CircleCheckIcon aria-hidden="true" />
                <AlertDescription>An action finished.</AlertDescription>
              </Alert>
            </output>
            <Alert variant="error">
              <CircleXIcon aria-hidden="true" />
              <AlertDescription>An action failed.</AlertDescription>
            </Alert>
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <StickyNoteIcon aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No notes yet.</EmptyTitle>
                <EmptyDescription>
                  A description under a title.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" render={<Link to="/notes" />}>
                  Create note
                </Button>
              </EmptyContent>
            </Empty>
            <output className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner aria-hidden="true" />
              {"Loading the notes…"}
            </output>
            <output
              aria-label="Loading the summary"
              className="grid w-full gap-2"
            >
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-full" />
            </output>
            <p className="text-sm text-muted-foreground">
              Written on 3 November
            </p>
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Recent notes
            </p>
          </CardPanel>
        </Card>
      </section>

      <TabsExamples
        filter={state.filter}
        onFilterChange={(filter) => logic.chooseFilter(filter)}
      />

      <FieldExamples logic={logic} />
      <FormExamples logic={logic} />

      <ContainerExamples />
      <OverlayExamples logic={logic} />

      <section aria-label="Settings fields">
        <Card>
          <CardPanel className="flex flex-col gap-3">
            <Fieldset className="flex flex-col gap-3">
              <FieldsetLegend>
                <h2>Notifications</h2>
              </FieldsetLegend>
              <p className="text-sm text-muted-foreground">
                How the app reaches you.
              </p>
              <Field className="flex-row items-center">
                <div className="flex flex-col gap-2">
                  <span className="font-medium">Email summary</span>
                  <FieldDescription>One email each week.</FieldDescription>
                </div>
                <Badge variant="outline">On</Badge>
              </Field>
              <Field className="flex-row items-center">
                <div className="flex flex-col gap-2">
                  <span className="font-medium">Text messages</span>
                </div>
                <Badge variant="secondary">Off</Badge>
              </Field>
            </Fieldset>
          </CardPanel>
        </Card>
      </section>

      <IconExamples />
    </div>
  );
}
