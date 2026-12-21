import { Alert, AlertDescription } from "../../core/ui/coss/alert.js";
import { InfoIcon } from "lucide-react";
import { useLogicState } from "@app/common/features/core/logic/use-logic-state";
import { Field, FieldError, FieldLabel } from "../../core/ui/coss/field.js";
import { Input } from "../../core/ui/coss/input.js";
import { Textarea } from "../../core/ui/coss/textarea.js";
import type { NoteDraftPlugin } from "./note-draft-plugin.js";

interface NoteFormFieldsProps {
  /** The draft that holds the fields. The form's Logic owns it. */
  draft: NoteDraftPlugin;
  disabled: boolean;
}

export function NoteFormFields({ draft, disabled }: NoteFormFieldsProps) {
  const state = useLogicState(draft);

  return (
    <>
      {state.isRestored && (
        <output>
          <Alert role="presentation">
            <InfoIcon aria-hidden="true" />
            <AlertDescription>Your unsaved text is back.</AlertDescription>
          </Alert>
        </output>
      )}
      <Field name="title">
        <FieldLabel>Title</FieldLabel>
        <Input
          required
          value={state.title}
          onChange={(event) => draft.setTitle(event.target.value)}
          disabled={disabled}
        />
        <FieldError />
      </Field>
      <Field name="body">
        <FieldLabel>Note</FieldLabel>
        <Textarea
          rows={3}
          value={state.body}
          onChange={(event) => draft.setBody(event.target.value)}
          disabled={disabled}
        />
        <FieldError />
      </Field>
    </>
  );
}
