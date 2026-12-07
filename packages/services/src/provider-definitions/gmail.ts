import type { ProviderDefinition } from '@patchbay/contracts'

const scope = 'https://www.googleapis.com/auth/gmail.readonly'
const documentation = [
  {
    label: 'Gmail prerequisites and API enablement',
    url: 'https://developers.google.com/workspace/gmail/api/quickstart/nodejs',
  },
  {
    label: 'Google Web application OAuth',
    url: 'https://developers.google.com/identity/protocols/oauth2/web-server',
  },
  {
    label: 'Audience and seven-day Testing expiry',
    url: 'https://support.google.com/cloud/answer/15549945',
  },
  {
    label: 'Gmail scope categories',
    url: 'https://developers.google.com/workspace/gmail/api/auth/scopes',
  },
  {
    label: 'Restricted scope verification and server assessment',
    url: 'https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification',
  },
  {
    label: 'Verification exceptions',
    url: 'https://support.google.com/cloud/answer/13464323',
  },
  {
    label: 'Mailbox profile',
    url: 'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/getProfile',
  },
  {
    label: 'List messages',
    url: 'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list',
  },
  {
    label: 'Read message',
    url: 'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get',
  },
  {
    label: 'Read message attachment',
    url: 'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages.attachments/get',
  },
]
const userParameter = {
  name: 'userId',
  in: 'path',
  required: true,
  style: 'simple',
  explode: false,
  schema: { type: 'string', enum: ['me'] },
}
const messageSchema = {
  type: 'object',
  required: ['id'],
  properties: {
    id: { type: 'string' },
    threadId: { type: 'string' },
    snippet: { type: 'string' },
    payload: { type: 'object', additionalProperties: true },
  },
  additionalProperties: true,
}
export const gmailAttachmentPath = '/users/{userId}/messages/{messageId}/attachments/{id}'

