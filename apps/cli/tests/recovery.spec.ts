import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "./installation.js";

const identifier = "owner@example.test";
const password = "Original Owner password 123!";
const replacement = " Replacement Owner password 456! ";

function login(origin: string, email: string, secret: string) {
  return fetch(`${origin}/api/auth/sign-in/email`, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "X-Patchbay-Request": "1",
    },
    body: JSON.stringify({ email, password: secret }),
  });
}

function sessionCookie(response: Response) {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
}

test("stopped local recovery replaces login and revokes every old browser session across restart", async ({
  installation,
  page,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const keyPath = join(installation.dataDir, "installation.key");
  const publicationPath = join(installation.dataDir, "installation-state.json");
  const previousKey = await readFile(keyPath);
  const previousPublication = await readFile(publicationPath);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const endpoint = `${installation.url}/api/management/v1/owner`;
  const cookies: string[] = [];
  for (let index = 0; index < 2; index += 1) {
    const response = await login(installation.url, identifier, password);
    expect(response.status).toBe(200);
    cookies.push(sessionCookie(response));
  }
  const before = await fetch(endpoint, {
    headers: { Cookie: cookies[0] ?? "" },
  });
  expect(before.status).toBe(200);
  const previousOwner = await before.json();
  const firstCookie = cookies[0];
  if (!firstCookie) {
    throw new Error("Expected an authenticated browser cookie");
  }
  await page.context().addCookies(
    firstCookie.split("; ").map((pair) => {
      const separator = pair.indexOf("=");
      return {
        name: pair.slice(0, separator),
        value: pair.slice(separator + 1),
        url: installation.url,
      };
    }),
  );
  await page.goto(`${installation.url}/connections`);
  await expect(
    page.getByRole("heading", { name: "Connections", exact: true }),
  ).toBeVisible();
  await server.stop();

  const recovered = await installation
    .launch(
      [
        "owner",
        "recover",
        "--data-dir",
        installation.dataDir,
        "--identifier",
        " RECOVERED@example.test ",
        "--yes",
        "--password-stdin",
        "--json",
      ],
      false,
      replacement,
    )
    .result();
  expect(recovered.code).toBe(0);
  expect(JSON.parse(recovered.stdout)).toMatchObject({ recovered: true });
  expect(recovered.stdout + recovered.stderr).not.toContain(replacement);
  expect(JSON.parse(recovered.stdout).warning).toContain(
    "every Owner browser session and Management Credential",
  );
  const currentKey = await readFile(keyPath);
  const currentPublication = await readFile(publicationPath);
  expect(currentKey).toEqual(previousKey);
  expect(currentPublication).toEqual(previousPublication);

  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  const anonymous = await fetch(endpoint);
  expect(anonymous.status).toBe(401);
  await page.reload();
  await expect(page).toHaveURL(/\/login/);
  await expect(
    page.getByRole("heading", { name: "Connections", exact: true }),
  ).toHaveCount(0);
  for (const cookie of cookies) {
    const staleOwner = await fetch(endpoint, { headers: { Cookie: cookie } });
    expect(staleOwner.status).toBe(401);
    const session = await fetch(`${installation.url}/api/auth/get-session`, {
      headers: { Cookie: cookie },
    });
    const sessionBody = await session.json();
    expect(sessionBody).toBeNull();
  }
  const previousIdentifier = await login(
    installation.url,
    identifier,
    password,
  );
  expect(previousIdentifier.status).toBe(401);
  const previousPassword = await login(
    installation.url,
    "recovered@example.test",
    password,
  );
  expect(previousPassword.status).toBe(401);
  await page.goto(`${installation.url}/login`);
  await page
    .getByLabel("Email", { exact: true })
    .fill("recovered@example.test");
  await page.getByLabel("Password", { exact: true }).fill(replacement);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Connections", exact: true }),
  ).toBeVisible();
  const current = await page.request.get(endpoint);
  expect(current.status()).toBe(200);
  const currentOwner = await current.json();
  expect(currentOwner).toEqual({
    ...previousOwner,
    identifier: "recovered@example.test",
  });
});

