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

async function githubResponse(
  path: string,
  accessToken: string,
  signal: AbortSignal,
) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "Patchbay",
    },
    redirect: "error",
    signal,
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  return response;
}

async function readProfile(accessToken: string, signal: AbortSignal) {
  const response = await githubResponse("/user", accessToken, signal);
  const profile: unknown = await response?.json();
  return profileSchema.safeParse(profile);
}

async function readEmails(accessToken: string, signal: AbortSignal) {
  const emails: z.infer<typeof emailsSchema> = [];
  for (let page = 1; ; page++) {
    const response = await githubResponse(
      `/user/emails?per_page=100&page=${page}`,
      accessToken,
      signal,
    );
    const body: unknown = await response?.json();
    const result = emailsSchema.safeParse(body);
    if (!result.success) {
      return [];
    }
    emails.push(...result.data);
    if (!response?.headers.get("link")?.includes('rel="next"')) {
      return emails;
    }
  }
}

export async function readGitHubIdentity(accessToken: string) {
  const signal = AbortSignal.timeout(10_000);
  const [[profileError, profile], [emailError, emails]] = await Promise.all([
    tryCatch(() => readProfile(accessToken, signal)),
    tryCatch(() => readEmails(accessToken, signal)),
  ]);
  if (profileError || !profile.success) {
    return null;
  }

  const verified = emailError ? [] : emails.filter((email) => email.verified);
  return {
    id: String(profile.data.id),
    login: profile.data.login,
    verifiedPrimary: verified.find((email) => email.primary)?.email,
    verifiedEmails: verified.map(({ email }) => email),
  };
}
