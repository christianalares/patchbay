import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { OwnerInput } from "./owner-input";

const schema = inputValidators.restore.form;
type InputValue = typeof schema._input;
export function RecoveryReviewForm({
  id,
  confirmation,
  pending,
  error,
  defaults,
  catalog = false,
  onSubmit,
}: {
  id: string;
  confirmation: string;
  pending: boolean;
  error: string | undefined;
  defaults: InputValue;
  catalog?: boolean;
  onSubmit: (input: InputValue) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: schema },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <form
      id={id}
      className="space-y-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void form.handleSubmit();
        }
      }}
    >
      {catalog && (
        <>
          <p className="text-sm text-muted-foreground">
            Compare the exact source and key fingerprints with an independent
            trusted source. Enter any higher sequence and provider revision
            floors known since the export. Retained floors cannot be lowered.
          </p>
          <form.Field name="minimumSequence">
            {(field) => {
              return (
                <Field>
                  <FieldLabel htmlFor={`${id}-sequence`}>
                    Minimum catalog sequence
                  </FieldLabel>
                  <Input
                    id={`${id}-sequence`}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={`${id}-sequence-error`}
                    type="number"
                    min={0}
                    value={field.state.value}
                    disabled={pending}
                    onChange={(event) => {
                      return field.handleChange(Number(event.target.value));
                    }}
                    onBlur={field.handleBlur}
                  />
                  <FieldError
                    id={`${id}-sequence-error`}
                    errors={field.state.meta.errors}
                  />
                </Field>
              );
            }}
          </form.Field>
          <form.Field name="providerFloors">
            {(field) => {
              return (
                <Field>
                  <FieldLabel htmlFor={`${id}-floors`}>
                    Provider revision floors (JSON)
                  </FieldLabel>
                  <Textarea
                    id={`${id}-floors`}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={`${id}-floors-error`}
                    value={field.state.value}
                    disabled={pending}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                  />
                  <FieldError
                    id={`${id}-floors-error`}
                    errors={field.state.meta.errors}
                  />
                </Field>
              );
            }}
          </form.Field>
        </>
      )}
      <form.Field name="currentPassword">
        {(field) => {
          return (
            <OwnerInput
              id={`${id}-password`}
              label="Current Owner password"
              type="password"
              autoComplete="current-password"
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              errors={field.state.meta.errors}
              pending={pending}
            />
          );
        }}
      </form.Field>
      <form.Field name="confirm">
        {(field) => {
          return (
            <Field>
              <div className="flex items-start gap-3">
                <Checkbox
                  id={`${id}-confirm`}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby={`${id}-confirm-error`}
                  checked={field.state.value}
                  disabled={pending}
                  onCheckedChange={field.handleChange}
                  onBlur={field.handleBlur}
                />
                <FieldLabel htmlFor={`${id}-confirm`}>
                  {confirmation}
                </FieldLabel>
              </div>
              <FieldError
                id={`${id}-confirm-error`}
                errors={field.state.meta.errors}
              />
            </Field>
          );
        }}
      </form.Field>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