test("failed recovery leaves previous credentials and sessions usable after invalid input, damaged state and a transaction write fault", async ({
  installation,
}) => {
  // Multiple CLI failures, calibration and restart share an aggregate budget.
  // Individual command and readiness observations retain their normal bounds.
  test.setTimeout(90_000);
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const originalLogin = await login(installation.url, identifier, password);
  expect(originalLogin.status).toBe(200);
  const cookie = sessionCookie(originalLogin);
  await server.stop();
  const args = [
    "owner",
    "recover",
    "--data-dir",
    installation.dataDir,
    "--yes",
    "--password-stdin",
    "--json",
  ];
  for (const [email, secret] of [
    [identifier, "too short"],
    ["invalid identifier", replacement],
  ]) {
    const invalid = await installation
      .launch([...args, "--identifier", email ?? ""], false, secret)
      .result();
    expect(invalid.code).toBe(1);
    expect(JSON.parse(invalid.stderr).error.code).toBe("INPUT_INVALID");
    expect(invalid.stdout + invalid.stderr).not.toContain(secret);
  }
  for (const [name, damage, expected] of [
    ["installation.key", null, "KEY_UNAVAILABLE"],
    ["installation.key", Buffer.alloc(32, 42), "KEY_UNAVAILABLE"],
    [
      "installation-state.json",
      Buffer.from("damaged publication"),
      "STATE_INCOMPLETE",
    ],
    [
      "patchbay.sqlite",
      Buffer.from("incompatible database"),
      "STATE_INCOMPATIBLE",
    ],
  ] as const) {
    const path = join(installation.dataDir, name);
    const saved = await readFile(path);
    if (damage === null) {
      await rm(path);
    } else {
      await writeFile(path, damage);
    }
    const refused = await installation
      .launch(args, false, replacement)
      .result();
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain(expected);
    await writeFile(path, saved, { mode: 0o600 });
  }
  const fileLimit = await installation.startupWriteLimit([
    "--origin",
    installation.url,
  ]);
  const faulted = await installation
    .launch(
      args.filter((arg) => arg !== "--json"),
      // Recovery has no preliminary refresh fence. Allow one startup span so
      // catalog growth cannot mask the credential transaction's write fault.
      Math.ceil(fileLimit / 2),
      replacement,
    )
    .result();
  expect(faulted.code).not.toBe(0);
  expect(faulted.stderr).toContain("Recovery revokes");
  expect(faulted.stdout).not.toContain("recovered");
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  const preservedPassword = await login(installation.url, identifier, password);
  expect(preservedPassword.status).toBe(200);
  const uncommittedPassword = await login(
    installation.url,
    identifier,
    replacement,
  );
  expect(uncommittedPassword.status).toBe(401);
  const preservedSession = await fetch(
    `${installation.url}/api/management/v1/owner`,
    {
      headers: { Cookie: cookie },
    },
  );
  expect(preservedSession.status).toBe(200);
  await restarted.stop();
  const retried = await installation.launch(args, false, replacement).result();
  expect(retried.code).toBe(0);
  const recovered = installation.serve(["--origin", installation.url]);
  await recovered.ready();
  const replacementPassword = await login(
    installation.url,
    identifier,
    replacement,
  );
  expect(replacementPassword.status).toBe(200);
  const revokedPassword = await login(installation.url, identifier, password);
  expect(revokedPassword.status).toBe(401);
  const revokedSession = await fetch(
    `${installation.url}/api/management/v1/owner`,
    {
      headers: { Cookie: cookie },
    },
  );
  expect(revokedSession.status).toBe(401);
});

