import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  dashboardPort,
  mcpPort,
  railwayProject,
  railwayTarget,
  sitePort,
} from '../.railway/targets.ts'

const execute = promisify(execFile)
const environment = process.argv[2]
const target = railwayTarget(railwayProject, environment)
assert.ok(environment)

function railway(args: string[]) {
  return execute('pnpm', ['exec', 'railway', ...args], { timeout: 60_000 })
}

const { stdout: status } = await railway(['status', '--environment', environment, '--json'])
const project: {
  id: string
  name: string
  environments: { edges: Array<{ node: { id: string; name: string } }> }
} = JSON.parse(status)
railwayTarget(project.name, environment)
const selected = project.environments.edges.find(({ node }) => node.name === environment)?.node
assert.ok(project.id && selected?.id, `Link the checkout to the ${railwayProject} project first.`)
const scope = ['--project', project.id, '--environment', selected.id]

for (const { service, domain, port } of [
  { service: 'site', domain: target.site, port: sitePort },
  { service: 'patchbay', domain: target.dashboard, port: dashboardPort },
  { service: 'patchbay', domain: target.mcp, port: mcpPort },
]) {
  const serviceScope = [...scope, '--service', service]
  const { stdout } = await railway(['domain', 'list', ...serviceScope, '--json'])
  const existing: { domains: Array<{ domain: string; targetPort: number | null }> } =
    JSON.parse(stdout)
  const match = existing.domains.find((entry) => entry.domain === domain)

  if (match) {
    assert.equal(match.targetPort, port, `Review the target port for ${domain} before proceeding.`)
  } else {
    await railway(['domain', domain, '--port', String(port), ...serviceScope, '--json'])
  }

  const { stdout: details } = await railway(['domain', 'status', domain, ...serviceScope])
  console.log(details.trimEnd())
}
