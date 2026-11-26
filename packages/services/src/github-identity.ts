import { tryCatch } from "@patchbay/utils";
import { z } from "zod";

const profileSchema = z.object({
  id: z.int().positive(),
  login: z.string().min(1).max(100),
});

const emailsSchema = z.array(
  z.object({
    email: z.string().trim().toLowerCase().pipe(z.email()),
    verified: z.boolean(),
    primary: z.boolean(),
  }),
);

async function githubJson(path: "/user" | "/user/emails", accessToken: string) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "Patchbay",
    },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const result: unknown = await response.json();
  return result;
}

export async function readGitHubIdentity(accessToken: string) {
  const [[profileError, profileResponse], [emailError, emailResponse]] =
    await Promise.all([
      tryCatch(() => githubJson("/user", accessToken)),
      tryCatch(() => githubJson("/user/emails", accessToken)),
    ]);
  if (profileError) {
    return null;
  }

  const profile = profileSchema.safeParse(profileResponse);
  if (!profile.success) {
    return null;
  }

  const emails = emailsSchema.safeParse(emailResponse);
  const primary =
    !emailError && emails.success
      ? emails.data.find((email) => email.primary && email.verified)
      : undefined;
  return {
    id: String(profile.data.id),
    login: profile.data.login,
    verifiedPrimary: primary?.email,
  };
}
