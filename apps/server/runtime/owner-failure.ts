import { isOperationError } from '@patchbay/utils'

type FailureStatus = 400 | 401 | 403 | 404 | 409 | 429 | 503

const failureStatuses: Record<string, FailureStatus> = {
  INPUT_INVALID: 400,
  SLACK_IMPORT_REQUIRED: 400,
  SLACK_IDENTITY_MISMATCH: 409,
  SLACK_SELECTION_CHANGED: 409,
  SLACK_CLI_UNAVAILABLE: 409,
  SLACK_LOGIN_INVALID: 409,
  SLACK_LOGIN_CHANGED: 409,
  SLACK_LOGIN_FAILED: 409,
  SLACK_LOGIN_BUSY: 429,
  OPENAPI_INVALID: 400,
  OAUTH_CLIENT_IN_USE: 409,
  CLIENT_AUTHORIZATION_UNAVAILABLE: 409,
  CLIENT_CONSENT_TOOLS_CHANGED: 409,
  CLIENT_GRANT_CHANGED: 409,
  CLIENT_GRANT_LIMIT: 409,
  TARGET_DENIED: 400,
  CREDENTIAL_REQUIRED: 400,
  CONNECTION_GRANTED: 409,
  CONNECTION_CHANGED: 409,
  CONNECTION_SHORTCUT_NAME_CONFLICT: 409,
  TOOL_POLICY_CHANGED: 409,
  RESTORE_REVIEW_REQUIRED: 409,
  CONNECTION_UNAVAILABLE: 409,
  ACCESS_GROUP_UNAVAILABLE: 409,
  ACCESS_GROUP_CHANGED: 409,
  INVALID_SETUP_CODE: 400,
  INVALID_RECOVERY_CODE: 400,
  UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  WORKSPACE_CONNECTION_PAUSED: 409,
  WORKSPACE_REPAIR_UNVERIFIABLE: 409,
  WORKSPACE_UNAVAILABLE: 404,
  WORKSPACE_SESSION_CHANGED: 409,
  WORKSPACE_MEMBER_UNAVAILABLE: 404,
  WORKSPACE_MEMBER_ROLE_CHANGED: 409,
  INVITATION_UNAVAILABLE: 404,
  INVITATION_CONSENT_REQUIRED: 409,
  INVITATION_ALREADY_MEMBER: 409,
  WORKSPACE_NETWORK_FORBIDDEN: 403,
  SETUP_COMPLETE: 409,
  SETUP_REQUIRED: 409,
  SETUP_ACCOUNT_CHANGED: 409,
  RECOVERY_ACCOUNT_CHANGED: 409,
  OPERATOR_ACCOUNT_UNCHANGED: 409,
  RATE_LIMITED: 429,
  BACKUP_RATE_LIMITED: 429,
}

export function ownerFailureStatus(code: string) {
  return failureStatuses[code] ?? 503
}

export function ownerFailure(error: unknown) {
  if (!isOperationError(error)) {
    return {
      code: 'OPERATION_FAILED',
      message: 'The operation could not be completed. Check the installation and try again.',
    }
  }

  const retryAfterSeconds =
    'retryAfterSeconds' in error &&
    typeof error.retryAfterSeconds === 'number' &&
    Number.isFinite(error.retryAfterSeconds) &&
    error.retryAfterSeconds > 0
      ? Math.ceil(error.retryAfterSeconds)
      : undefined

  return { code: error.code, message: error.message, retryAfterSeconds }
}
