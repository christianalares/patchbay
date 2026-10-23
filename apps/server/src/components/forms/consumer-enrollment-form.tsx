import { useForm } from "@tanstack/react-form";
import { Button } from "../ui/button";
import { Field, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

export function ConsumerEnrollmentForm({
  pending,
  error,
  onSubmit,
}: {
  pending: boolean;
  error: string | undefined;
  onSubmit: (password: string) => void;
}) {
  const form = useForm({
    defaultValues: { password: "" },
    onSubmit: ({ value }) => onSubmit(value.password),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
      className="space-y-4"
    >
      <form.Field name="password">
        {(field) => {
          return (
            <Field>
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
                required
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