test("recovery refuses network targets and unattended ambiguity before requiring the stopped installation lock", async ({
  installation,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const args = ["owner", "recover", "--data-dir", installation.dataDir];
  for (const target of [
    ["--url", installation.url],
    ["--profile", "remote"],
  ]) {
    const denied = await installation
      .launch(
        [...args, ...target, "--yes", "--password-stdin", "--json"],
        false,
        replacement,
      )
      .result();
    expect(denied.code).toBe(1);
    expect(JSON.parse(denied.stderr).error.code).toBe("LOCAL_ONLY");
  }
  for (const flags of [["--password-stdin"], ["--yes"], []]) {
    const denied = await installation
      .launch([...args, ...flags, "--json"], false, replacement)
      .result();
    expect(denied.code).toBe(1);
    expect(JSON.parse(denied.stderr).error.code).toBe("INPUT_REQUIRED");
  }
  const argvPassword = await installation
    .launch([...args, "--password", replacement, "--yes", "--json"])
    .result();
  expect(argvPassword.code).toBe(1);
  expect(argvPassword.stdout + argvPassword.stderr).not.toContain(replacement);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const locked = await installation
    .launch(
      [...args, "--yes", "--password-stdin", "--json"],
      false,
      replacement,
    )
    .result();
  expect(locked.code).toBe(1);
  expect(locked.stderr).toContain("INSTALLATION_BUSY");
  expect(locked.stderr).toContain("Stop its server");
  const preservedPassword = await login(installation.url, identifier, password);
  expect(preservedPassword.status).toBe(200);
  const rejectedPassword = await login(
    installation.url,
    identifier,
    replacement,
  );
  expect(rejectedPassword.status).toBe(401);
  for (const path of ["/api/owner/recover", "/api/auth/reset-password"]) {
    const response = await fetch(`${installation.url}${path}`, {
      method: "POST",
      headers: {
        Origin: installation.url,
        "Content-Type": "application/json",
        "X-Patchbay-Request": "1",
      },
      body: JSON.stringify({ identifier, password: replacement }),
    });
    expect(response.status).toBe(404);
  }
});

test("recovery never creates an implicit Owner and browser help gives the supported stop recover restart login journey", async ({
  installation,
  page,
}) => {
  const { code } = await installation.bootstrapOwner("before-recovery");
  const absent = await installation
    .launch(
      [
        "owner",
        "recover",
        "--data-dir",
        installation.dataDir,
        "--yes",
        "--password-stdin",
        "--json",
      ],
      false,
      replacement,
    )
    .result();
  expect(absent.code).toBe(1);
  expect(absent.stderr).toContain("SETUP_REQUIRED");
  expect(absent.stderr).toContain("owner setup or owner bootstrap");
  const help = await installation
    .launch(["owner", "recover", "--help"])
    .result();
  expect(help.code).toBe(0);
  expect(help.stdout).toContain("patchbay owner recover --data-dir PATH");
  expect(help.stdout).toContain("--yes --password-stdin");
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const status = await installation.status();
  expect(status.setup).toBe("required");
  await page.goto(`${installation.url}/login`);
  await page.getByRole("link", { name: "Recover Owner access" }).click();
  await expect(
    page.getByText("patchbay owner recover --data-dir PATH", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("main")).toContainText("Stop Patchbay");
  await expect(page.locator("main")).toContainText("Restart Patchbay");
  await expect(page.getByRole("main").locator("input")).toHaveCount(0);
  for (const [name, width, height] of [
    ["desktop", 1280, 900],
    ["mobile", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    const contentWidth = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(contentWidth).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: test.info().outputPath(`recovery-${name}.png`),
      fullPage: true,
    });
  }
  const created = await fetch(`${installation.url}/api/owner/setup`, {
    method: "POST",
    headers: {
      Origin: installation.url,
      "Content-Type": "application/json",
      "X-Patchbay-Request": "1",
    },
    body: JSON.stringify({ code, identifier, password }),
  });
  expect(created.status).toBe(200);
});
