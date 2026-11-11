import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "../ui/field";
import { Textarea } from "../ui/textarea";

const schema = inputValidators.connections.importOpenapi.pick({
  document: true,
});
type Input = typeof schema._input;
export function OpenapiImportForm({
  id,
  defaults,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  defaults: Input;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: Input) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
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
      <FieldGroup>
        <form.Field name="document">
          {(field) => {
            return (
              <Field data-invalid={field.state.meta.errors.length > 0}>
                <FieldLabel htmlFor={`${id}-document`}>
                  OpenAPI JSON document
                </FieldLabel>
                <Textarea
                  id={`${id}-document`}
                  value={field.state.value}
                  rows={12}
                  maxLength={4 * 1024 * 1024}
                  disabled={pending}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby={`${id}-help ${id}-document-error`}
                  className="field-sizing-fixed h-52 overflow-auto font-mono text-xs"
                />
                <FieldDescription id={`${id}-help`}>
                  Paste strict JSON OpenAPI 3.0 or 3.1, up to 4 MiB. Import
                  applies supported operations and reports unavailable
                  operations. Changed definitions invalidate existing selections
                  and classifications.
                </FieldDescription>
                <FieldError
                  id={`${id}-document-error`}
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        {error && <FieldError role="alert">{error}</FieldError>}
      </FieldGroup>
    </form>
  );
}
