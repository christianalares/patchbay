import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import { Field, FieldError } from "../ui/field";
import { AccessModeChoices } from "./access-mode-choices";

const validator = inputValidators.accessGroups.grant;
export function AccessModeForm({
  id,
  defaults,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  defaults: typeof validator._input;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: typeof validator._input) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: validator },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <form
      id={id}
      className="space-y-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void form.handleSubmit();
        }
      }}
    >
      <form.Field name="mode">
        {(field) => {
          return (
            <Field data-invalid={field.state.meta.errors.length > 0}>
              <AccessModeChoices
                id={id}
                value={field.state.value}
                pending={pending}
                invalid={field.state.meta.errors.length > 0}
                descriptionId={`${id}-help ${id}-error`}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
              />
              <p id={`${id}-help`} className="text-sm text-muted-foreground">
                All tools includes new and unknown tools. Selected tools
                requires current approval. Read-only requires Owner review.
                Saved rules remain when the mode changes.
              </p>
              <FieldError id={`${id}-error`} errors={field.state.meta.errors} />
            </Field>
          );
        }}
      </form.Field>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save access mode"}
      </Button>
    </form>
  );
}
