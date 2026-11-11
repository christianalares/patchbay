import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_public/recovery/")({
  component: RecoveryHelp,
});
function RecoveryHelp() {
  return (
    <main className="max-w-xl space-y-5">
      <h1 className="text-3xl font-semibold">Recover Owner access locally</h1>
      <p>
        Recovery requires private access to the server and its installation data
        directory. There is no browser or email password reset.
      </p>
      <ol className="list-decimal space-y-4 pl-5">
        <li>
          Stop Patchbay on the server host, including its service or container
          supervisor.
        </li>
        <li>
          Run the local CLI as the account that owns the private installation
          directory:
          <code className="mt-2 block break-words rounded bg-muted p-3 text-sm">
            patchbay owner recover --data-dir PATH
          </code>
          Replace PATH with that installation’s data directory.
        </li>
        <li>
          Read and confirm the warning that every Owner browser session and
          Management Credential will be revoked. Keep the existing identifier or
          enter a replacement, then enter a new password at the hidden prompt.
          Recovery creates no session or token.
        </li>
        <li>
          Restart Patchbay with the same data directory, then sign in at /login
          with the replacement credentials. Enroll replacement CLI credentials
          when needed.
        </li>
      </ol>
      <p className="text-sm text-muted-foreground">
        Recovery requires the matching database and installation key. Restore a
        complete backup if the key is lost. Remote URLs and profiles cannot
        authorize recovery.
      </p>
      <Link to="/login" className="inline-block underline">
        Back to sign in
      </Link>
    </main>
  );
}
