import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { googleProviderHarness } from "./google-provider.js";
import { upstreamOAuthFixture } from "./upstream-oauth.js";

export const calendarScopes = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events.readonly",
];
export async function calendarFixture() {
  const oauth = await upstreamOAuthFixture();
  oauth.controls.scope = calendarScopes.join(" ");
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
      output = { error: { message: "calendar-error-content-canary" } };
    } else if (output === undefined) {
      if (url.pathname.endsWith("/calendarList")) {
        output = url.searchParams.has("pageToken")
          ? {}
          : {
              items: [{ id: `${account}@example.test`, accessRole: "reader" }],
              nextPageToken: "next + page",
              future: { preserved: true },
            };
      } else if (url.pathname.endsWith("/events")) {
        output = url.searchParams.has("pageToken")
          ? {}
          : {
              items: [
                {
                  id: `${account}-all-day`,
                  summary: "calendar-summary-content-canary",
                  start: { date: "2026-10-25" },
                  end: { date: "2026-10-26" },
                  recurrence: ["RRULE:FREQ=YEARLY"],
                },
                {
                  id: `${account}-timed`,
                  start: {
                    dateTime: "2026-10-25T01:30:00+02:00",
                    timeZone: "Europe/Stockholm",
                  },
                  end: {
                    dateTime: "2026-10-25T02:30:00+01:00",
                    timeZone: "Europe/Stockholm",
                  },
                },
                { id: `${account}-cancelled`, status: "cancelled" },
              ],
              nextPageToken: "events + next",
            };
      } else {
        output = {
          id: decodeURIComponent(url.pathname.split("/").at(-1) ?? ""),
          status: "cancelled",
          recurringEventId: `${account}-recurring`,
          originalStartTime: { date: "2026-10-25" },
          description: "calendar-description-content-canary",
          future: { preserve: [null, true, { nested: "JSON" }] },
          htmlLink: `${oauth.origin}/never-follow-event-link`,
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
    endpoint: `http://127.0.0.1:${address.port}/calendar/v3`,
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
      await oauth.close();
    },
  };
}
export function calendarHarness(
  installation: Parameters<typeof googleProviderHarness>[0],
) {
  return googleProviderHarness(
    installation,
    "calendar",
    "Calendar",
    "account-accessible calendars; label does not restrict resources",
    calendarFixture,
  );
}
