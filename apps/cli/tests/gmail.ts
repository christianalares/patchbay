import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { googleProviderHarness } from "./google-provider.js";
import { upstreamOAuthFixture } from "./upstream-oauth.js";

export const gmailScope = "https://www.googleapis.com/auth/gmail.readonly";
export async function gmailFixture() {
  const oauth = await upstreamOAuthFixture();
  oauth.controls.scope = gmailScope;
  oauth.controls.uniqueTokens = true;
  const calls: {
    url: string;
    method: string;
    body: string;
    headers: IncomingHttpHeaders;
    account: string | undefined;
  }[] = [];
  const controls = { status: 200, lost: false, output: undefined as unknown };
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) {
      body += chunk;
    }
    const token = (request.headers.authorization ?? "").replace(/^Bearer /, "");
    const account = oauth.accessTokens.get(token);
    calls.push({
      url: request.url ?? "",
      method: request.method ?? "",
      body,
      headers: request.headers,
      account,
    });
    if (controls.lost) {
      response.destroy();
      return;
    }
    const url = new URL(request.url ?? "", "http://fixture.invalid");
    const status = account ? controls.status : 401;
    let output: unknown = controls.output;
    if (status !== 200) {
      output = { error: { message: "gmail-error-content-canary" } };
    } else if (output === undefined) {
      if (url.pathname.endsWith("/profile")) {
        output = {
          emailAddress: `${account}@example.test`,
          historyId: "1",
          extra: { preserved: true },
        };
      } else if (url.pathname.endsWith("/messages")) {
        output = url.searchParams.has("pageToken")
          ? {}
          : {
              messages: [{ id: `${account}-message +`, threadId: "thread-1" }],
              nextPageToken: "next + page",
              resultSizeEstimate: 1,
            };
      } else {
        output = {
          id: decodeURIComponent(url.pathname.split("/").at(-1) ?? ""),
          threadId: "thread-1",
          snippet: "gmail-snippet-content-canary",
          payload: {
            mimeType: "multipart/mixed",
            headers: [
              { name: "Subject", value: "gmail-subject-content-canary" },
            ],
            ...(url.searchParams.get("format") === "full"
              ? {
                  parts: [
                    {
                      mimeType: "text/html",
                      body: {
                        data: "PGI-Z21haWwtYm9keS1jb250ZW50LWNhbmFyeTwvYj4_",
                        size: 32,
                      },
                    },
                    {
                      filename: "report.pdf",
                      body: {
                        attachmentId: "never-fetch-attachment",
                        size: 1234,
                      },
                    },
                  ],
                }
              : {}),
          },
          future: { preserve: [null, true, { nested: "JSON" }] },
        };
      }
    }
    response
      .writeHead(status, { "Content-Type": "application/json" })
      .end(JSON.stringify(output));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing fixture listener");
  }
  return {
    oauth,
    calls,
    controls,
    endpoint: `http://127.0.0.1:${address.port}/gmail/v1`,
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
      await oauth.close();
    },
  };
}
export function gmailHarness(
  installation: Parameters<typeof googleProviderHarness>[0],
) {
  return googleProviderHarness(
    installation,
    "gmail",
    "Gmail",
    "mailbox-wide fixture grant",
    gmailFixture,
  );
}
