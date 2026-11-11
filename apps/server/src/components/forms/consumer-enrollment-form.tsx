import { consumerEnrollmentInputSchema } from "@patchbay/contracts";
import { useForm } from "@tanstack/react-form";
import { Button } from "../ui/button";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

export function ConsumerEnrollmentForm({
  defaults,
  pending,
  error,
  onSubmit,
}: {
  defaults: typeof consumerEnrollmentInputSchema._input;
  pending: boolean;
  error: string | undefined;
  onSubmit: (password: string) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: consumerEnrollmentInputSchema },
    onSubmit: ({ value }) => onSubmit(value.password),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void form.handleSubmit();
        }
      }}
      className="space-y-4"
    >
      <form.Field name="password">
        {(field) => {
          return (
            <Field data-invalid={field.state.meta.errors.length > 0}>
              <FieldLabel htmlFor="enrollment-password">
                Enrollment Password
              </FieldLabel>
              <Input
                id="enrollment-password"
                type="password"
                autoComplete="off"
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
                disabled={pending}
                aria-invalid={field.state.meta.errors.length > 0}
                aria-describedby="enrollment-password-error"
                required
              />
              <FieldError
                id="enrollment-password-error"
                errors={field.state.meta.errors}
              />
            </Field>
          );
        }}
      </form.Field>
      {error && <p role="alert">{error}</p>}
      <Button disabled={pending} type="submit">
        {pending ? "Checking…" : "Continue"}
      </Button>
    </form>
  );
}
