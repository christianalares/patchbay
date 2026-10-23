import { useMutation } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type MutationInput, mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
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

export function EnrollmentReveal({ id }: { id: string }) {
  const revealMutation = useMutation(mutationOptions.accessGroups.reveal());
  const [visible, setVisible] = useState(false);
  const pathname = useLocation({ select: (location) => location.pathname });
  const reset = revealMutation.reset;
  useEffect(() => {
    if (pathname) {
      setVisible(false);
      reset();
    }
    return () => reset();
  }, [pathname, reset]);
  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Enrollment Password</DialogTitle>
        <DialogDescription>
          Share this reusable password privately with consumers. It authorizes
          additional clients for this group. The MCP URL is public; share it
          separately.
        </DialogDescription>
      </DialogHeader>
      {revealMutation.data ? (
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
              value={revealMutation.data.enrollmentPassword}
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
          pending={revealMutation.isPending}
          error={revealMutation.error?.message}
          onSubmit={(input) => {
            revealMutation.mutate({ id, ...input });
          }}
        />
      )}
      <DialogFooter>
        {!revealMutation.data && (
          <Button
            type="submit"
            form="enrollment-reveal"
            disabled={revealMutation.isPending}
          >
            Reveal password
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => {
            revealMutation.reset();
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
