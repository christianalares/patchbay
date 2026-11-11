import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { consumerInstallation } from "./consumer-installation.js";
import { expect } from "./installation.js";

export async function slackFixture() {
  const calls: {
    method: string;
    body: URLSearchParams;
    cookie: string | undefined;
  }[] = [];
  let releaseAuth = () => {};
  const controls = {
    mode: "ok",
    user: "U12345678",
    team: "T12345678",
    releaseAuth: () => releaseAuth(),
  };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.from(chunk));
    }
    const body = new URLSearchParams(Buffer.concat(chunks).toString());
    const method = req.url?.slice("/api/".length) ?? "";
    calls.push({ method, body, cookie: req.headers.cookie });
    if (controls.mode === "hold-auth" && method === "auth.test") {
      await new Promise<void>((resolve) => {
        releaseAuth = resolve;
      });
    }
    if (controls.mode === "redirect") {
      res
        .writeHead(302, { Location: "https://foreign.example/api/auth.test" })
        .end();
      return;
    }
    if (controls.mode === "disconnect" && method !== "auth.test") {
      req.socket.destroy();
      return;
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (controls.mode === "rate-limit" && method !== "auth.test") {
      res
        .writeHead(429, { "Retry-After": "1" })
        .end('{"ok":false,"error":"ratelimited"}');
      return;
    }
    if (controls.mode === "expired") {
      res.end('{"ok":false,"error":"invalid_auth"}');
      return;
    }
    if (controls.mode === "large" && method !== "auth.test") {
      res.end(JSON.stringify({ ok: true, value: "a".repeat(4 * 1024 * 1024) }));
      return;
    }
    if (controls.mode === "deep" && method !== "auth.test") {
      res.end(`{"ok":true,"value":${"[".repeat(40)}0${"]".repeat(40)}}`);
      return;
    }
    res.end(
      JSON.stringify(
        method === "auth.test"
          ? { ok: true, team_id: controls.team, user_id: controls.user }
          : {
              ok: true,
              messages: [{ text: "Controlled Slack response" }],
              canary: body.get("token"),
              cookie: req.headers.cookie,
              encodedToken: encodeURIComponent(body.get("token") ?? ""),
            },
      ),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing Slack fixture address");
  }
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    calls,
    controls,
    session: {
      workspaceUrl: origin,
      teamId: controls.team,
      userId: controls.user,
      xoxc: "xoxc-session+credential/canary=",
      xoxd: "xoxd-session+cookie/canary=",
    },
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

export async function slackHarness(
  installation: Parameters<typeof consumerInstallation>[0],
) {
  const upstream = await slackFixture();
  const app = await consumerInstallation(installation);
  await app.server.stop();
  const profileDir = join(installation.directory, "slackcli");
  const profileFile = join(profileDir, "workspaces.json");
  await mkdir(profileDir, { mode: 0o700 });
  async function writeProfiles(extra = "") {
    await writeFile(
      profileFile,
      JSON.stringify({
        workspaces: {
          work: {
            auth_type: "browser",
            secret_backend: "file",
            workspace_id: upstream.session.teamId,
            workspace_name: `Controlled Work${extra}`,
            workspace_url: upstream.origin,
            user_id: upstream.session.userId,
            xoxc_token: upstream.session.xoxc,
            xoxd_token: upstream.session.xoxd,
          },
        },
      }),
      { mode: 0o600 },
    );
  }
  await writeProfiles();
  const args = [
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-catalog",
    "--slackcli-file",
    profileFile,
  ];
  let server = installation.serve(args);
  await server.ready();
  async function request(path: string, input?: unknown, method?: string) {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method: method ?? (input === undefined ? "GET" : "POST"),
        headers: app.headers,
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      },
    );
    const body = await response.json();
    return { status: response.status, body };
  }
  async function connect(name = "Slack Work") {
    const result = await request("connections/slack-session", {
      ...upstream.session,
      name,
    });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    return result.body;
  }
  return {
    ...app,
    upstream,
    request,
    connect,
    profileDir,
    profileFile,
    writeProfiles,
    stop: async () => {
      await server.stop();
    },
    restart: async () => {
      await server.stop();
      server = installation.serve(args);
      await server.ready();
    },
    close: async () => {
      await server.stop();
      await upstream.close();
    },
  };
}
