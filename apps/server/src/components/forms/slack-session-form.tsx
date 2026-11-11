import { useForm } from "@tanstack/react-form";
import type { QueryOutput } from "../../queries";
import { inputValidators } from "../../server-fns";
import { Field, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { OwnerInput } from "./owner-input";

type Input = typeof inputValidators.connections.connectSlack._input;
export function SlackSessionForm({
  defaults,
  profiles,
  pending,
  onSubmit,
}: {
  defaults: Input;
  profiles: QueryOutput["connections"]["slackCliProfiles"]["profiles"];
  pending: boolean;
  onSubmit: (input: Input) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: inputValidators.connections.connectSlack },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <form
      id="slack-session"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void form.handleSubmit();
        }
      }}
    >
      <FieldGroup>
        <form.Field name="profile">
          {(field) => {
            return (
              <Field data-invalid={field.state.meta.errors.length > 0}>
                <FieldLabel htmlFor="slack-profile">
                  Slack workspace and user
                </FieldLabel>
                <Select
                  items={profiles.map((profile) => {
                    return {
                      value: profile.profile,
                      label: `${profile.name} · ${profile.userId}`,
                    };
                  })}
                  value={field.state.value}
                  disabled={pending}
                  onValueChange={(value) => {
                    if (value) {
                      field.handleChange(value);
                    }
                  }}
                >
                  <SelectTrigger
                    id="slack-profile"
                    onBlur={field.handleBlur}
                    className="w-full"
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby="slack-profile-error"
                  >
                    <SelectValue placeholder="Choose a signed-in workspace" />
                  </SelectTrigger>
                  <SelectContent>
                    {profiles.map((profile) => {
                      return (
                        <SelectItem
                          key={profile.profile}
                          value={profile.profile}
                        >
                          {profile.name} · {profile.userId}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                <FieldError
                  id="slack-profile-error"
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        <form.Field name="name">
          {(field) => {
            return (
              <OwnerInput
                id="slack-name"
                label="Connection name"
                value={field.state.value}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
                errors={field.state.meta.errors}
                pending={pending}
              />
            );
          }}
        </form.Field>
      </FieldGroup>
    </form>
  );
}
