import { Icon } from "../icon";

export function GoogleAppHelp() {
  return (
    <aside
      aria-label="Google publishing setup"
      className="space-y-3 rounded-xl border bg-card p-5 text-sm"
    >
      <h2 className="flex items-center gap-2 font-semibold">
        <Icon name="key" className="size-4 text-primary" />
        Keep Google connected
      </h2>
      <p className="leading-relaxed text-muted-foreground">
        Google apps in Testing only allow listed test users, and their access
        expires after seven days. For ongoing use, open your app’s Google Auth
        Platform → Audience and publish it to In production. Then authorize this
        Connection again to replace the Testing grant.
      </p>
      <p className="leading-relaxed text-muted-foreground">
        Publishing is separate from Google verification. Personal use may
        qualify for a verification exception and still show an unverified-app
        warning. Workspace policies can also restrict access. Google can expire
        or revoke access even in production.
      </p>
      <a
        href="https://console.cloud.google.com/auth/audience"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 font-medium text-primary underline-offset-4 hover:underline"
      >
        Open Google Auth Platform
        <Icon name="arrowRight" className="size-4" />
      </a>
      <p className="text-xs text-muted-foreground">
        Blocked with 403 access_denied? Check that you selected the right Cloud
        project. While it is in Testing, the Google account signing in must be
        listed under Test users.
      </p>
    </aside>
  );
}
