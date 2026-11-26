import type { ComponentProps } from "react";
import { OwnerInput } from "./owner-input";

export function TeamCredentialResource({
  id,
  value,
  ...props
}: Omit<
  ComponentProps<typeof OwnerInput>,
  "label" | "descriptionId" | "value"
> & {
  value: string | undefined;
}) {
  return (
    <>
      <OwnerInput
        {...props}
        id={`${id}-team-resource`}
        label="Confirm independent team control for this resource"
        value={value ?? ""}
        descriptionId={`${id}-team-resource-help`}
      />
      <p
        id={`${id}-team-resource-help`}
        className="text-sm text-muted-foreground"
      >
        Enter the resource name to confirm this credential and its lifecycle are
        controlled by the team. Leave blank for a member-supplied credential.
      </p>
    </>
  );
}
