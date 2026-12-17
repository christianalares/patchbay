import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'

const transport = process.env.PATCHBAY_TEST_NOTION_ORIGIN
const mcpHosts = new Set(['mcp.notion.com', 'custom.example.test'])
const restOrigin = process.env.PATCHBAY_TEST_NOTION_REST_ORIGIN
const triggerOrigin = process.env.PATCHBAY_TEST_TRIGGER_ORIGIN
const googleOrigin = process.env.PATCHBAY_TEST_GOOGLE_ORIGIN
const googleMcpHosts = [
  'calendar',
  'chat',
  'docs',
  'drive',
  'gmail',
  'sheets',
  'slides',
  'tasks',
].map((product) => `${product}mcp.googleapis.com`)
googleMcpHosts.push('people.googleapis.com')
const gmailOrigin = process.env.PATCHBAY_TEST_GMAIL_ORIGIN
const airtableOrigin = process.env.PATCHBAY_TEST_AIRTABLE_ORIGIN
const slackOrigin = process.env.PATCHBAY_TEST_SLACK_ORIGIN
const fixtures = new Map([
  [
    'https://accounts.google.com/.well-known/openid-configuration',
    googleOrigin && new URL('/metadata', googleOrigin),
  ],
  ['https://oauth2.googleapis.com/token', googleOrigin && new URL('/token', googleOrigin)],
  ['https://slack.com/api/oauth.v2.user.access', slackOrigin && new URL('/token', slackOrigin)],
  [
    'https://mcp.airtable.com/.well-known/oauth-protected-resource/mcp',
    airtableOrigin && new URL('/resource-metadata', airtableOrigin),
  ],
  [
    'https://airtable.com/.well-known/oauth-authorization-server/oauth2/v1',
    airtableOrigin && new URL('/metadata', airtableOrigin),
  ],
  ['https://airtable.com/oauth2/v1/token', airtableOrigin && new URL('/token', airtableOrigin)],
  [
    'https://airtable.com/oauth2/v1/register',
    airtableOrigin && new URL('/register', airtableOrigin),
  ],
  ['https://mcp.airtable.com/mcp', airtableOrigin && new URL('/mcp', airtableOrigin)],
])
if (googleOrigin) {
  for (const host of googleMcpHosts) {
    const path = host === 'people.googleapis.com' ? '/mcp/v1' : '/mcp/v1self'
    fixtures.set(
      `https://${host}/.well-known/oauth-protected-resource${path}`,
      new URL('/resource-metadata', googleOrigin),
    )
    fixtures.set(`https://${host}${path}`, new URL('/mcp', googleOrigin))
  }
}

const cloudflareOrigin = process.env.PATCHBAY_TEST_CLOUDFLARE_ORIGIN
const teamOrigin = process.env.PATCHBAY_TEST_TEAM_ORIGIN
const teamHost = 'team.example.test'
const lookup = dns.lookup
const request = https.request
const paths = new Map([
  ['/', '/mcp'],
  ['/.well-known/oauth-authorization-server', '/metadata'],
  ['/.well-known/oauth-protected-resource', '/root-resource'],
  ['/.well-known/oauth-protected-resource/mcp', '/resource-metadata'],
  ['/challenged-resource', '/challenged-resource'],
  ['/register', '/register'],
  ['/token', '/token'],
  ['/mcp', '/mcp'],
])

dns.lookup = (hostname, options) => {
  if (
    mcpHosts.has(hostname) ||
    (restOrigin && hostname === 'api.notion.com') ||
    (triggerOrigin && hostname === 'api.trigger.dev') ||
    (googleOrigin &&
      ['accounts.google.com', 'oauth2.googleapis.com', ...googleMcpHosts].includes(hostname)) ||
    (gmailOrigin && hostname === 'gmail.googleapis.com') ||
    (airtableOrigin && ['airtable.com', 'mcp.airtable.com'].includes(hostname)) ||
    (slackOrigin && hostname === 'slack.com') ||
    (cloudflareOrigin && hostname === 'mcp.cloudflare.com') ||
    (teamOrigin && hostname === teamHost)
  ) {
    // A fixture-only public DNS result exercises the public endpoint policy.
    // The transport below routes the pinned request to the local fixture.
    return Promise.resolve([{ address: '93.184.216.34', family: 4 }])
  }

  return lookup(hostname, options)
}

https.request = (url, options, callback) => {
  const fixture = url instanceof URL && fixtures.get(url.href)
  if (fixture) {
    const { lookup: _lookup, ...fixtureOptions } = options
    return http.request(fixture, fixtureOptions, callback)
  }

  if (url instanceof URL && gmailOrigin && url.origin === 'https://gmail.googleapis.com') {
    const { lookup: _lookup, ...fixtureOptions } = options
    return http.request(new URL(url.pathname + url.search, gmailOrigin), fixtureOptions, callback)
  }

  if (url instanceof URL && cloudflareOrigin && url.origin === 'https://mcp.cloudflare.com') {
    const { lookup: _lookup, ...fixtureOptions } = options

    return http.request(
      new URL((paths.get(url.pathname) ?? url.pathname) + url.search, cloudflareOrigin),
      fixtureOptions,
      callback,
    )
  }

  if (url instanceof URL && triggerOrigin && url.origin === 'https://api.trigger.dev') {
    const { lookup: _lookup, ...fixtureOptions } = options

    return http.request(new URL(url.pathname + url.search, triggerOrigin), fixtureOptions, callback)
  }

  if (url instanceof URL && restOrigin && url.origin === 'https://api.notion.com') {
    const { lookup: _lookup, ...fixtureOptions } = options

    return http.request(new URL(url.pathname + url.search, restOrigin), fixtureOptions, callback)
  }

  if (
    url instanceof URL &&
    teamOrigin &&
    url.origin === `https://${teamHost}` &&
    url.pathname === '/mcp' &&
    !url.search
  ) {
    const { lookup: _lookup, ...fixtureOptions } = options

    return http.request(new URL('/mcp', teamOrigin), fixtureOptions, callback)
  }

  if (!(url instanceof URL) || !mcpHosts.has(url.host)) {
    return request(url, options, callback)
  }

  const path = paths.get(url.pathname)

  if (!path || url.search) {
    throw new Error('Unexpected MCP fixture endpoint.')
  }

  const { lookup: _lookup, ...fixtureOptions } = options

  return http.request(new URL(path, transport), fixtureOptions, callback)
}

syncBuiltinESMExports()
