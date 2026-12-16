import { gmailReadWriteSetupId, type ProviderDefinition } from '@patchbay/contracts'
import { z } from 'zod'
import { gmailDefinition } from './gmail.js'

const [gmailReadOnly] = gmailDefinition.setups
const gmailModifyScope = 'https://www.googleapis.com/auth/gmail.modify'
export const gmailReadWriteAppId = 'gmail-read-write-web-app'
export const gmailSendPath = '/users/me/messages/send'
export const gmailArchivePath = '/users/me/threads/{id}/modify'
export const gmailSendResponseFields = 'id,threadId'
export const gmailArchiveResponseFields = 'id'
export const gmailApiBaseUrl = gmailReadOnly.target.baseUrl

const address = z.email().max(254)
export const gmailSendBody = z.strictObject({
  from: address,
  to: z.array(address).min(1).max(25),
  cc: z.array(address).max(25).optional(),
  bcc: z.array(address).max(25).optional(),
  subject: z
    .string()
    .min(1)
    .max(250)
    .regex(/^[^\r\n]+$/),
  text: z.string().min(1).max(30000),
})

const { $schema: _schemaDialect, ...sendSchema } = z.toJSONSchema(gmailSendBody)

const envelope = {
  description: 'Gmail message or thread identifier',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: { id: { type: 'string' }, threadId: { type: 'string' } },
        required: ['id'],
        additionalProperties: true,
      },
    },
  },
}

function responseFields(fields: string) {
  return {
    name: 'fields',
    in: 'query',
    style: 'form',
    explode: true,
    schema: { type: 'string', const: fields, default: fields },
  }
}

export const gmailReadWriteSetup: ProviderDefinition['setups'][number] = {
  ...gmailReadOnly,
  id: gmailReadWriteSetupId,
  target: {
    ...gmailReadOnly.target,
    document: {
      ...gmailReadOnly.target.document,
      info: {
        title: 'Patchbay Gmail read and write projection',
        version: '1',
      },
      components: {
        securitySchemes: {
          GoogleOAuth: {
            type: 'oauth2',
            flows: {
              authorizationCode: {
                authorizationUrl: gmailReadOnly.authentication.setup.authorizationEndpoint,
                tokenUrl: gmailReadOnly.authentication.setup.tokenEndpoint,
                scopes: { [gmailModifyScope]: 'Read and modify Gmail and send messages' },
              },
            },
          },
        },
      },
      security: [{ GoogleOAuth: [gmailModifyScope] }],
      paths: {
        ...gmailReadOnly.target.document.paths,
        [gmailSendPath]: {
          post: {
            operationId: 'sendEmail',
            summary:
              'Send a plain-text email from the authorized Gmail mailbox or a send-as alias.',
            parameters: [responseFields(gmailSendResponseFields)],
            requestBody: {
              required: true,
              content: { 'application/json': { schema: sendSchema } },
            },
            responses: { '200': envelope },
          },
        },
        [gmailArchivePath]: {
          post: {
            operationId: 'archiveThread',
            summary: 'Archive a Gmail thread by removing its Inbox label.',
            parameters: [
              responseFields(gmailArchiveResponseFields),
              {
                name: 'id',
                in: 'path',
                required: true,
                style: 'simple',
                explode: false,
                schema: { type: 'string', minLength: 1 },
              },
            ],
            responses: { '200': envelope },
          },
        },
      },
    },
  },
  authentication: {
    ...gmailReadOnly.authentication,
    setup: {
      ...gmailReadOnly.authentication.setup,
      appId: gmailReadWriteAppId,
      scopes: [gmailModifyScope],
    },
  },
  guidance: {
    ...gmailReadOnly.guidance,
    prerequisites: [
      ...gmailReadOnly.guidance.prerequisites,
      {
        id: 'gmail-write-access',
        text: 'Search, read, send and archive mail with this Connection.',
        values: [],
      },
    ],
    steps: [
      {
        id: 'connect-gmail',
        text: 'Register the displayed redirect URI on a Google Web application OAuth client. Choose the Gmail mailbox and approve gmail.modify for search, reading, sending and archiving.',
        values: ['callback', 'scopes'],
      },
    ],
    caveats: [
      'gmail.modify is a restricted Google scope. Workspace grants determine which tools each client can use.',
    ],
  },
}
