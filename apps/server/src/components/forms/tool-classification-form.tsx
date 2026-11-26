import { useForm } from "@tanstack/react-form";
import { useState } from "react";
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

const validator = inputValidators.toolPolicies.classify;
export function ToolClassificationForm({
  id,
  defaults,
  available,
  pending,
  error,
  onSubmit,
  workspace = false,
}: {
  id: string;
  defaults: typeof validator._input;
  available: boolean;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: typeof validator._input) => void;
  workspace?: boolean;
}) {
  const [initialDefaults] = useState(defaults);
  const form = useForm({
    defaultValues: initialDefaults,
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
        if (!pending && available) {
          void form.handleSubmit();
        }
      }}
    >
      <form.Field name="classification">
        {(field) => {
          return (
            <Field data-invalid={field.state.meta.errors.length > 0}>
              <FieldLabel htmlFor={`${id}-value`}>Reviewed effect</FieldLabel>
              <Select
                value={field.state.value}
                disabled={pending || !available}
                onValueChange={(value) => {
                  const parsed =
                    validator.shape.classification.safeParse(value);
                  if (parsed.success) {
                    field.handleChange(parsed.data);
                  }
                }}
              >
                <SelectTrigger
                  id={`${id}-value`}
                  className="w-full"
                  onBlur={field.handleBlur}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby={`${id}-help ${id}-error`}
                >
                  <SelectValue>
                    {field.state.value === "read-only"
                      ? "Read-only"
                      : field.state.value === "mutating"
                        ? "Writes / changes data"
                        : "Unreviewed"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unknown">Unreviewed</SelectItem>
                  <SelectItem value="read-only">Read-only</SelectItem>
                  <SelectItem value="mutating">
                    Writes / changes data
                  </SelectItem>
                </SelectContent>
              </Select>
              <p id={`${id}-help`} className="text-sm text-muted-foreground">
                Review the full definition, arguments, provider and account
                scope. This classification applies to this Connection/tool
                {workspace
                  ? " across its Member grants."
                  : " across all groups."}{" "}
                Upstream hints and names do not establish trust.
              </p>
              <FieldError id={`${id}-error`} errors={field.state.meta.errors} />
            </Field>
          );
        }}
      </form.Field>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={pending || !available}>
        {pending ? "Saving…" : "Save classification"}
      </Button>
    </form>
  );
}
