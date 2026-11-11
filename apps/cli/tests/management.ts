import { expect } from "./installation.js";

export const identifier = "owner@example.test";
export const password = "remote-owner-password-canary";
export function browserHeaders(origin: string, cookie = "") {
  return {
    Origin: origin,
    "X-Patchbay-Request": "1",
    "Content-Type": "application/json",
    Cookie: cookie,
  };
}
export async function login(origin: string) {
  const response = await fetch(`${origin}/api/auth/sign-in/email`, {
    method: "POST",
    headers: browserHeaders(origin),
    body: JSON.stringify({ email: identifier, password }),
  });
  expect(response.status).toBe(200);
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
}
export async function issue(
  origin: string,
  cookie: string,
  label = "Laptop",
  days = 30,
) {
  const response = await fetch(`${origin}/api/management/v1/credentials`, {
    method: "POST",
    headers: browserHeaders(origin, cookie),
    body: JSON.stringify({ label, days, password }),
  });
  expect(response.status).toBe(200);
  return response.json() as Promise<{
    token: string;
    credential: { id: string; label: string; expiresAt: string };
  }>;
}
