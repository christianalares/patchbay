import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { Textarea } from "../ui/textarea";

const schema = inputValidators.catalog.importLocal.pick({ document: true });
export function CatalogImportForm({
  id,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: typeof schema._input) => void;
}) {
  const form = useForm({
    defaultValues: { document: "" },
    validators: { onSubmit: schema },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <form
      id={id}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void form.handleSubmit();
        }
      }}
    >
      <form.Field name="document">
        {(field) => {
          return (
            <Field data-invalid={field.state.meta.errors.length > 0}>
              <FieldLabel htmlFor={`${id}-document`}>
                Complete Provider Definition JSON
              </FieldLabel>
              <Textarea
                id={`${id}-document`}
                rows={12}
                value={field.state.value}
                disabled={pending}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
                aria-invalid={field.state.meta.errors.length > 0}
                aria-describedby={`${id}-document-error`}
                className="field-sizing-fixed h-52 overflow-auto font-mono text-xs"
              />
              <FieldError
                id={`${id}-document-error`}
                errors={field.state.meta.errors}
              />
            </Field>
          );
        }}
      </form.Field>
      {error && <FieldError role="alert">{error}</FieldError>}
    </form>
  );
}
