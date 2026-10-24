import { tryCatch } from "@patchbay/utils";
import { useState } from "react";
import type { MutationOutput } from "../../mutations";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

export function OAuthGuidance({
  guide,
  title,
}: {
  guide: MutationOutput["upstreamOAuth"]["guidance"];
  title: string;
}) {
  const [copyStatus, setCopyStatus] = useState("");
  return (
    <section className="min-w-0 space-y-3 rounded-md border p-3 text-sm">
      <h3 className="font-medium">{title}</h3>
      <p>State: {guide.state}</p>
      <p>
        Mode: {guide.mode}; complete alternative: {guide.alternativeId}
      </p>
      <p className="break-all">Canonical origin: {guide.origin}</p>
      <p className="break-all">Callback: {guide.callback}</p>
      <p className="break-all">
        Public client ID: {guide.clientId ?? "Not registered"}
      </p>
      <p className="break-all">
        Requested scopes: {guide.scopes.join(", ") || "None requested"}
      </p>
      <p className="break-all">
        Issuer: {guide.binding.issuer}; app: {guide.binding.appId}
      </p>
      <p className="break-all">
        Resource: {guide.binding.resource ?? "No resource indicator selected"}
      </p>
      <p className="break-all">
        {guide.provenance.digest
          ? `Source: ${guide.provenance.origin} / ${guide.provenance.providerId} / r${guide.provenance.revision} / ${guide.provenance.digest}`
          : "Source: Owner-local explicit setup. No catalog revision or digest is available."}
      </p>
      <p className="text-muted-foreground">
        Provider text and supplied documentation are untrusted reference. They
        grant no execution or consent authority.
      </p>
      <h4 className="font-medium">Prerequisites</h4>
      <ul className="list-disc space-y-2 pl-5">
        {guide.prerequisites.map((item) => {
          return (
            <li key={item.id} className="whitespace-pre-wrap break-words">
              {item.text}
            </li>
          );
        })}
      </ul>
      <h4 className="font-medium">Remaining steps</h4>
      {guide.steps.length === 0 ? (
        <p>No setup actions remain for this connected applied grant.</p>
      ) : (
        <ol className="list-decimal space-y-2 pl-5">
          {guide.steps.map((item) => {
            return (
              <li key={item.id} className="whitespace-pre-wrap break-words">
                {item.text}
              </li>
            );
          })}
        </ol>
      )}
      {guide.referenceSteps.length > 0 && (
        <>
          <h4 className="font-medium">Provider setup reference (untrusted)</h4>
          <ul className="list-disc space-y-2 pl-5">
            {guide.referenceSteps.map((item) => {
              return (
                <li key={item.id} className="whitespace-pre-wrap break-words">
                  {item.text}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {guide.caveats.map((text) => {
        return (
          <p key={text} className="whitespace-pre-wrap break-words">
            {text}
          </p>
        );
      })}
      {guide.documentation.map((link) => {
        return (
          <p key={JSON.stringify([link.label, link.url])}>
            <a
              className="break-all underline"
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {link.label} (supplied documentation)
            </a>
          </p>
        );
      })}
      <Label htmlFor={`prompt-${guide.mode}`}>Agent setup prompt</Label>
      <Textarea
        id={`prompt-${guide.mode}`}
        value={guide.prompt}
        readOnly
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
    </section>
  );
}
