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
import { Textarea } from "../ui/textarea";

const schema = inputValidators.catalog.updateForm;
type InputValue = typeof schema._input;
export function CatalogUpdateForm({
  defaults,
  candidates,
  id,
  pending,
  error,
  onSubmit,
}: {
  defaults: InputValue;
  candidates: {
    value: string;
    label: string;
    endpoint: string;
    authentication: string;
  }[];
  id: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: InputValue) => void;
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
        <form.Field name="candidate">
          {(field) => {
            return (
              <Field data-invalid={field.state.meta.errors.length > 0}>
                <FieldLabel htmlFor={`${id}-candidate`}>
                  Provider candidate and setup
                </FieldLabel>
                <Select
                  value={field.state.value}
                  disabled={pending}
                  onValueChange={(value) => field.handleChange(value ?? "")}
                >
                  <SelectTrigger
                    id={`${id}-candidate`}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={`${id}-candidate-error`}
                    className="w-full min-w-0"
                  >
                    <SelectValue>
                      {candidates.find(
                        (candidate) => candidate.value === field.state.value,
                      )?.label ?? "Choose a Provider revision"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {candidates.map((candidate) => {
                      return (
                        <SelectItem
                          key={candidate.value}
                          value={candidate.value}
                        >
                          {candidate.label}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                <FieldError
                  id={`${id}-candidate-error`}
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        {(
          [
            ["name", "Connection name"],
            ["account", "Account decision"],
            ["resource", "Resource decision"],
            [
              "secret",
              "Credential (protected input; optional for no auth or OAuth)",
            ],
          ] as const
        ).map(([name, label]) => {
          return (
            <form.Field key={name} name={name}>
              {(field) => {
                return (
                  <Field data-invalid={field.state.meta.errors.length > 0}>
                    <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
                    <Input
                      id={`${id}-${name}`}
                      type={name === "secret" ? "password" : "text"}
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
                  <SelectTrigger id={`${id}-network`} onBlur={field.handleBlur}>
                    <SelectValue>
                      {field.state.value === "internal"
                        ? "Explicit internal destination permission"
                        : "Public addresses"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="public">Public addresses</SelectItem>
                    <SelectItem value="internal">
                      Explicit internal destination permission
                    </SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            );
          }}
        </form.Field>
        <form.Subscribe
          selector={(state) => {
            return {
              network: state.values.network,
              candidate: state.values.candidate,
            };
          }}
        >
          {({ network, candidate }) => {
            const selected = candidates.find(
              (option) => option.value === candidate,
            );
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
                  if (
                    name === "allowPlaintextCredentials" &&
                    (network !== "internal" ||
                      !selected?.endpoint.startsWith("http:") ||
                      selected.authentication === "none")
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
        <form.Field name="oauthSetupJson">
          {(field) => {
            return (
              <Field data-invalid={field.state.meta.errors.length > 0}>
                <FieldLabel htmlFor={`${id}-oauth`}>
                  Fresh OAuth app setup JSON (only for reconnect)
                </FieldLabel>
                <Textarea
                  id={`${id}-oauth`}
                  value={field.state.value}
                  disabled={pending}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  aria-describedby={`${id}-oauth-error`}
                  aria-invalid={field.state.meta.errors.length > 0}
                />
                <FieldError
                  id={`${id}-oauth-error`}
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
