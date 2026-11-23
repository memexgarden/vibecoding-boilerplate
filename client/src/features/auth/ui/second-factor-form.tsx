import { CircleX } from "lucide-react";
import { useId } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../core/ui/coss/alert.js";
import { Button } from "../../core/ui/coss/button.js";
import { Checkbox } from "../../core/ui/coss/checkbox.js";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "../../core/ui/coss/field.js";
import { Form } from "../../core/ui/coss/form.js";
import { Input } from "../../core/ui/coss/input.js";
import { Label } from "../../core/ui/coss/label.js";
import { OTPField, OTPFieldInput } from "../../core/ui/coss/otp-field.js";
import { useGlobalPlugin } from "../../core/ui/global-logic-provider.js";

const CODE_LENGTH = 6;
const CODE_SLOT_KEYS = Array.from(
  { length: CODE_LENGTH },
  (_, index) => `code-slot-${index}`,
);

/** Six boxes for the code of an authenticator app. Put it in a `Field`. */
export function AppCodeInput({
  value,
  disabled,
  onChange,
  onComplete,
}: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  onComplete?: () => void;
}) {
  return (
    <OTPField
      length={CODE_LENGTH}
      validationType="numeric"
      autoComplete="one-time-code"
      disabled={disabled}
      value={value}
      onValueChange={(next) => onChange(next)}
      onValueComplete={onComplete ? () => onComplete() : undefined}
    >
      {CODE_SLOT_KEYS.map((slotKey, index) => (
        <OTPFieldInput
          key={slotKey}
          aria-label={
            index === 0 ? undefined : `Digit ${index + 1} of ${CODE_LENGTH}`
          }
        />
      ))}
    </OTPField>
  );
}

/** The second step of the sign-in page, for an account with two-factor authentication. */
export function SecondFactorForm() {
  const { logic, state } = useGlobalPlugin("auth");
  const trustId = useId();
  const verifying = state.verifySecondFactorState === "running";
  const backupCode = state.secondFactorMethod === "backupCode";
  return (
    <Form
      className="flex w-full flex-col gap-6"
      noValidate
      errors={state.verifySecondFactorFieldErrors ?? {}}
      onSubmit={(event) => {
        event.preventDefault();
        void logic.verifySecondFactor();
      }}
    >
      {backupCode ? (
        <Field name="code">
          <FieldLabel>{"Backup code"}</FieldLabel>
          <Input
            autoComplete="off"
            spellCheck={false}
            required={true}
            disabled={verifying}
            type="text"
            value={state.secondFactorCode}
            onChange={(event) => logic.setSecondFactorCode(event.target.value)}
          />
          <FieldDescription>
            {"Each backup code signs you in one time."}
          </FieldDescription>
          <FieldError />
        </Field>
      ) : (
        <Field name="code">
          <FieldLabel>{"Code from your authenticator app"}</FieldLabel>
          <AppCodeInput
            value={state.secondFactorCode}
            disabled={verifying}
            onChange={(value) => logic.setSecondFactorCode(value)}
            onComplete={() => void logic.verifySecondFactor()}
          />
          <FieldError />
        </Field>
      )}
      <div className="flex items-start gap-2">
        <Checkbox
          id={trustId}
          checked={state.trustDevice}
          disabled={verifying}
          onCheckedChange={(checked) => logic.setTrustDevice(checked)}
        />
        <div className="flex flex-col gap-1">
          <Label htmlFor={trustId}>{"Trust this browser"}</Label>
          <p className="text-muted-foreground text-xs">
            {
              "For 30 days, a sign-in on this browser asks for no code. Do not use it on a shared computer."
            }
          </p>
        </div>
      </div>
      {state.verifySecondFactorError &&
        !state.verifySecondFactorFieldErrors && (
          <Alert variant="error" role="alert">
            <CircleX aria-hidden="true" />
            <AlertTitle>Sign-in failed</AlertTitle>
            <AlertDescription>{state.verifySecondFactorError}</AlertDescription>
          </Alert>
        )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" loading={verifying}>
          {"Verify"}
        </Button>
        <Button
          type="button"
          disabled={verifying}

          variant="ghost"
          onClick={() =>
            logic.setSecondFactorMethod(backupCode ? "totp" : "backupCode")
          }
        >
          {backupCode ? "Use the app" : "Use a backup code"}
        </Button>
        <Button
          type="button"
          disabled={verifying}

          variant="ghost"
          onClick={() => logic.cancelSecondFactor()}
        >
          {"Back"}
        </Button>
      </div>
    </Form>
  );
}
