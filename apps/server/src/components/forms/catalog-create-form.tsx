import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

import { TeamCredentialResource } from "./team-credential-resource";

const schema = inputValidators.catalog.createForm;
type InputValue = typeof schema._input;
export function CatalogCreateForm({
  id,
  pending,
  error,
  onSubmit,
  simple = false,
  allowInternal = true,
  allowTeamCredential = false,
  providerName = "",
  authentication,
  endpoint,
  stale = false,
  bundled = false,
}: {
  simple?: boolean;
  allowInternal?: boolean;
  allowTeamCredential?: boolean;
  providerName?: string;
  authentication?: string | undefined;
  endpoint?: string | undefined;
  stale?: boolean;
  bundled?: boolean;
  id: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: InputValue) => void;
}) {
  const form = useForm({
    defaultValues: {
      name: simple ? providerName : "",
      account:
        simple && bundled
          ? "Account determined by the saved credential or provider sign-in"
          : "",
      resource:
        simple && bundled
          ? "Resources shared with this integration in the provider"
          : "",
      network: "public",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
      secret: "",
      teamResource: "",
    } as InputValue,
    validators: { onSubmit: schema },
    onSubmit: ({ value }) => onSubmit(value),
  });
  const tokenRequired =
    authentication === "bearer" || authentication === "header-key";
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
        {(
          [
            ["name", "Connection name"],
            ["account", simple ? "Account or workspace" : "Account decision"],
            [
              "resource",
              simple ? "Pages or resources to share" : "Resource decision",
            ],
            [
              "secret",
              simple
                ? "Integration token"
                : "Credential (protected input; optional for no auth or OAuth)",
            ],
          ] as const
        ).map(([name, label]) => {
          if (
            simple &&
            ((bundled && (name === "account" || name === "resource")) ||
              (name === "secret" &&
                (authentication === "oauth-code" || authentication === "none")))
          ) {
            return null;
          }
          return (
            <form.Field
              key={name}
              name={name}
              validators={
                name === "secret" && tokenRequired
                  ? {
                      onSubmit: ({ value }) => {
                        return value.trim()
                          ? undefined
                          : { message: "Enter an API key or token." };
                      },
                    }
                  : {}
              }
            >
              {(field) => {
                return (
                  <Field data-invalid={field.state.meta.errors.length > 0}>
                    <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
                    <Input
                      id={`${id}-${name}`}
                      type={name === "secret" ? "password" : "text"}
                      autoComplete={
                        name === "secret" ? "new-password" : undefined
                      }
                      required={name === "secret" && tokenRequired}
                      value={field.state.value}
                      disabled={pending}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      onBlur={field.handleBlur}
                      aria-invalid={field.state.meta.errors.length > 0}
                      aria-describedby={`${id}-${name}-error`}
                    />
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
        {allowTeamCredential && tokenRequired && (
          <form.Field name="teamResource">
            {(field) => {
              return (
                <TeamCredentialResource
                  id={id}
                  pending={pending}
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                />
              );
            }}
          </form.Field>
        )}
        {(allowInternal || stale || !simple) && (
          <details open={simple ? undefined : true} className="space-y-4">
            <summary className="cursor-pointer text-sm text-muted-foreground">
              Advanced settings
            </summary>
            {allowInternal && (
              <form.Field name="network">
                {(field) => {
                  return (
                    <Field>
                      <FieldLabel htmlFor={`${id}-network`}>
                        Network permission
                      </FieldLabel>
                      <Select
                        value={field.state.value}
                        disabled={pending}
                        onValueChange={(value) => {
                          return field.handleChange(
                            value === "internal" ? "internal" : "public",
                          );
                        }}
                      >
                        <SelectTrigger
                          id={`${id}-network`}
                          onBlur={field.handleBlur}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="public">
                            Public addresses
                          </SelectItem>
                          <SelectItem value="internal">
                            Explicit internal destination permission
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  );
                }}
              </form.Field>
            )}
            <form.Subscribe selector={(state) => state.values.network}>
              {(network) => {
                return (
                  <>
                    {(
                      [
                        [
                          "allowPlaintextCredentials",
                          "Allow sending this token over unencrypted HTTP",
                        ],
                        [
                          "acknowledgeStale",
                          "Acknowledge this stale cached revision",
                        ],
                      ] as const
                    ).map(([name, label]) => {
                      if (simple && name === "acknowledgeStale" && !stale) {
                        return null;
                      }
                      if (
                        name === "allowPlaintextCredentials" &&
                        (!allowInternal ||
                          network !== "internal" ||
                          !endpoint?.startsWith("http:") ||
                          authentication === "none")
                      ) {
                        return null;
                      }
                      return (
                        <form.Field key={name} name={name}>
                          {(field) => {
                            return (
                              <Field orientation="horizontal">
                                <Checkbox
                                  id={`${id}-${name}`}
                                  checked={field.state.value}
                                  disabled={pending}
                                  onCheckedChange={field.handleChange}
                                  onBlur={field.handleBlur}
                                />
                                <FieldLabel htmlFor={`${id}-${name}`}>
                                  {label}
                                </FieldLabel>
                              </Field>
                            );
                          }}
                        </form.Field>
                      );
                    })}
                  </>
                );
              }}
            </form.Subscribe>
          </details>
        )}
        {error && <FieldError role="alert">{error}</FieldError>}
      </FieldGroup>
    </form>
  );
}
