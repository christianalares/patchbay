import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { OwnerInput } from "./owner-input";

export function EnrollmentRevealForm({
  id,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (value: { currentPassword: string }) => void;
}) {
  const form = useForm({
    defaultValues: { currentPassword: "" },
    validators: {
      onSubmit: inputValidators.accessGroups.reveal.omit({ id: true }),
    },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <form
      id={id}
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="currentPassword">
        {(field) => {
          return (
            <OwnerInput
              id="enrollment-owner-password"
              label="Current Owner password"
              type="password"
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              errors={field.state.meta.errors}
              pending={pending}
              autoComplete="current-password"
            />
          );
        }}
      </form.Field>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
