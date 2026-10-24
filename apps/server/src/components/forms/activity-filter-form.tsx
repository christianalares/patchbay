import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import { Field, FieldError, FieldLabel } from "../ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { OwnerInput } from "./owner-input";

type FormInput = typeof inputValidators.activity.filters._input;
const fields = [
  ["groupId", "Access Group ID"],
  ["authorizationId", "Client Authorization ID"],
  ["connectionId", "Connection ID"],
  ["toolId", "Tool ID"],
  ["correlationId", "Correlation ID"],
  ["from", "From (UTC ISO time)"],
  ["to", "To (UTC ISO time)"],
] as const;

export function ActivityFilterForm({
  id,
  defaults,
  pending,
  onSubmit,
}: {
  id: string;
  defaults: FormInput;
  pending: boolean;
  onSubmit: (input: FormInput) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: inputValidators.activity.filters },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <ClientOnly fallback={<p>Loading Activity filters…</p>}>
      <form
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending) {
            void form.handleSubmit();
          }
        }}
        className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2"
      >
        <form.Field name="outcome">
          {(field) => {
            return (
              <Field>
                <FieldLabel htmlFor={`${id}-outcome`}>Outcome</FieldLabel>
                <Select
                  value={field.state.value}
                  onValueChange={(value) => field.handleChange(value ?? "")}
                  disabled={pending}
                >
                  <SelectTrigger
                    id={`${id}-outcome`}
                    onBlur={field.handleBlur}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={`${id}-outcome-error`}
                    className="w-full"
                  >
                    <SelectValue>
                      {field.state.value || "All outcomes"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">All outcomes</SelectItem>
                    {inputValidators.activity.outcome.options.map((outcome) => {
                      return (
                        <SelectItem key={outcome} value={outcome}>
                          {outcome}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                <FieldError
                  id={`${id}-outcome-error`}
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        {fields.map(([name, label]) => {
          return (
            <form.Field key={name} name={name}>
              {(field) => {
                return (
                  <OwnerInput
                    id={`${id}-${name}`}
                    label={label}
                    value={field.state.value}
                    onChange={field.handleChange}
                    onBlur={field.handleBlur}
                    errors={field.state.meta.errors}
                    pending={pending}
                    {...(name === "from" || name === "to"
                      ? { descriptionId: `${id}-time-help` }
                      : {})}
                  />
                );
              }}
            </form.Field>
          );
        })}
        <p
          id={`${id}-time-help`}
          className="text-sm text-muted-foreground sm:col-span-2"
        >
          Times include both endpoints, for example 2026-10-24T12:00:00Z. Leave
          fields blank to include all retained calls.
        </p>
        <form.Subscribe selector={(state) => state.errors}>
          {(errors) => {
            return errors.length > 0 ? (
              <p role="alert" className="sm:col-span-2">
                Check Activity filters and use a start time at or before the end
                time.
              </p>
            ) : null;
          }}
        </form.Subscribe>
        <Button type="submit" disabled={pending}>
          {pending ? "Loading…" : "Apply filters"}
        </Button>
      </form>
    </ClientOnly>
  );
}
