import { OperationError, tryCatch } from '@patchbay/utils'
import MailComposer from 'nodemailer/lib/mail-composer'
import {
  gmailArchivePath,
  gmailArchiveResponseFields,
  gmailSendBody,
  gmailSendPath,
  gmailSendResponseFields,
} from './provider-definitions/gmail-read-write.js'

const send = JSON.stringify(['openapi', 'POST', gmailSendPath])
const archive = JSON.stringify(['openapi', 'POST', gmailArchivePath])

export async function gmailWriteArguments(name: string, args: Record<string, unknown>) {
  if (name === archive) {
    return {
      ...args,
      query: { fields: gmailArchiveResponseFields },
      body: { removeLabelIds: ['INBOX'] },
    }
  }
  if (name !== send) {
    return args
  }

  const body = gmailSendBody.safeParse(args.body)
  if (!body.success) {
    throw new OperationError('INPUT_INVALID', 'Enter valid email addresses, a subject and text.')
  }

  const [error, message] = await tryCatch(() => {
    const composer = new MailComposer({
      ...body.data,
      disableFileAccess: true,
      disableUrlAccess: true,
    }).compile()
    composer.keepBcc = true
    return composer.build()
  })
  if (error) {
    throw new OperationError('INPUT_INVALID', 'The email could not be composed.')
  }

  return {
    ...args,
    query: { fields: gmailSendResponseFields },
    body: { raw: message.toString('base64url') },
  }
}
