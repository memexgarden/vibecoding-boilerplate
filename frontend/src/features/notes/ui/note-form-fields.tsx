import type { TaskFieldErrors } from "@app/common/features/core/logic/logic";
import { useLogicInstance } from "../../core/logic/use-logic.js";
import { TextArea, TextInput } from "../../core/ui/components/field.js";
import { Notice } from "../../core/ui/components/text.js";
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

  return (
    <>
      {state.isRestored && <Notice>Your unsaved text is back.</Notice>}
      <TextInput
        label="Title"
        required
        value={state.title}
        onChange={(title) => draft.setTitle(title)}
        error={fieldErrors?.title}
        disabled={disabled}
      />
      <TextArea
        label="Note"
        value={state.body}
        onChange={(body) => draft.setBody(body)}
        error={fieldErrors?.body}
        disabled={disabled}
      />
    </>
  );
}