// Release-owned supported projection based on the Gmail API references above.
// Public catalog receipts supply the release, seed digest and definition digest.
export const gmailDefinition = {
  schemaVersion: 1,
  providerId: 'gmail',
  revision: 2,
  name: 'Gmail',
  summary:
    'Identify the mailbox, search messages, and read messages and attachments using an operator-owned Google Web OAuth app.',
  documentation,
  setups: [
    {
      id: 'rest',
      profile: 'openapi-json-v1',
      requires: ['openapi-3.1', 'oauth-code-s256'],
      target: {
        baseUrl: 'https://gmail.googleapis.com/gmail/v1',
        securityScheme: 'GoogleOAuth',
        securitySelections: {},
        document: {
          openapi: '3.1.1',
          info: {
            title: 'Patchbay Gmail read projection',
            version: '2',
            description:
              'Patchbay projection of the Gmail v1 API. Known response fields are validated and additive JSON is preserved under Patchbay’s response limits. Attachment data is returned in a separate call.',
          },
          servers: [{ url: 'https://gmail.googleapis.com/gmail/v1' }],
          components: {
            securitySchemes: {
              GoogleOAuth: {
                type: 'oauth2',
                flows: {
                  authorizationCode: {
                    authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
                    tokenUrl: 'https://oauth2.googleapis.com/token',
                    scopes: { [scope]: 'Read Gmail messages and profile' },
                  },
                },
              },
            },
          },
          security: [{ GoogleOAuth: [scope] }],
          paths: {
            '/users/{userId}/profile': {
              get: {
                operationId: 'getMailboxProfile',
                summary: 'Identify the explicitly selected mailbox',
                description:
                  'Identity evidence is available only after this explicit permitted call; setup does not invoke it. Only the Owner establishes Read-only classification.',
                parameters: [userParameter],
                responses: {
                  '200': {
                    description: 'Mailbox profile envelope',
                    content: {
                      'application/json': {
                        schema: {
                          type: 'object',
                          required: ['emailAddress'],
                          properties: { emailAddress: { type: 'string' } },
                          additionalProperties: true,
                        },
                      },
                    },
                  },
                },
              },
            },
            '/users/{userId}/messages': {
              get: {
                operationId: 'listMessages',
                summary: 'Search or list one page of mailbox messages',
                description:
                  'Query filters are not a provider resource restriction. Request each nextPageToken explicitly; no automatic pagination. Only the Owner establishes Read-only classification.',
                parameters: [
                  userParameter,
                  {
                    name: 'q',
                    in: 'query',
                    style: 'form',
                    explode: true,
                    schema: { type: 'string' },
                  },
                  {
                    name: 'pageToken',
                    in: 'query',
                    style: 'form',
                    explode: true,
                    schema: { type: 'string' },
                  },
                  {
                    name: 'maxResults',
                    in: 'query',
                    style: 'form',
                    explode: true,
                    schema: { type: 'integer', minimum: 1, maximum: 100 },
                  },
                ],
                responses: {
                  '200': {
                    description: 'One page; an empty list may omit messages',
                    content: {
                      'application/json': {
                        schema: {
                          type: 'object',
                          properties: {
                            messages: {
                              type: 'array',
                              items: {
                                type: 'object',
                                additionalProperties: true,
                              },
                            },
                            nextPageToken: { type: 'string' },
                          },
                          additionalProperties: true,
                        },
                      },
                    },
                  },
                },
              },
            },
            '/users/{userId}/messages/{id}': {
              get: {
                operationId: 'getMessage',
                summary: 'Read message metadata or full MIME JSON',
                description:
                  'Choose metadata or full explicitly. Nested MIME/base64url and attachment references remain JSON; no attachment/link fetch, decoding or HTML rendering. Only the Owner establishes Read-only classification.',
                parameters: [
                  userParameter,
                  {
                    name: 'id',
                    in: 'path',
                    required: true,
                    style: 'simple',
                    explode: false,
                    schema: { type: 'string', minLength: 1 },
                  },
                  {
                    name: 'format',
                    in: 'query',
                    required: true,
                    style: 'form',
                    explode: true,
                    schema: { type: 'string', enum: ['metadata', 'full'] },
                  },
                ],
                responses: {
                  '200': {
                    description: 'Message envelope with preserved rich MIME JSON',
                    content: { 'application/json': { schema: messageSchema } },
                  },
                },
              },
            },
            [gmailAttachmentPath]: {
              get: {
                operationId: 'getAttachment',
                summary: 'Read a Gmail message attachment',
                description:
                  'Call getMessage with format full and find the attachment in the MIME payload, including nested parts. Use the Gmail message ID as messageId and the part’s body.attachmentId as id. Decode the returned data from base64url and use the MIME type and filename from the part. Use body.data directly when Gmail includes the bytes in the message.',
                parameters: [
                  userParameter,
                  {
                    name: 'messageId',
                    in: 'path',
                    required: true,
                    style: 'simple',
                    explode: false,
                    schema: { type: 'string', minLength: 1 },
                  },
                  {
                    name: 'id',
                    in: 'path',
                    required: true,
                    style: 'simple',
                    explode: false,
                    schema: { type: 'string', minLength: 1 },
                  },
                ],
                responses: {
                  '200': {
                    description: 'Attachment size in bytes and base64url data',
                    content: {
                      'application/json': {
                        schema: {
                          type: 'object',
                          required: ['size'],
                          properties: {
                            size: { type: 'integer', minimum: 0 },
                            data: { type: 'string' },
                          },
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
        type: 'oauth-code',
        setup: {
          appId: 'gmail-web-app',
          issuer: 'https://accounts.google.com',
          metadataEndpoint: 'https://accounts.google.com/.well-known/openid-configuration',
          pkceS256: true,
          issuerResponseParameterSupported: true,
          authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
          tokenEndpoint: 'https://oauth2.googleapis.com/token',
          registration: 'preregistered',
          clientAuthMethod: 'client_secret_post',
          scopes: [scope],
          authorizationParameters: {
            access_type: 'offline',
            prompt: 'consent select_account',
            include_granted_scopes: 'false',
          },
          ignoredCallbackParameters: ['authuser', 'scope', 'prompt'],
        },
      },
      guidance: {
        prerequisites: [
          {
            id: 'account-api',
            text: 'Use a Google account with Gmail enabled and enable gmail.googleapis.com in your operator-owned Google Cloud project. Personal External and organization Workspace Internal eligibility is conditional on audience and administrator policies; no hosted MCP preview membership is required.',
            values: [],
            documentation: documentation[0],
          },
          {
            id: 'separate-projects',
            text: 'Prefer separate Cloud PROJECTS and Web OAuth clients for Gmail and Calendar. Separate client IDs in one project do not establish grant/revocation isolation. Explicit app/project reuse is supported with known coupling; there is no shared Patchbay OAuth broker.',
            values: [],
            documentation: documentation[1],
          },
          {
            id: 'audience',
            text: "Configure Auth Platform Branding/contact, Audience and Data Access. Personal accounts require External. Internal requires an organization-owned project and that organization's users; Workspace admins/account protection can deny consent. Add intended test users for External Testing.",
            values: [],
            documentation: documentation[2],
          },
        ],
        steps: [
          {
            id: 'web-client',
            text: "Create a confidential Web application client. Keep this recipe's appId as the local app/issuer binding and register exactly the callback shown by Patchbay at the current canonical origin. A different appId requires a reviewed local fork or Provider revision; enter your own registered client ID and secret. Review production HTTPS/Google redirect rules; localhost success does not verify the intended origin. Put the client secret only in protected Owner input or private CLI stdin.",
            values: ['origin', 'callback', 'clientId'],
            documentation: documentation[1],
          },
          {
            id: 'scope',
            text: 'Request only gmail.readonly. It is restricted and grants mailbox-wide read access including message bodies, not only a label/query. No send, compose, modify, mail.google.com or OIDC identity scopes are requested. Review the actual console scope category and publishing/verification requirements.',
            values: ['scopes'],
            documentation: documentation[3],
          },
          {
            id: 'metadata',
            text: 'Keep the selected metadataEndpoint.url https://accounts.google.com/.well-known/openid-configuration with public network access when saving app setup. Validate the advertised exact issuer, S256, client_secret_post and authorization-response iss; keep the pinned authorization/token endpoints. Do not add an MCP resource indicator or login_hint identity claim.',
            values: [],
            documentation: documentation[1],
          },
          {
            id: 'consent',
            text: "Authorize in the initiating Owner browser with offline access, consent plus account selection and include_granted_scopes=false. Review returned scopes, expiry and refresh availability (or not reported), then explicitly confirm this Connection's new grant. Setup/probe never invokes a provider tool; identify the mailbox only through an explicit permitted profile call.",
            values: [],
            documentation: documentation[6],
          },
        ],
        caveats: [
          'External Testing authorizations and refresh tokens expire seven days after consent; listed test users, audience and administrator restrictions apply. Testing success cannot promise indefinite unattended use.',
          'In Production publishing is separate from verification. Personal use with fewer than 100 users or organization-internal use may qualify for an exception, with applicable warnings/caps; self-hosting or few downstream consumers does not establish that exception. The operator must verify actual eligibility.',
          'Gmail readonly is restricted. Non-exempt public use can require verification and a server security assessment when data passes through Patchbay and onward to consumers. Local installation and disabled payload logs do not establish exemption or compliance.',
          'Local Connection IDs, labels and attempts are independent, but Google can combine/revoke project/account grants across client IDs and external copies. include_granted_scopes=false cannot prove disjoint refresh families or narrow an already broad token. Broader returned scopes never add operations or Access Group grants; missing required scopes disable affected tools.',
          "A fresh grant without a refresh token lasts only its access-token lifetime; reconnect is required before claiming unattended use. Missing expiry/scopes are not reported, never inferred from opaque tokens. Never borrow another Connection's token. Refresh is serialized per normal grant; an omitted replacement retains only that same grant's refresh token.",
          'Invalid grant/client, expired Testing consent, administrator policy denial or uncertain refresh requires fresh reconnect, without automatic browser consent, scope union or tool replay. Google may also revoke grants after inactivity, account/password changes or token limits. Local disconnect/delete never silently revokes the provider; explicit external revocation may invalidate known same-project/account Connections and unknown external copies.',
          'Use userId me for profile, message list, metadata or full message reads, and attachment retrieval. Request each page and attachment explicitly. Use the MIME part metadata and decode base64url attachment data in your client. Patchbay’s response limits apply. Only the Owner establishes Read-only classification.',
          'Normal restart preserves valid grants; D7 restore requires fresh authorization and repair. Actual account eligibility, app/callback/consent, requested/returned scope/refresh and real Gmail plus Calendar calls remain H3 #38. Either unverified service keeps H3 open.',
        ],
        documentation,
      },
    },
  ] satisfies [ProviderDefinition['setups'][number]],
} satisfies ProviderDefinition
