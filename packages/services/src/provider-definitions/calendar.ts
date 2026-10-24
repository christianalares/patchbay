import type { ProviderDefinition } from "@patchbay/contracts";

const calendarListScope =
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const eventsScope = "https://www.googleapis.com/auth/calendar.events.readonly";
const documentation = [
  {
    label: "Calendar prerequisites and API enablement",
    url: "https://developers.google.com/workspace/calendar/api/quickstart/nodejs",
  },
  {
    label: "Google Web application OAuth",
    url: "https://developers.google.com/identity/protocols/oauth2/web-server",
  },
  {
    label: "Audience and seven-day Testing expiry",
    url: "https://support.google.com/cloud/answer/15549945",
  },
  {
    label: "Calendar scope meanings",
    url: "https://developers.google.com/workspace/calendar/api/auth",
  },
  {
    label: "Sensitive scope verification",
    url: "https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification",
  },
  {
    label: "Verification exceptions",
    url: "https://support.google.com/cloud/answer/13464323",
  },
  {
    label: "Subscribed calendars",
    url: "https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/list",
  },
  {
    label: "List events",
    url: "https://developers.google.com/workspace/calendar/api/v3/reference/events/list",
  },
  {
    label: "Read event",
    url: "https://developers.google.com/workspace/calendar/api/v3/reference/events/get",
  },
  {
    label: "Event JSON semantics",
    url: "https://developers.google.com/workspace/calendar/api/v3/reference/events",
  },
];
const calendarParameter = {
  name: "calendarId",
  in: "path",
  required: true,
  style: "simple",
  explode: false,
  description:
    "Nonempty calendar ID; primary selects the account's primary calendar. This argument is not a resource restriction.",
  schema: { type: "string", minLength: 1 },
};
const pageParameters = [
  {
    name: "pageToken",
    in: "query",
    style: "form",
    explode: true,
    schema: { type: "string" },
  },
  {
    name: "maxResults",
    in: "query",
    style: "form",
    explode: true,
    schema: { type: "integer", minimum: 1, maximum: 100 },
  },
];
const listResponse = {
  "200": {
    description: "One page; an empty list may omit items",
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: {
            items: {
              type: "array",
              items: { type: "object", additionalProperties: true },
            },
            nextPageToken: { type: "string" },
          },
          additionalProperties: true,
        },
      },
    },
  },
};

