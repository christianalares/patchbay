import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";

const validator = inputValidators.accessGroups.grant;
export const accessModeLabels = {
  all: "All tools",
  selected: "Selected tools",
  "read-only": "Read-only",
};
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
              <p id={`${id}-mode-label`} className="text-sm font-medium">
                Access mode
              </p>
              <RadioGroup
                value={field.state.value}
                disabled={pending}
                onValueChange={(value) => {
                  const parsed = validator.shape.mode.safeParse(value);
                  if (parsed.success) {
                    field.handleChange(parsed.data);
                  }
                }}
                onBlur={field.handleBlur}
                aria-labelledby={`${id}-mode-label`}
                aria-invalid={field.state.meta.errors.length > 0}
                aria-describedby={`${id}-help ${id}-error`}
                className="grid gap-3 sm:grid-cols-3"
              >
                {Object.entries(accessModeLabels).map(([value, label]) => {
                  return (
                    <Field
                      key={value}
                      orientation="horizontal"
                      className="rounded-md border p-3"
                    >
                      <RadioGroupItem
                        id={`${id}-mode-${value}`}
                        value={value}
                      />
                      <FieldLabel htmlFor={`${id}-mode-${value}`}>
                        {label}
                      </FieldLabel>
                    </Field>
                  );
                })}
              </RadioGroup>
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
