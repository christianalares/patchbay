import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import type { MutationInput } from "../../mutations";
import { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

const validator = inputValidators.consumer.register;
export function OAuthClientForm({
  defaults,
  pending,
  error,
  onSubmit,
}: {
  defaults: MutationInput["consumer"]["register"];
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: MutationInput["consumer"]["register"]) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: validator },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <ClientOnly>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending) {
            void form.handleSubmit();
          }
        }}
      >
        <form.Field name="client_name">
          {(field) => {
            return (
              <Field data-invalid={field.state.meta.errors.length > 0}>
                <FieldLabel htmlFor="oauth-client-name">
                  OAuth client name
                </FieldLabel>
                <Input
                  id="oauth-client-name"
                  value={field.state.value ?? ""}
                  disabled={pending}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby="oauth-client-name-error"
                />
                <FieldError
                  id="oauth-client-name-error"
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        <form.Field name="redirect_uris[0]">
          {(field) => {
            return (
              <Field data-invalid={field.state.meta.errors.length > 0}>
                <FieldLabel htmlFor="oauth-client-redirect">
                  Redirect URI
                </FieldLabel>
                <Input
                  id="oauth-client-redirect"
                  value={field.state.value}
                  disabled={pending}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby="oauth-client-redirect-error"
                />
                <FieldError
                  id="oauth-client-redirect-error"
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        <form.Field name="application_type">
          {(field) => {
            return (
              <Field data-invalid={field.state.meta.errors.length > 0}>
                <FieldLabel htmlFor="oauth-client-type">
                  Application type
                </FieldLabel>
                <Select
                  value={field.state.value ?? "native"}
                  disabled={pending}
                  onValueChange={(value) => {
                    const parsed =
                      validator.shape.application_type.safeParse(value);
                    if (parsed.success) {
                      field.handleChange(parsed.data);
                    }
                  }}
                >
                  <SelectTrigger
                    id="oauth-client-type"
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby="oauth-client-type-error"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="native">
                      Native · loopback or supported app callback
                    </SelectItem>
                    <SelectItem value="web">Web · HTTPS callback</SelectItem>
                  </SelectContent>
                </Select>
                <FieldError
                  id="oauth-client-type-error"
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        <form.Field name="token_endpoint_auth_method">
          {(field) => {
            return (
              <Field data-invalid={field.state.meta.errors.length > 0}>
                <FieldLabel htmlFor="oauth-client-auth">
                  Client authentication
                </FieldLabel>
                <Select
                  value={field.state.value ?? "none"}
                  disabled={pending}
                  onValueChange={(value) => {
                    const parsed =
                      validator.shape.token_endpoint_auth_method.safeParse(
                        value,
                      );
                    if (parsed.success) {
                      field.handleChange(parsed.data);
                    }
                  }}
                >
                  <SelectTrigger
                    id="oauth-client-auth"
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby="oauth-client-auth-error"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">
                      Public · no client secret
                    </SelectItem>
                    <SelectItem value="client_secret_basic">
                      Confidential · HTTP Basic
                    </SelectItem>
                    <SelectItem value="client_secret_post">
                      Confidential · request body
                    </SelectItem>
                  </SelectContent>
                </Select>
                <FieldError
                  id="oauth-client-auth-error"
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        <p className="text-sm text-muted-foreground">
          Code and refresh grants with S256 PKCE. Registration alone grants no
          group access; the client still needs browser enrollment and consent.
        </p>
        {error && <p role="alert">{error}</p>}
        <Button disabled={pending} type="submit">
          Register OAuth client
        </Button>
      </form>
    </ClientOnly>
  );
}