// Release-owned supported projection, reviewed 2026-10-24 against these sources.
// Public catalog receipts supply the release, seed digest and definition digest.
export const calendarDefinition = {
  schemaVersion: 1,
  providerId: "calendar",
  revision: 1,
  name: "Calendar",
  summary:
    "List subscribed calendars and list/read event JSON using an operator-owned Google Web OAuth app. Bounded Patchbay Calendar v3 REST projection; actual account and consent verification remains H3.",
  documentation,
  setups: [
    {
      id: "rest",
      profile: "openapi-json-v1",
      requires: ["openapi-3.1", "oauth-code-s256"],
      target: {
        baseUrl: "https://www.googleapis.com/calendar/v3",
        securityScheme: "GoogleOAuth",
        securitySelections: {},
        document: {
          openapi: "3.1.1",
          info: {
            title: "Patchbay Calendar read projection",
            version: "1",
            description:
              "Manually maintained Patchbay revision 1, reviewed 2026-10-24 against official Calendar v3 references. Not an official Google schema or full API/semantic validation. Known response-envelope fields are validated while additive rich JSON stays unchanged under global byte/depth limits. No writes, ACL, implicit pagination, secondary fetches, flattening, time-zone conversion or automatic recurrence expansion across requests.",
          },
          servers: [{ url: "https://www.googleapis.com/calendar/v3" }],
          components: {
            securitySchemes: {
              GoogleOAuth: {
                type: "oauth2",
                flows: {
                  authorizationCode: {
                    authorizationUrl:
                      "https://accounts.google.com/o/oauth2/v2/auth",
                    tokenUrl: "https://oauth2.googleapis.com/token",
                    scopes: {
                      [calendarListScope]: "Read subscribed calendar list",
                      [eventsScope]: "Read events on accessible calendars",
                    },
                  },
                },
              },
            },
          },
          security: [{ GoogleOAuth: [calendarListScope, eventsScope] }],
          paths: {
            "/users/me/calendarList": {
              get: {
                operationId: "listCalendars",
                summary: "List one page of subscribed calendars",
                description:
                  "Request each nextPageToken explicitly; no automatic pagination. Only the Owner establishes Read-only classification.",
                parameters: pageParameters,
                responses: listResponse,
              },
            },
            "/calendars/{calendarId}/events": {
              get: {
                operationId: "listEvents",
                summary: "Search or list one page of calendar events",
                description:
                  "Calendar and query choices are not provider resource restrictions. Omitted options stay absent. singleEvents true asks Google for instances on this page; Patchbay never expands recurrence or follows pages. Dates, date-times, time zones, recurrence and cancelled event JSON stay unchanged. Only the Owner establishes Read-only classification.",
                parameters: [
                  calendarParameter,
                  ...pageParameters,
                  {
                    name: "q",
                    in: "query",
                    style: "form",
                    explode: true,
                    schema: { type: "string" },
                  },
                  ...["timeMin", "timeMax"].map((name) => {
                    return {
                      name,
                      in: "query",
                      style: "form",
                      explode: true,
                      description:
                        "RFC 3339 date-time string validated by Google; format is annotation only in Patchbay.",
                      schema: { type: "string", format: "date-time" },
                    };
                  }),
                  {
                    name: "singleEvents",
                    in: "query",
                    style: "form",
                    explode: true,
                    schema: { type: "boolean", enum: [true] },
                  },
                ],
                responses: listResponse,
              },
            },
            "/calendars/{calendarId}/events/{eventId}": {
              get: {
                operationId: "getEvent",
                summary: "Read one event as rich JSON",
                description:
                  "Preserve all-day dates, date-times/time zones, recurrence and cancelled events without conversion or secondary requests. Only the Owner establishes Read-only classification.",
                parameters: [
                  calendarParameter,
                  {
                    name: "eventId",
                    in: "path",
                    required: true,
                    style: "simple",
                    explode: false,
                    schema: { type: "string", minLength: 1 },
                  },
                ],
                responses: {
                  "200": {
                    description: "Event envelope with preserved rich JSON",
                    content: {
                      "application/json": {
                        schema: {
                          type: "object",
                          required: ["id"],
                          properties: { id: { type: "string" } },
                          additionalProperties: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      authentication: {
        type: "oauth-code",
        setup: {
          appId: "calendar-web-app",
          issuer: "https://accounts.google.com",
          metadataEndpoint:
            "https://accounts.google.com/.well-known/openid-configuration",
          pkceS256: true,
          issuerResponseParameterSupported: true,
          authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
          tokenEndpoint: "https://oauth2.googleapis.com/token",
          registration: "preregistered",
          clientAuthMethod: "client_secret_post",
          scopes: [calendarListScope, eventsScope],
          authorizationParameters: {
            access_type: "offline",
            prompt: "consent select_account",
            include_granted_scopes: "false",
          },
          ignoredCallbackParameters: ["authuser", "scope", "prompt"],
        },
      },
      guidance: {
        prerequisites: [
          {
            id: "account-api",
            text: "Use a Google account with Calendar enabled and enable calendar-json.googleapis.com in your operator-owned Google Cloud project. Gmail is not required. Personal External and Workspace Internal eligibility depends on audience and administrator policies; no hosted MCP preview membership is required.",
            values: [],
            documentation: documentation[0],
          },
          {
            id: "separate-projects",
            text: "Prefer separate Cloud PROJECTS and Web OAuth clients for Calendar and Gmail. Separate client IDs in one project do not establish grant/revocation isolation. Explicit app/project reuse is supported with known coupling; there is no shared Patchbay OAuth broker.",
            values: [],
            documentation: documentation[1],
          },
          {
            id: "audience",
            text: "Configure Auth Platform Branding/contact, Audience and Data Access. Personal accounts require External. Internal requires an organization-owned project and that organization's users; Workspace admins/account protection can deny consent. Add intended test users for External Testing.",
            values: [],
            documentation: documentation[2],
          },
        ],
        steps: [
          {
            id: "web-client",
            text: "Create a confidential Web application client. Keep this recipe's appId as the local app/issuer binding and register exactly the callback shown by Patchbay at the current canonical origin. A different appId requires a reviewed local fork or Provider revision; enter your own registered client ID and secret. Review production HTTPS/Google redirect rules; localhost success does not verify the intended origin. Put the client secret only in protected Owner input or private CLI stdin.",
            values: ["origin", "callback", "clientId"],
            documentation: documentation[1],
          },
          {
            id: "scope",
            text: "Request only calendar.calendarlist.readonly and calendar.events.readonly. They allow subscribed-calendar listing and event reads across account-accessible calendars, not per-calendar consent. A caller-supplied calendarId is not a resource restriction. No write, ACL, broad calendar or OIDC identity scopes are requested. Review sensitive-data scope categories and actual publishing/verification requirements.",
            values: ["scopes"],
            documentation: documentation[3],
          },
          {
            id: "metadata",
            text: "Keep the selected metadataEndpoint.url https://accounts.google.com/.well-known/openid-configuration with public network access when saving app setup. Validate the advertised exact issuer, S256, client_secret_post and authorization-response iss; keep the pinned authorization/token endpoints. Do not add an MCP resource indicator or login_hint identity claim.",
            values: [],
            documentation: documentation[1],
          },
          {
            id: "consent",
            text: "Authorize in the initiating Owner browser with offline access, consent plus account selection and include_granted_scopes=false. Review returned scopes, expiry and refresh availability (or not reported), then explicitly confirm this Connection's new grant. Account labels remain unverified: selected Calendar scopes establish no OIDC identity. Setup/probe never invokes a provider tool; inspect actual calendar/event resources only through explicit permitted calls.",
            values: [],
            documentation: documentation[6],
          },
        ],
        caveats: [
          "External Testing authorizations and refresh tokens expire seven days after consent; listed test users, audience and administrator restrictions apply. Testing success cannot promise indefinite unattended use.",
          "In Production publishing is separate from verification. Personal use with fewer than 100 users or organization-internal use may qualify for an exception, with applicable warnings/caps; self-hosting or few downstream consumers does not establish that exception. The operator must verify actual eligibility and applicable sensitive-scope requirements.",
          "Local Connection IDs, labels and attempts are independent, but Google can combine/revoke project/account grants across client IDs and external copies. include_granted_scopes=false cannot prove disjoint refresh families or narrow an already broad token. Broader returned scopes never add operations or Access Group grants; missing required scopes disable affected tools. Same-account Calendar Connections can reach overlapping resources.",
          "A fresh grant without a refresh token lasts only its access-token lifetime; reconnect is required before claiming unattended use. Missing expiry/scopes are not reported, never inferred from opaque tokens. Never borrow another Connection's token. Refresh is serialized per normal grant; an omitted replacement retains only that same grant's refresh token.",
          "Invalid grant/client, expired Testing consent, administrator policy denial or uncertain refresh requires fresh reconnect, without automatic browser consent, scope union or tool replay. Google may also revoke grants after inactivity, account changes or token limits. Local disconnect/delete never silently revokes the provider; explicit external revocation may invalidate known same-project/account Connections and unknown external copies.",
          "Exactly calendar list, event list and event get JSON are supported. All selected operations require OAuth, with no API-key/public no-auth fallback. Request pages explicitly; no writes, ACL, flattening, time-zone conversion, automatic recurrence walk or secondary fetch. Partial envelope validation preserves additive rich JSON within global byte/depth limits. Only the Owner establishes Read-only classification.",
          "Normal restart preserves valid grants; D7 restore requires fresh authorization and repair. Actual account eligibility, app/callback/consent, requested/returned scope/refresh and real Gmail plus Calendar calls remain H3 #38. Either unverified service keeps H3 open.",
        ],
        documentation,
      },
    },
  ],
} satisfies ProviderDefinition;
