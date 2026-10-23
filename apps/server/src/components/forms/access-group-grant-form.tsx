import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import type { QueryOutput } from "../../queries";
import { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

const validator = inputValidators.accessGroups.grant.omit({
  id: true,
  revision: true,
  mode: true,
});

export function AccessGroupGrantForm({
  id,
  connections,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  connections: QueryOutput["connections"]["list"];
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: typeof validator._input) => void;
}) {
  const form = useForm({
    defaultValues: { connectionId: "" },
    validators: { onSubmit: validator },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <ClientOnly fallback={<p>Loading grant form…</p>}>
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
              return (
                <Field data-invalid={field.state.meta.errors.length > 0}>
                  <FieldLabel htmlFor={`${id}-connection`}>
                    Connection to grant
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
                      <SelectValue placeholder="Choose a shared Connection" />
                    </SelectTrigger>
                    <SelectContent>
                      {connections.map((connection) => {
                        return (
                          <SelectItem key={connection.id} value={connection.id}>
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
          {error && <FieldError>{error}</FieldError>}
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Grant All tools"}
          </Button>
        </FieldGroup>
      </form>
    </ClientOnly>
  );
}
