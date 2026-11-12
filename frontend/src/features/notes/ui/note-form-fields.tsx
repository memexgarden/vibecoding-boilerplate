import { Alert, AlertDescription } from "../../core/ui/shadcn/alert.js";
import { InfoIcon } from "lucide-react";
import type { TaskFieldErrors } from "@app/common/features/core/logic/logic";
import { useId } from "react";
import { useLogicInstance } from "../../core/logic/use-logic.js";
import { Field, FieldError, FieldLabel } from "../../core/ui/shadcn/field.js";
import { Input } from "../../core/ui/shadcn/input.js";
import { Textarea } from "../../core/ui/shadcn/textarea.js";
import type { NoteDraftPlugin } from "./note-draft-plugin.js";

interface NoteFormFieldsProps {
  /** The draft that holds the fields. The form's Logic owns it. */
  draft: NoteDraftPlugin;
  fieldErrors: TaskFieldErrors | null;
  disabled: boolean;
}

export function NoteFormFields({
  draft,
  fieldErrors,
  disabled,
}: NoteFormFieldsProps) {
  const state = useLogicInstance(draft);
  const fieldId = useId();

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
      <Field data-invalid={Boolean(fieldErrors?.title)}>
        <FieldLabel htmlFor={`${fieldId}-title`}>Title</FieldLabel>
        <Input
          id={`${fieldId}-title`}
          required
          value={state.title}
          onChange={(event) => draft.setTitle(event.target.value)}
          aria-invalid={Boolean(fieldErrors?.title)}
          aria-describedby={
            fieldErrors?.title ? `${fieldId}-title-error` : undefined
          }
          disabled={disabled}
        />
        <FieldError id={`${fieldId}-title-error`}>
          {fieldErrors?.title}
        </FieldError>
      </Field>
      <Field data-invalid={Boolean(fieldErrors?.body)}>
        <FieldLabel htmlFor={`${fieldId}-body`}>Note</FieldLabel>
        <Textarea
          id={`${fieldId}-body`}
          rows={3}
          value={state.body}
          onChange={(event) => draft.setBody(event.target.value)}
          aria-invalid={Boolean(fieldErrors?.body)}
          aria-describedby={
            fieldErrors?.body ? `${fieldId}-body-error` : undefined
          }
          disabled={disabled}
        />
        <FieldError id={`${fieldId}-body-error`}>
          {fieldErrors?.body}
        </FieldError>
      </Field>
    </>
  );
}
