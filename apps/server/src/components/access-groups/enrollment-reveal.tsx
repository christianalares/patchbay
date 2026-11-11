import { useMutation } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type MutationInput, mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import type { QueryOutput } from "../../queries";
import { EnrollmentRevealForm } from "../forms/enrollment-reveal-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Field, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

const defaults: Omit<MutationInput["accessGroups"]["reveal"], "id"> = {
  currentPassword: "",
};

export function EnrollmentReveal({
  id,
  resetGroup,
}: {
  id: string;
  resetGroup?: Pick<
    QueryOutput["accessGroups"]["inspect"],
    "name" | "revision" | "generation"
  >;
}) {
  const revealMutation = useMutation(mutationOptions.accessGroups.reveal());
  const resetAccessMutation = useMutation(
    mutationOptions.accessGroups.resetAccess(),
  );
  const enrollmentMutation = resetGroup ? resetAccessMutation : revealMutation;
  const [visible, setVisible] = useState(false);
  const pathname = useLocation({ select: (location) => location.pathname });
  const resetReveal = revealMutation.reset;
  const resetAccess = resetAccessMutation.reset;
  useEffect(() => {
    if (pathname) {
      setVisible(false);
      resetReveal();
      resetAccess();
    }
    return () => {
      resetReveal();
      resetAccess();
    };
  }, [pathname, resetReveal, resetAccess]);
  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>
          {resetGroup ? "Reset access" : "Enrollment Password"}
        </DialogTitle>
        <DialogDescription>
          {resetGroup
            ? `Reset ${resetGroup.name}: replace its Enrollment Password and invalidate its remembered browser enrollment and all Client Authorizations, including pending consent, codes, access and refresh credentials. Consumers must enroll again. Its MCP URL and Connection permissions stay the same. Work already sent upstream may finish.`
            : "Share this reusable password privately with consumers. It authorizes additional clients for this group. The MCP URL is public; share it separately."}
        </DialogDescription>
      </DialogHeader>
      {enrollmentMutation.data ? (
        <>
          <Field>
            <FieldLabel htmlFor="revealed-enrollment">
              Enrollment Password
            </FieldLabel>
            <Input
              id="revealed-enrollment"
              type={visible ? "text" : "password"}
              readOnly
              autoComplete="off"
              value={enrollmentMutation.data.enrollmentPassword}
              className="font-mono"
            />
          </Field>
          <Button variant="outline" onClick={() => setVisible(!visible)}>
            {visible ? "Hide password" : "Show password"}
          </Button>
        </>
      ) : (
        <EnrollmentRevealForm
          id="enrollment-reveal"
          defaults={defaults}
          pending={enrollmentMutation.isPending}
          error={enrollmentMutation.error?.message}
          onSubmit={(input) => {
            if (resetGroup) {
              resetAccessMutation.mutate({
                id,
                ...input,
                revision: resetGroup.revision,
                generation: resetGroup.generation,
              });
            } else {
              revealMutation.mutate({ id, ...input });
            }
          }}
        />
      )}
      {resetGroup && enrollmentMutation.error && (
        <p className="text-sm text-muted-foreground">
          The entered password and selected group remain available. If a reset
          response was lost, dismiss this dialog and use Reveal Enrollment
          Password; do not reset again.
        </p>
      )}
      <DialogFooter>
        {!enrollmentMutation.data && (
          <Button
            type="submit"
            form="enrollment-reveal"
            disabled={enrollmentMutation.isPending}
          >
            {resetGroup ? "Confirm reset" : "Reveal password"}
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => {
            resetReveal();
            resetAccess();
            setVisible(false);
            modals.popModal();
          }}
        >
          Done
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
