export function SlackAppHelp({
  callback,
  scopes,
}: {
  callback: string | undefined;
  scopes: string[];
}) {
  const manifest = {
    display_information: {
      name: "Patchbay",
      description: "Read Slack as the user who authorizes the connection",
    },
    oauth_config: {
      redirect_urls: callback ? [callback] : [],
      scopes: { user: scopes },
      pkce_enabled: true,
    },
    settings: { token_rotation_enabled: true },
  };
  return (
    <section
      className="space-y-3 rounded-lg border p-4 text-sm"
      aria-label="Slack app setup"
    >
      <p>
        Register a Patchbay Slack app with User Token Scopes only, then enter
        its Client ID below. No bot or local helper is needed. You authorize
        each workspace and user through Slack in this browser.
      </p>
      <p>
        Create the app in a workspace that allows you to register apps. Under
        Manage Distribution, enable distribution to connect other workspaces
        where members may authorize apps. Workspace approval rules still apply.
      </p>
      <a
        className="underline"
        href="https://api.slack.com/apps"
        target="_blank"
        rel="noreferrer"
      >
        Open Slack app settings
      </a>
      {callback && (
        <details className="space-y-3">
          <summary className="cursor-pointer font-medium">
            Create the Slack app from a manifest
          </summary>
          <p>
            Choose Create New App → From a manifest in Slack, select your app's
            home workspace, then paste this JSON. It includes this dashboard's
            callback and user read permissions, with no bot configuration.
          </p>
          <section aria-label="Slack app manifest">
            <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
              {JSON.stringify(manifest, null, 2)}
            </pre>
          </section>
        </details>
      )}
      <p className="text-muted-foreground">
        This setup enables Slack's PKCE setting, which Slack treats as a one-way
        public-client choice. No client secret is used. Refresh tokens expire
        after 30 days; reconnect when Slack requires it.
      </p>
    </section>
  );
}
