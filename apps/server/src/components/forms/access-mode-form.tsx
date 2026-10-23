import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import { Field, FieldError, FieldLabel } from "../ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

const validator = inputValidators.accessGroups.grant.pick({ mode: true });
export const accessModeLabels = {
  all: "All tools",
  selected: "Selected tools",
  "read-only": "Read-only",
};
export function AccessModeForm({
  id,
  mode,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  mode: typeof validator._input.mode;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: typeof validator._input) => void;
}) {
  const form = useForm({
    defaultValues: { mode },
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
              <FieldLabel htmlFor={`${id}-mode`}>Access mode</FieldLabel>
              <Select
                value={field.state.value}
                disabled={pending}
                onValueChange={(value) => {
                  const parsed = validator.shape.mode.safeParse(value);
                  if (parsed.success) {
                    field.handleChange(parsed.data);
                  }
                }}
              >
                <SelectTrigger
                  id={`${id}-mode`}
                  onBlur={field.handleBlur}
                  className="w-full"
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby={`${id}-help ${id}-error`}
                >
                  <SelectValue>
                    {accessModeLabels[field.state.value]}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(accessModeLabels).map(([value, label]) => {
                    return (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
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
