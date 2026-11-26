import { connectionCredentialTypeSchema } from "@patchbay/contracts";
import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import { inputValidators } from "../../server-fns";
import { Checkbox } from "../ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "../ui/field";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { OwnerInput } from "./owner-input";
import { TeamCredentialResource } from "./team-credential-resource";

type FormInput = typeof inputValidators.connections.form._input;
export function ConnectionForm({
  id,
  defaults,
  simple = false,
  allowInternal = true,
  allowTeamCredential = false,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  defaults: FormInput;
  simple?: boolean;
  allowInternal?: boolean;
  allowTeamCredential?: boolean;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: FormInput) => void;
}) {
  const slack = defaults.adapter === "slack-browser";
  const form = useForm({
    defaultValues: defaults,
    validators: {
      onSubmit: inputValidators.connections.form,
    },
    onSubmit: ({ value }) => {
      return onSubmit(value);
    },
  });

  return (
    <ClientOnly fallback={<p>Loading Connection form…</p>}>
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
          {!simple && !slack && (
            <form.Field name="adapter">
              {(field) => {
                return (
                  <Field data-invalid={field.state.meta.errors.length > 0}>
                    <FieldLabel htmlFor={`${id}-adapter`}>
                      Connection type
                    </FieldLabel>
                    <Select
                      value={field.state.value ?? "remote-mcp"}
                      onValueChange={(value) => {
                        if (value) {
                          field.handleChange(value);
                        }
                      }}
                      disabled={pending}
                    >
                      <SelectTrigger
                        id={`${id}-adapter`}
                        onBlur={field.handleBlur}
                        aria-invalid={field.state.meta.errors.length > 0}
                        aria-describedby={`${id}-adapter-error`}
                        className="w-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="remote-mcp">Remote MCP</SelectItem>
                        <SelectItem value="openapi">OpenAPI service</SelectItem>
                      </SelectContent>
                    </Select>
                    <FieldError
                      id={`${id}-adapter-error`}
                      errors={field.state.meta.errors}
                    />
                  </Field>
                );
              }}
            </form.Field>
          )}
          <form.Subscribe selector={(state) => state.values.adapter}>
            {(adapter) => {
              return (
                <>
                  {(
                    [
                      ["name", "Connection name"],
                      ["providerName", "Provider name"],
                      ["endpoint", "MCP endpoint"],
                    ] as const
                  ).map(([name, label]) => {
                    if (
                      (simple && name === "providerName") ||
                      (slack && name !== "name")
                    ) {
                      return null;
                    }
                    return (
                      <form.Field key={name} name={name}>
                        {(field) => {
                          return (
                            <OwnerInput
                              id={`${id}-${name}`}
                              label={
                                name === "endpoint" && adapter === "openapi"
                                  ? "Service base URL"
                                  : name === "endpoint" && simple
                                    ? "Server URL"
                                    : label
                              }
                              value={field.state.value}
                              onChange={field.handleChange}
                              onBlur={field.handleBlur}
                              errors={field.state.meta.errors}
                              pending={pending}
                            />
                          );
                        }}
                      </form.Field>
                    );
                  })}
                </>
              );
            }}
          </form.Subscribe>
          <form.Subscribe selector={(state) => state.values.adapter}>
            {(adapter) => {
              return adapter === "openapi" ? (
                <form.Field name="securityScheme">
                  {(field) => {
                    return (
                      <>
                        <OwnerInput
                          id={`${id}-security-scheme`}
                          label="Security scheme key"
                          value={field.state.value ?? ""}
                          onChange={field.handleChange}
                          onBlur={field.handleBlur}
                          errors={field.state.meta.errors}
                          pending={pending}
                          descriptionId={`${id}-security-help`}
                        />
                        <p
                          id={`${id}-security-help`}
                          className="text-xs text-muted-foreground"
                        >
                          Enter the exact security scheme key from the document
                          for Bearer or header authentication. Leave empty only
                          to select no authentication.
                        </p>
                      </>
                    );
                  }}
                </form.Field>
              ) : null;
            }}
          </form.Subscribe>
          {!slack && (
            <>
              <details open={simple ? undefined : true} className="space-y-4">
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  Advanced settings
                </summary>
                <form.Field name="protocolVersion">
                  {(field) => {
                    return (
                      <Field data-invalid={field.state.meta.errors.length > 0}>
                        <FieldLabel htmlFor={`${id}-protocol`}>
                          Protocol revision
                        </FieldLabel>
                        <Select
                          value={field.state.value}
                          onValueChange={(value) => {
                            if (value) {
                              field.handleChange(value);
                            }
                          }}
                          disabled={pending}
                        >
                          <SelectTrigger
                            id={`${id}-protocol`}
                            className="w-full"
                            onBlur={field.handleBlur}
                            aria-invalid={field.state.meta.errors.length > 0}
                            aria-describedby={
                              field.state.meta.errors.length > 0
                                ? `${id}-protocol-error`
                                : undefined
                            }
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(
                              [
                                "2026-07-28",
                                "2025-11-25",
                                "2025-06-18",
                                "2025-03-26",
                              ] as const
                            ).map((version) => {
                              return (
                                <SelectItem key={version} value={version}>
                                  {version}
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                        <FieldError
                          id={`${id}-protocol-error`}
                          errors={field.state.meta.errors}
                        />
                      </Field>
                    );
                  }}
                </form.Field>
                {allowInternal && (
                  <form.Field name="network">
                    {(field) => {
                      return (
                        <Field
                          data-invalid={field.state.meta.errors.length > 0}
                        >
                          <FieldLabel htmlFor={`${id}-network`}>
                            Network access
                          </FieldLabel>
                          <Select
                            value={field.state.value}
                            onValueChange={(value) => {
                              if (value) {
                                field.handleChange(value);
                              }
                            }}
                            disabled={pending}
                          >
                            <SelectTrigger
                              id={`${id}-network`}
                              className="w-full"
                              onBlur={field.handleBlur}
                              aria-invalid={field.state.meta.errors.length > 0}
                              aria-describedby={`${id}-network-description${field.state.meta.errors.length > 0 ? ` ${id}-network-error` : ""}`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="public">
                                Public target
                              </SelectItem>
                              <SelectItem value="internal">
                                Internal target
                              </SelectItem>
                            </SelectContent>
                          </Select>
                          <FieldError
                            id={`${id}-network-error`}
                            errors={field.state.meta.errors}
                          />
                          <FieldDescription id={`${id}-network-description`}>
                            Internal access permits this endpoint to reach
                            private and loopback addresses. Metadata and
                            link-local destinations remain blocked.
                          </FieldDescription>
                        </Field>
                      );
                    }}
                  </form.Field>
                )}
              </details>
              <form.Field name="credentialType">
                {(field) => {
                  return (
                    <Field data-invalid={field.state.meta.errors.length > 0}>
                      <p
                        id={`${id}-credential-label`}
                        className="text-sm font-medium"
                      >
                        Authentication
                      </p>
                      <RadioGroup
                        value={field.state.value}
                        disabled={pending}
                        onValueChange={(value) => {
                          const parsed =
                            connectionCredentialTypeSchema.safeParse(value);
                          if (parsed.success) {
                            field.handleChange(parsed.data);
                          }
                        }}
                        onBlur={field.handleBlur}
                        aria-labelledby={`${id}-credential-label`}
                        aria-invalid={field.state.meta.errors.length > 0}
                        aria-describedby={`${id}-credential-error`}
                        className="grid gap-3 sm:grid-cols-2"
                      >
                        {(
                          [
                            ["none", "No authentication"],
                            [
                              "bearer",
                              simple ? "Bearer token" : "Opaque Bearer",
                            ],
                            [
                              "header",
                              simple ? "HTTP header" : "Header API key",
                            ],
                            [
                              "oauth",
                              simple ? "Sign in with OAuth" : "Upstream OAuth",
                            ],
                          ] as const
                        ).map(([value, label]) => {
                          return (
                            <Field
                              key={value}
                              orientation="horizontal"
                              className="rounded-md border p-3"
                            >
                              <RadioGroupItem
                                id={`${id}-credential-${value}`}
                                value={value}
                              />
                              <FieldLabel htmlFor={`${id}-credential-${value}`}>
                                {label}
                              </FieldLabel>
                            </Field>
                          );
                        })}
                      </RadioGroup>
                      <FieldError
                        id={`${id}-credential-error`}
                        errors={field.state.meta.errors}
                      />
                    </Field>
                  );
                }}
              </form.Field>
              <form.Subscribe
                selector={(state) => {
                  return state.values.credentialType;
                }}
              >
                {(credentialType) => {
                  return credentialType !== "none" &&
                    (!simple || credentialType !== "oauth") ? (
                    <>
                      <form.Field name="headerName">
                        {(field) => {
                          return credentialType === "header" ? (
                            <OwnerInput
                              id={`${id}-header`}
                              label={
                                simple ? "Header name" : "API key header name"
                              }
                              value={field.state.value}
                              onChange={field.handleChange}
                              onBlur={field.handleBlur}
                              errors={field.state.meta.errors}
                              pending={pending}
                            />
                          ) : null;
                        }}
                      </form.Field>
                      <form.Field name="secret">
                        {(field) => {
                          return (
                            <OwnerInput
                              id={`${id}-secret`}
                              label={
                                simple
                                  ? "Header value or token"
                                  : "Credential secret"
                              }
                              type="password"
                              value={field.state.value}
                              onChange={field.handleChange}
                              onBlur={field.handleBlur}
                              errors={field.state.meta.errors}
                              pending={pending}
                              autoComplete="new-password"
                              descriptionId={`${id}-credential-help`}
                            />
                          );
                        }}
                      </form.Field>
                      <p
                        id={`${id}-credential-help`}
                        className="text-xs text-muted-foreground"
                      >
                        Saved secrets cannot be read back. Leave blank to retain
                        an unchanged binding, or enter a replacement.
                      </p>
                      {allowTeamCredential &&
                        (credentialType === "bearer" ||
                          credentialType === "header") && (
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
                      <form.Subscribe
                        selector={(state) => {
                          return (
                            allowInternal &&
                            state.values.network === "internal" &&
                            state.values.endpoint.startsWith("http:")
                          );
                        }}
                      >
                        {(showPlaintextConsent) => {
                          return showPlaintextConsent ? (
                            <form.Field name="allowPlaintextCredentials">
                              {(field) => {
                                return (
                                  <Field orientation="horizontal">
                                    <Checkbox
                                      id={`${id}-plaintext`}
                                      checked={field.state.value}
                                      onCheckedChange={(checked) => {
                                        return field.handleChange(
                                          checked === true,
                                        );
                                      }}
                                      disabled={pending}
                                    />
                                    <FieldLabel htmlFor={`${id}-plaintext`}>
                                      Allow sending this token over unencrypted
                                      HTTP
                                    </FieldLabel>
                                  </Field>
                                );
                              }}
                            </form.Field>
                          ) : null;
                        }}
                      </form.Subscribe>
                    </>
                  ) : null;
                }}
              </form.Subscribe>
            </>
          )}
          {error && <FieldError role="alert">{error}</FieldError>}
        </FieldGroup>
      </form>
    </ClientOnly>
  );
}
