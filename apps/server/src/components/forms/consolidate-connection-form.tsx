import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldError, FieldLabel } from "../ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { OwnerInput } from "./owner-input";

type Input = typeof inputValidators.connections.consolidateForm._input;
export function ConsolidateConnectionForm({
  id,
  sourceIdentity,
  candidates,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  sourceIdentity: string | null;
  candidates: { id: string; name: string }[];
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: Input) => void;
}) {
  const form = useForm({
    defaultValues: {
      sourceId: "",
      label: "",
      sourceIdentity: sourceIdentity ?? "",
      confirmSameSource: false,
    },
    validators: { onSubmit: inputValidators.connections.consolidateForm },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <form
      id={id}
      className="space-y-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void form.handleSubmit();
        }
      }}
    >
      <form.Field name="sourceId">
        {(field) => (
          <Field>
            <FieldLabel htmlFor={`${id}-source`}>
              Saved Connection to consolidate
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
              <SelectTrigger id={`${id}-source`} onBlur={field.handleBlur}>
                <SelectValue placeholder="Choose a saved Connection" />
              </SelectTrigger>
              <SelectContent>
                {candidates.map((candidate) => (
                  <SelectItem key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError errors={field.state.meta.errors} />
          </Field>
        )}
      </form.Field>
      {(
        [
          ["label", "Scope name"],
          [
            "sourceIdentity",
            "Source account, service installation or resource",
          ],
        ] as const
      ).map(([name, label]) => (
        <form.Field key={name} name={name}>
          {(field) => (
            <OwnerInput
              id={`${id}-${name}`}
              label={label}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              errors={field.state.meta.errors}
              pending={pending}
            />
          )}
        </form.Field>
      ))}
      <p className="text-sm text-muted-foreground">
        The saved token moves into this Connection without displaying it. The
        old Connection is removed. Source grants must be removed first; target
        grants must use Selected tools. The declared source is your assertion
        and is not verified by the provider.
      </p>
      <form.Field name="confirmSameSource">
        {(field) => (
          <Field>
            <div className="flex gap-2">
              <Checkbox
                id={`${id}-same`}
                checked={field.state.value}
                onCheckedChange={(value) => field.handleChange(value === true)}
                disabled={pending}
              />
              <FieldLabel htmlFor={`${id}-same`}>
                Both credentials belong to the same source account, service
                installation or resource
              </FieldLabel>
            </div>
            <FieldError errors={field.state.meta.errors} />
          </Field>
        )}
      </form.Field>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
