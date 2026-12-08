import { createDecipheriv, createPrivateKey, hkdfSync } from 'node:crypto'
import { z } from 'zod'
import { consumerSecrets } from './consumer-secrets.js'
import { restoreFailure, restoreJson } from './restore-format.js'
import { restoredConsumerRecordSchema } from './restore-records.js'

function plaintext(
  value: string,
  encryptionKey: Buffer,
  aad: unknown[] | Buffer,
  encoding: 'base64' | 'base64url',
) {
  const parts = z
    .tuple([z.string(), z.string(), z.string()])
    .parse(restoreJson(Buffer.from(value), 2))
  const bytes = parts.map((part) => {
    const decoded = Buffer.from(part, encoding)

    if (decoded.toString(encoding) !== part) {
      throw restoreFailure()
    }

    return decoded
  })
  const [nonce, encrypted, tag] = bytes

  if (!nonce || !encrypted || !tag || nonce.length !== 12 || tag.length !== 16) {
    throw restoreFailure()
  }

  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, nonce, {
    authTagLength: 16,
  })
  decipher.setAAD(Buffer.isBuffer(aad) ? aad : Buffer.from(JSON.stringify(aad)))
  decipher.setAuthTag(tag)

  return Buffer.concat([decipher.update(encrypted), decipher.final()])
}
function boundedObject(value: unknown) {
  return z.record(z.string().max(1024), z.unknown()).parse(value)
}
function protocolPayload(model: string, value: unknown, personal: boolean) {
  const payload = boundedObject(value)
  if (model === 'Keys') {
    const keys = z
      .strictObject({
        keys: z.array(z.record(z.string(), z.unknown())).min(1).max(2),
        cookies: z
          .array(z.string().regex(/^[A-Za-z0-9_-]{43}$/))
          .min(1)
          .max(2),
      })
      .parse(payload)
    for (const jwk of keys.keys) {
      if (
        jwk.kty !== 'RSA' ||
        jwk.alg !== 'RS256' ||
        jwk.use !== 'sig' ||
        typeof jwk.kid !== 'string' ||
        jwk.kid.length > 128
      ) {
        throw restoreFailure('BACKUP_INCOMPATIBLE')
      }

      const privateKey = createPrivateKey({ key: jwk, format: 'jwk' })

      if (privateKey.asymmetricKeyDetails?.modulusLength !== 2048) {
        throw restoreFailure()
      }
    }
  } else if (model === 'Client') {
    z.object({
      client_id: z.string().min(1).max(2048),
      redirect_uris: z.array(z.url().max(2048)).min(1).max(10),
      token_endpoint_auth_method: z.enum(['none', 'client_secret_basic', 'client_secret_post']),
      grant_types: z.array(z.enum(['authorization_code', 'refresh_token'])).max(2),
      response_types: z.array(z.literal('code')).length(1),
      client_secret: z.string().max(4096).optional(),
    }).parse(payload)
  } else if (model === 'PersonalInteraction' && personal) {
    const interaction = z
      .strictObject({
        nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
        userId: z.string().min(1).max(128).optional(),
        sessionId: z.string().min(1).max(128).optional(),
        done: z.boolean(),
      })
      .parse(payload)

    if ((interaction.userId === undefined) !== (interaction.sessionId === undefined)) {
      throw restoreFailure()
    }
  } else if (model === 'BrowserBundle' && !personal) {
    z.strictObject({
      entries: z
        .array(
          z.strictObject({
            groupId: z.uuid(),
            generation: z.int().positive(),
            expiresAt: z.int().nonnegative(),
            id: z.string().max(128),
          }),
        )
        .max(2000),
    }).parse(payload)
  } else if (model === 'EnrollmentInteraction' && !personal) {
    z.strictObject({
      nonce: z.string().max(128),
      groupId: z.uuid(),
      generation: z.int().positive(),
      clientId: z.string().max(2048),
      redirect: z.url().max(2048),
      resource: z.url().max(2048),
      done: z.boolean(),
    }).parse(payload)
  } else if (['AccessToken', 'RefreshToken', 'AuthorizationCode'].includes(model)) {
    z.object({
      grantId: z.string().min(1).max(2048),
      clientId: z.string().min(1).max(2048),
      accountId: z.string().min(1).max(512),
    }).parse(payload)
  } else if (model === 'Grant') {
    z.object({
      clientId: z.string().min(1).max(2048),
      accountId: z.string().min(1).max(512),
    }).parse(payload)
  } else if (model === 'Interaction') {
    const common = {
      params: z.record(z.string(), z.unknown()),
      patchbayAccountId: personal ? z.never().optional() : z.string().min(1).max(512),
    }
    const identifier = z.string().min(1).max(2048)
    if (!personal && typeof payload.uid === 'string') {
      z.object({ ...common, uid: identifier }).parse(payload)
    } else {
      z.strictObject({
        ...common,
        kind: z.literal('Interaction'),
        iat: z.int().nonnegative(),
        exp: z.int().nonnegative(),
        jti: identifier,
        session: z.record(z.string(), z.unknown()).optional(),
        prompt: z.record(z.string(), z.unknown()),
        result: z.record(z.string(), z.unknown()).optional(),
        returnTo: z.string().min(1).max(4096),
        trusted: z.array(z.string().max(2048)).optional(),
        grantId: identifier.optional(),
        lastSubmission: z.record(z.string(), z.unknown()).optional(),
        deviceCode: identifier.optional(),
        cid: identifier.optional(),
        parJti: identifier.optional(),
      }).parse(payload)
    }
  } else if (model === 'Session') {
    z.strictObject({
      kind: z.literal('Session'),
      jti: z.string().min(1).max(2048),
      iat: z.int().nonnegative(),
      exp: z.int().nonnegative(),
      uid: z.string().min(1).max(2048),
      acr: z.string().max(2048).optional(),
      amr: z.array(z.string().max(2048)).max(32).optional(),
      accountId: z.string().max(512).optional(),
      loginTs: z.int().nonnegative().optional(),
      transient: z.boolean().optional(),
      state: z.record(z.string(), z.unknown()).optional(),
      authorizations: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
    }).parse(payload)
  } else {
    throw restoreFailure('BACKUP_INCOMPATIBLE')
  }

  return payload
}
export function validateRestoredConsumerRecord(
  input: unknown,
  key: Buffer,
  installationId: string,
  personalEpoch?: string,
) {
  const saved = restoredConsumerRecordSchema.parse(input)
  const parts = /^((?:user:)?(https?:\/\/[^/]+\/oauth):([a-f0-9]{64})):([A-Za-z]+)$/.exec(
    saved.model,
  )
  const namespace = parts?.[1]
  const issuer = parts?.[2]
  const epoch = parts?.[3]
  const model = parts?.[4]

  if (
    !namespace ||
    !issuer ||
    !epoch ||
    !model ||
    (personalEpoch !== undefined && (epoch !== personalEpoch || !namespace.startsWith('user:')))
  ) {
    throw restoreFailure('BACKUP_INCOMPATIBLE')
  }

  const encryptionKey = Buffer.from(
    hkdfSync('sha256', key, installationId, `patchbay-consumer-v1:${epoch}:encryption`, 32),
  )
  let bytes: Buffer | undefined
  let payload: ReturnType<typeof protocolPayload>
  try {
    bytes = plaintext(
      saved.payload,
      encryptionKey,
      ['patchbay-consumer-v1', installationId, epoch, `model:${saved.model}`, saved.id],
      'base64url',
    )
    payload = protocolPayload(model, restoreJson(bytes), namespace.startsWith('user:'))
  } finally {
    encryptionKey.fill(0)
    bytes?.fill(0)
  }

  const secrets = consumerSecrets(key, installationId, epoch)

  if (
    typeof payload.grantId === 'string'
      ? saved.grantId !== secrets.index(`grant:${namespace}`, payload.grantId)
      : personalEpoch !== undefined && saved.grantId !== null
  ) {
    throw restoreFailure()
  }

  if (
    typeof payload.uid === 'string'
      ? saved.uid !== secrets.index(`uid:${saved.model}`, payload.uid)
      : personalEpoch !== undefined && saved.uid !== null
  ) {
    throw restoreFailure()
  }

  const id = model === 'Keys' ? issuer : model === 'Client' ? payload.client_id : payload.jti

  if (typeof id === 'string' && saved.id !== secrets.index(`model:${saved.model}`, id)) {
    throw restoreFailure()
  }
}
