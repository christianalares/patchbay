import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldError, FieldLabel } from "../ui/field";

const validator = inputValidators.toolPolicies.write;
export function ToolRulesForm({
  id,
  defaults,
  available,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  defaults: typeof validator._input;
  available: boolean;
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
      {(["selected", "blocked"] as const).map((name) => {
        return (
          <form.Field key={name} name={name}>
            {(field) => {
              return (
                <Field data-invalid={field.state.meta.errors.length > 0}>
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id={`${id}-${name}`}
                      checked={field.state.value ?? false}
                      disabled={pending || (name === "selected" && !available)}
                      onCheckedChange={field.handleChange}
                      onBlur={field.handleBlur}
                      aria-invalid={field.state.meta.errors.length > 0}
                      aria-describedby={`${id}-help ${id}-${name}-error`}
                    />
                    <FieldLabel htmlFor={`${id}-${name}`}>
                      {name === "selected" ? "Select / allow" : "Block"}
                    </FieldLabel>
                  </div>
                  <FieldError
                    id={`${id}-${name}-error`}
                    errors={field.state.meta.errors}
                  />
                </Field>
              );
            }}
          </form.Field>
        );
      })}
      <p id={`${id}-help`} className="text-sm text-muted-foreground">
        Selection applies to this definition in Selected tools. A block denies
        in every mode. Selection cannot bypass Read-only.
      </p>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save tool rules"}
      </Button>
    </form>
  );
}
