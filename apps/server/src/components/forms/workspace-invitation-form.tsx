import { workspaceRoleLabels } from "@patchbay/contracts";
import { useForm } from "@tanstack/react-form";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ClientOnly } from "@tanstack/react-router";
import type { ConnectionWorkspace } from "../../lib/connection-workspace";
import { queryOptions } from "../../queries";
import { inputValidators } from "../../server-fns";
import {
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "../ui/field";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { InvitationConnectionGrants } from "./invitation-connection-grants";
import { OwnerInput } from "./owner-input";

const validator = inputValidators.invitations.form;
type FormInput = typeof validator._input;

function submittedGrants(grants: FormInput["grants"]) {
  return grants.map((grant) => {
    return grant.mode === "selected" ? grant : { ...grant, changes: [] };
  });
}

export function WorkspaceInvitationForm({
  id,
  roles,
  scope,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  roles: FormInput["role"][];
  scope: ConnectionWorkspace;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: FormInput) => void;
}) {
  const connectionsQuery = useSuspenseQuery(
    queryOptions.connections.list(scope),
  );
  const defaults: FormInput = { email: "", role: "member", grants: [] };
  const form = useForm({
    defaultValues: defaults,
    onSubmit: ({ value }) =>
      onSubmit({ ...value, grants: submittedGrants(value.grants) }),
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
          <form.Field
            name="email"
            validators={{ onSubmit: validator.shape.email }}
          >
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
          <form.Field
            name="grants"
            validators={{
              onSubmit: ({ value }) => {
                const parsed = validator.shape.grants.safeParse(
                  submittedGrants(value),
                );
                return parsed.success
                  ? undefined
                  : parsed.error.issues[0]?.message;
              },
            }}
          >
            {(field) => {
              return (
                <InvitationConnectionGrants
                  id={`${id}-grants`}
                  connections={connectionsQuery.data}
                  scope={scope}
                  grants={field.state.value}
                  pending={pending}
                  error={field.state.meta.errors[0]}
                  onChange={field.handleChange}
                />
              );
            }}
          </form.Field>
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
      </form>
    </ClientOnly>
  );
}
