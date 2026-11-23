import { CircleAlertIcon, StickyNoteIcon } from "lucide-react";
import { Button } from "../../core/ui/coss/button.js";
import {
  Card,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "../../core/ui/coss/card.js";
import { EmptyState } from "../../core/ui/registry/empty-state/empty-state.js";

export function EmptyStateExamples() {
  return (
    <section aria-label="EmptyState">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>EmptyState</h2>
          </CardTitle>
          <CardDescription>
            An empty, error or not-yet-available state with an optional icon,
            description and actions. Use it instead of composing the Empty parts
            by hand.
          </CardDescription>
        </CardHeader>
        <CardPanel className="grid gap-4 md:grid-cols-2">
          <EmptyState
            icon={<StickyNoteIcon aria-hidden="true" />}
            title="No notes yet"
            description="Start typing above to add your first note."
          />
          <EmptyState
            size="compact"
            icon={<CircleAlertIcon aria-hidden="true" />}
            title="Transcript not loaded"
            description="Could not find the function public.get_content_processing_transcription_progress(p_request_id) in the schema cache"
            actions={<Button>Retry</Button>}
          />
          <EmptyState title="No results" />
          <EmptyState
            size="compact"
            title="Nothing shared yet"
            actions={<Button variant="outline">Share a note</Button>}
          />
        </CardPanel>
      </Card>
    </section>
  );
}
