import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import type { QueryOutput } from "../../queries";
import { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { accessModeLabels } from "./access-mode-form";

const validator = inputValidators.accessGroups.grant;

export function AccessGroupGrantForm({
  id,
  policy,
  connections,
  grantedConnectionIds,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  policy: Pick<typeof validator._input, "id" | "revision">;
  connections: QueryOutput["connections"]["list"];
  grantedConnectionIds: string[];
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: typeof validator._input) => void;
}) {
  const defaults: typeof validator._input = {
    ...policy,
    connectionId: "",
    mode: "all",
  };
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: validator },
    onSubmit: ({ value }) => onSubmit(value),
  });
  const available = connections.filter((connection) => {
    return !grantedConnectionIds.includes(connection.id);
  });
  return (
    <ClientOnly fallback={<p>Loading grant form…</p>}>
      <form.Subscribe selector={(state) => state.isTouched}>
        {(touched) => {
          if (available.length === 0 && !touched) {
            return (
              <p className="text-sm text-muted-foreground">
                {connections.length === 0
                  ? "Add a connection on the Connections page first."
                  : "This group has access to all your connections."}
              </p>
            );
          }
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
                <form.Field name="connectionId">
                  {(field) => {
                    const selected = connections.find(
                      (connection) => connection.id === field.state.value,
                    );
                    return (
                      <Field data-invalid={field.state.meta.errors.length > 0}>
                        <FieldLabel htmlFor={`${id}-connection`}>
                          Add a connection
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
                            id={`${id}-connection`}
                            className="w-full"
                            onBlur={field.handleBlur}
                            aria-invalid={field.state.meta.errors.length > 0}
                            aria-describedby={`${id}-help ${id}-error`}
                          >
                            <SelectValue placeholder="Choose a connection">
                              {selected
                                ? `${selected.name} · ${selected.providerName}`
                                : undefined}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {available.map((connection) => {
                              return (
                                <SelectItem
                                  key={connection.id}
                                  value={connection.id}
                                >
                                  {connection.name} · {connection.providerName}
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                        <p
                          id={`${id}-help`}
                          className="text-sm text-muted-foreground"
                        >
                          All tools includes current and future tools from this
                          Connection.
                        </p>
                        <FieldError
                          id={`${id}-error`}
                          errors={field.state.meta.errors}
                        />
                      </Field>
                    );
                  }}
                </form.Field>
                <form.Field name="mode">
                  {(field) => {
                    return (
                      <Field data-invalid={field.state.meta.errors.length > 0}>
                        <p
                          id={`${id}-mode-label`}
                          className="text-sm font-medium"
                        >
                          Access mode
                        </p>
                        <RadioGroup
                          value={field.state.value}
                          disabled={pending}
                          onValueChange={(value) => {
                            const parsed =
                              validator.shape.mode.safeParse(value);
                            if (parsed.success) {
                              field.handleChange(parsed.data);
                            }
                          }}
                          onBlur={field.handleBlur}
                          aria-labelledby={`${id}-mode-label`}
                          aria-invalid={field.state.meta.errors.length > 0}
                          aria-describedby={`${id}-mode-help ${id}-mode-error`}
                          className="grid gap-3 sm:grid-cols-3"
                        >
                          {Object.entries(accessModeLabels).map(
                            ([value, label]) => {
                              return (
                                <Field
                                  key={value}
                                  orientation="horizontal"
                                  className="rounded-md border p-3"
                                >
                                  <RadioGroupItem
                                    id={`${id}-mode-${value}`}
                                    value={value}
                                  />
                                  <FieldLabel htmlFor={`${id}-mode-${value}`}>
                                    {label}
                                  </FieldLabel>
                                </Field>
                              );
                            },
                          )}
                        </RadioGroup>
                        <p
                          id={`${id}-mode-help`}
                          className="text-sm text-muted-foreground"
                        >
                          Choose the intended access before granting. Selected
                          tools and Read-only deny tools until their current
                          definitions are approved.
                        </p>
                        <FieldError
                          id={`${id}-mode-error`}
                          errors={field.state.meta.errors}
                        />
                      </Field>
                    );
                  }}
                </form.Field>
                {error && <FieldError>{error}</FieldError>}
                <form.Subscribe selector={(state) => state.values.mode}>
                  {(mode) => {
                    return (
                      <Button type="submit" disabled={pending}>
                        {pending
                          ? "Saving…"
                          : `Grant ${accessModeLabels[mode]}`}
                      </Button>
                    );
                  }}
                </form.Subscribe>
              </FieldGroup>
            </form>
          );
        }}
      </form.Subscribe>
    </ClientOnly>
  );
}
