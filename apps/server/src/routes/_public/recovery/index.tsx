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
      <p>
        The operator recovery workflow is to stop Patchbay, replace Owner
        credentials with the local CLI, then restart and sign in again. It
        revokes every Owner browser session and Management Credential.
      </p>
      <p className="text-sm text-muted-foreground">
        The recovery command is not available in this build. Keep your Owner
        password in a password manager.
      </p>
      <Link to="/login" className="inline-block underline">
        Back to sign in
      </Link>
    </main>
  );
}
