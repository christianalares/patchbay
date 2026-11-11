import { useForm } from "@tanstack/react-form";
import { useRef } from "react";
import { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "../ui/field";
import { Textarea } from "../ui/textarea";

type Input = typeof inputValidators.connections.oauthForm._input;
export function UpstreamOAuthForm({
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
  onSubmit: (input: Input, action: "save" | "preview") => void;
}) {
  const action = useRef<"save" | "preview">("save");
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: inputValidators.connections.oauthForm },
    onSubmit: ({ value }) => {
      return onSubmit(value, action.current);
    },
  });
  return (
    <form
      id={id}
      className="min-w-0"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const submitter =
          "submitter" in event.nativeEvent ? event.nativeEvent.submitter : null;
        action.current =
          submitter instanceof HTMLButtonElement &&
          submitter.value === "preview"
            ? "preview"
            : "save";
        if (!pending) {
          void form.handleSubmit();
        }
      }}
    >
      <FieldGroup className="min-w-0">
        <form.Field name="setupJson">
          {(field) => {
            return (
              <Field
                className="min-w-0"
                data-invalid={field.state.meta.errors.length > 0}
              >
                <FieldLabel htmlFor={`${id}-setup`}>
                  OAuth app setup JSON
                </FieldLabel>
                <Textarea
                  id={`${id}-setup`}
                  value={field.state.value}
                  onChange={(event) => {
                    return field.handleChange(event.target.value);
                  }}
                  onBlur={field.handleBlur}
                  disabled={pending}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby={`${id}-help ${id}-error`}
                  maxLength={14000}
                  className="field-sizing-fixed h-64 overflow-auto font-mono text-xs"
                />
                <FieldDescription id={`${id}-help`}>
                  Start with the exact appId, issuer and approved endpoints;
                  preview before creating your app to obtain its callback.
                  Supply S256-capable metadata, app credentials and scopes.
                  Enter secrets only here or through CLI stdin. Saved secrets
                  cannot be read back; replacing setup requires the app secret
                  again.
                </FieldDescription>
                <FieldError
                  id={`${id}-error`}
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        <Button type="submit" name="action" value="preview" disabled={pending}>
          Preview app guidance
        </Button>
        {error && <FieldError role="alert">{error}</FieldError>}
      </FieldGroup>
    </form>
  );
}
