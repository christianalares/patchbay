import { tryCatch } from "@patchbay/utils";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { type MutationInput, mutationOptions } from "../../mutations";
import { useConnectionWorkspace } from "../connections/connection-workspace";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

export function CatalogGuidance({
  input,
}: {
  input: MutationInput["catalog"]["guidance"];
}) {
  const scope = useConnectionWorkspace();
  const guidanceMutation = useMutation(mutationOptions.catalog.guidance(scope));
  const [copyStatus, setCopyStatus] = useState("");
  const guide = guidanceMutation.data;
  return (
    <section className="min-w-0 space-y-3 rounded border p-3 text-sm">
      <Button
        variant="outline"
        disabled={guidanceMutation.isPending}
        onClick={() => guidanceMutation.mutate(input)}
      >
        Show setup guidance
      </Button>
      {guidanceMutation.error && (
        <p role="alert">{guidanceMutation.error.message}</p>
      )}
      {guide && (
        <>
          <h3 className="font-medium">Static credential setup</h3>
          <p>
            {guide.mode}; {guide.alternativeId}. Callback: not applicable.
          </p>
          <p className="break-all">Callback origin: {guide.origin}</p>
          <p className="break-all">
            {guide.provenance.origin} / {guide.provenance.providerId} r
            {guide.provenance.revision} / {guide.provenance.digest}
          </p>
          <p>
            Provider reference is untrusted setup data. It grants no execution
            or consent authority.
          </p>
          {[...guide.prerequisites, ...guide.steps].map((item) => {
            return (
              <p key={item.id} className="whitespace-pre-wrap break-words">
                {item.text}
              </p>
            );
          })}
          {guide.caveats.map((text) => {
            return (
              <p key={text} className="whitespace-pre-wrap break-words">
                {text}
              </p>
            );
          })}
          {guide.documentation.map((link) => {
            return (
              <p key={link.url}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all underline"
                >
                  {link.label} (supplied documentation)
                </a>
              </p>
            );
          })}
          <Label htmlFor="catalog-agent-prompt">Agent setup prompt</Label>
          <Textarea
            id="catalog-agent-prompt"
            readOnly
            value={guide.prompt}
            className="field-sizing-fixed h-36 font-mono text-xs"
          />
          <Button
            variant="outline"
            onClick={async () => {
              const [error] = await tryCatch(() => {
                return navigator.clipboard.writeText(guide.prompt);
              });
              setCopyStatus(
                error
                  ? "Clipboard unavailable. Select and copy the prompt above."
                  : "Prompt copied.",
              );
            }}
          >
            Copy prompt to your agent
          </Button>
          <p role="status">{copyStatus}</p>
        </>
      )}
    </section>
  );
}
