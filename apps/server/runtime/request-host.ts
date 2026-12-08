import { OperationError } from '@patchbay/utils'

export function assertRequestHost(headers: Headers, rawHeaders?: readonly string[]) {
  if (
    rawHeaders &&
    rawHeaders.filter(
      (_value, index) => index % 2 === 0 && rawHeaders[index]?.toLowerCase() === 'host',
    ).length !== 1
  ) {
    throw forbidden()
  }

  const host = headers.get('host')

  if (!host || /[/\\?#@\s]/.test(host)) {
    throw forbidden()
  }

  if (!URL.canParse(`http://${host}`)) {
    throw forbidden()
  }

  return host
}

export function assertCanonicalHost(
  expectedOrigin: string,
  headers: Headers,
  rawHeaders?: readonly string[],
) {
  const host = assertRequestHost(headers, rawHeaders)
  const canonical = new URL(expectedOrigin)
  const authority = new URL(`${canonical.protocol}//${host}`)

  if (authority.host !== canonical.host) {
    throw forbidden()
  }
}

export function forbidden() {
  return new OperationError(
    'FORBIDDEN',
    'Use the same Patchbay origin and a same-origin JSON request.',
  )
}
