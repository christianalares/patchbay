import type { ConsumerProtocolService } from './consumer-profile.js'

export function validBrowserOrigin(origin: string) {
  return (
    URL.canParse(origin) &&
    ['http:', 'https:'].includes(new URL(origin).protocol) &&
    new URL(origin).origin === origin
  )
}
export async function registeredOrigins(service: ConsumerProtocolService, clientId?: string) {
  const clients = clientId
    ? [await service.records.get('Client', clientId)]
    : await service.records.list('Client')

  return new Set(
    clients.flatMap((client) => {
      const redirects = client?.redirect_uris

      return Array.isArray(redirects)
        ? redirects
            .filter((value): value is string => typeof value === 'string' && URL.canParse(value))
            .map((value) => new URL(value).origin)
        : []
    }),
  )
}
export function mcpCors(origin: string) {
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Expose-Headers': 'WWW-Authenticate, MCP-Protocol-Version, Mcp-Session-Id',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID',
  }
}
