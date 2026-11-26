import { workspaceRoleLabels } from "@patchbay/contracts";
import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import { inputValidators } from "../../server-fns";
import {
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "../ui/field";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { OwnerInput } from "./owner-input";

const validator = inputValidators.invitations.form;
type FormInput = typeof validator._input;

export function WorkspaceInvitationForm({
  id,
  roles,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  roles: FormInput["role"][];
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: FormInput) => void;
}) {
  const defaults: FormInput = { email: "", role: "member" };
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: validator },
    onSubmit: ({ value }) => onSubmit(value),
  });

  return (
    <ClientOnly fallback={<p role="status">Loading invitation form…</p>}>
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
          <form.Field name="email">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-email`}
                  label="Recipient email"
                  type="email"
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  pending={pending}
                />
              );
            }}
          </form.Field>
          <form.Field name="role">
            {(field) => {
              return (
                <FieldSet>
                  <FieldLegend id={`${id}-role`}>Workspace role</FieldLegend>
                  <RadioGroup
                    aria-labelledby={`${id}-role`}
                    name={field.name}
                    value={field.state.value}
                    disabled={pending}
                    onBlur={field.handleBlur}
                    onValueChange={(value) => {
                      const role = roles.find((role) => role === value);
                      if (role) {
                        field.handleChange(role);
                      }
                    }}
                  >
                    {roles.map((role) => {
                      return (
                        <FieldLabel
                          key={role}
                          className="cursor-pointer items-center"
                        >
                          <RadioGroupItem
                            value={role}
                            aria-label={workspaceRoleLabels[role]}
                          />
                          {workspaceRoleLabels[role]}
                        </FieldLabel>
                      );
                    })}
                  </RadioGroup>
                </FieldSet>
              );
            }}
          </form.Field>
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
      </form>
    </ClientOnly>
  );
}
