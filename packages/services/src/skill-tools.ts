import { createHmac } from 'node:crypto'
import {
  builtInPatchbayConnection,
  localSkillName,
  type SkillAccess,
  type SkillStatus,
  skillCreateInputSchema,
  skillCreateOutputSchema,
  skillGetInputSchema,
  skillGetOutputSchema,
  skillInstallFormat,
  skillListInputSchema,
  skillListOutputSchema,
  skillSetStatusInputSchema,
  skillSetStatusOutputSchema,
  skillSyncInputSchema,
  skillSyncOutputSchema,
  skillUpdateInputSchema,
  skillUpdateOutputSchema,
  type toolCallSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { and, eq } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { z } from 'zod'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
import {
  type ConsumerToolAuthority,
  invalidToolInput,
  toolDefinitionChanged,
  toolUnavailable,
} from './consumer-tools.js'
import type { PostgresDatabase } from './postgres-database.js'
import { userClientAuthorization } from './postgres-schema.js'
import { readSkillLocalSyncPrefix } from './postgres-skill-local-sync-prefix.js'
import {
  createClientSkill,
  getClientSkill,
  listClientSkills,
  savedSkillAccess,
  setClientSkillStatus,
  updateClientSkill,
} from './postgres-skills.js'
import { prepareLocalSkillBundle } from './skill-bundles.js'
import { skillSyncWorkflow } from './skill-sync-workflow.js'
import { toolDefinitionFingerprint } from './tool-fingerprint.js'
import { toolSearchPage } from './tool-search-page.js'
import { clientAllowsWorkspace } from './user-client-authorizations.js'

function skillTool(
  toolId: string,
  name: string,
  description: string,
  input: z.ZodType,
  output: z.ZodType,
  value: 'read-only' | 'mutating',
) {
  const definition = {
    name,
    description,
    inputSchema: z.toJSONSchema(input, { io: 'input' }),
    outputSchema: z.toJSONSchema(output),
  }
  return {
    connectionId: builtInPatchbayConnection.id,
    connectionName: builtInPatchbayConnection.name,
    providerName: builtInPatchbayConnection.name,
    toolId,
    toolName: name,
    description,
    inputSchema: definition.inputSchema,
    outputSchema: definition.outputSchema,
    definitionFingerprint: toolDefinitionFingerprint('first-party', definition, 1),
    classification: { value, provenance: 'release' },
    untrusted: false,
  }
}

const listTool = skillTool(
  '4a5578ac-f045-4fc6-84f4-d41ce5ec93d5',
  'skills.list',
  'List Enabled skills in your Personal Workspace by default. Write access permits an explicit Disabled list with status: "disabled". ' +
    'Follow nextCursor until complete is true. Use skills.get with the listed skillId, revision and status to read its files.',
  skillListInputSchema,
  skillListOutputSchema,
  'read-only',
)
const getTool = skillTool(
  '323238d4-2813-44a3-8d90-939597a343bc',
  'skills.get',
  'Read the exact authored files of one skill at a specific revision in your Personal Workspace. Defaults to Enabled skills. Write access permits an explicit Disabled read with status: "disabled". ' +
    `Set format to "${skillInstallFormat}" to prepare an Enabled bundle for local installation using skills.sync.`,
  skillGetInputSchema,
  skillGetOutputSchema,
  'read-only',
)
const syncTool = skillTool(
  '8561bcd3-fffc-4f22-8322-c562c2676156',
  'skills.sync',
  'Read the workflow for syncing your Enabled Patchbay skills with the Client’s local filesystem capabilities. Use it when the User explicitly requests or accepts a sync.',
  skillSyncInputSchema,
  skillSyncOutputSchema,
  'read-only',
)
const offerLocalSync =
  ' After a successful save, if you can sync local skills, offer to sync using skills.sync. Proceed only if the User accepts.'
const createTool = skillTool(
  '70eb307c-354e-4e16-9be6-dc74bfe731e1',
  'skills.create',
  'Save a complete skill in your Personal Workspace and return its dashboard link. Defaults to Enabled. Set enabled to false to save it as Disabled. Supply a root SKILL.md with name and description in YAML frontmatter, and all supporting files. Ask the User to resolve a name collision.' +
    offerLocalSync,
  skillCreateInputSchema,
  skillCreateOutputSchema,
  'mutating',
)
const updateTool = skillTool(
  'c425a839-4b6a-47c0-9b7d-ac87f8239f85',
  'skills.update',
  'Replace a Personal skill using its skillId and current revision. Supply SKILL.md and every file to keep. Change the name in SKILL.md to rename it. Ask the User to resolve name collisions. If asked to reuse the former name, call skills.create after the rename succeeds and report both outcomes.' +
    offerLocalSync,
  skillUpdateInputSchema,
  skillUpdateOutputSchema,
  'mutating',
)
const setStatusTool = skillTool(
  '876bc9f7-8fe3-4bbb-a4c1-573b8e30fa33',
  'skills.set_status',
  'Enable or disable a skill in your Personal Workspace at its current revision. If another Enabled skill uses the name, ask the User to resolve the conflict.',
  skillSetStatusInputSchema,
  skillSetStatusOutputSchema,
  'mutating',
)
export const skillTools = [listTool, getTool, syncTool, createTool, updateTool, setStatusTool]

function permittedSkillTools(access: SkillAccess) {
  if (access === 'none') {
    return []
  }
  return skillTools.filter(
    (tool) => tool.classification.value === 'read-only' || access === 'write',
  )
}

function requireSkillTool(toolId: string, access: SkillAccess) {
  const tool = permittedSkillTools(access).find((tool) => tool.toolId === toolId)
  if (!tool) {
    throw toolUnavailable()
  }
  return tool
}

function requireSkillStatusAccess(status: SkillStatus, access: SkillAccess) {
  if (status === 'disabled' && access !== 'write') {
    throw toolUnavailable()
  }
}

type Authorization = {
  userId: string
  workspaceId: string
  epoch: string
  allowedWorkspaceIds: string[] | null
  expiresAt: number
}

export function createSkillToolService(
  storage: PostgresDatabase,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  assertAuthority: (context: ConsumerToolAuthority) => Promise<Authorization>,
  key: Buffer,
  installationId: string,
) {
  function underAuthority<T>(
    context: ConsumerToolAuthority,
    operation: (db: NodePgDatabase, auth: Authorization, access: SkillAccess) => T | Promise<T>,
  ) {
    return coordinator.run(() => {
      return storage.transaction(async (db) => {
        const auth = await assertAuthority(context)
        const access = clientAllowsWorkspace(auth.allowedWorkspaceIds, auth.workspaceId)
          ? await savedSkillAccess(db, context.authorizationId, auth.workspaceId)
          : 'none'
        return operation(db, auth, access)
      })
    })
  }

  function scope({ workspaceId, epoch }: Authorization) {
    return {
      version: 1 as const,
      installationId,
      scopeId: createHmac('sha256', key)
        .update(JSON.stringify(['skills-workspace-scope-v1', installationId, epoch, workspaceId]))
        .digest('base64url'),
    }
  }

  async function matchLegacyScopes(db: NodePgDatabase, auth: Authorization, scopeIds: string[]) {
    const authorizations = await db
      .select({ id: userClientAuthorization.id, resource: userClientAuthorization.resource })
      .from(userClientAuthorization)
      .where(
        and(
          eq(userClientAuthorization.userId, auth.userId),
          eq(userClientAuthorization.epoch, auth.epoch),
        ),
      )
    const knownScopes = new Set(
      authorizations.map(({ id, resource }) => {
        return createHmac('sha256', key)
          .update(JSON.stringify(['skills-scope-v1', installationId, id, resource]))
          .digest('base64url')
      }),
    )

    return [...new Set(scopeIds)].filter((scopeId) => knownScopes.has(scopeId))
  }

  return {
    isSkillTool(toolId: string) {
      return skillTools.some((tool) => tool.toolId === toolId)
    },
    discover<T>(
      context: ConsumerToolAuthority,
      assertCurrent: () => void,
      page: (tools: typeof skillTools) => Promise<T>,
    ) {
      return underAuthority(context, async (_db, auth, access) => {
        assertLiveSkillAuthority(context, auth, assertCurrent)
        const result = await page(permittedSkillTools(access))
        assertLiveSkillAuthority(context, auth, assertCurrent)
        return result
      })
    },
    describe(context: ConsumerToolAuthority, toolId: string, assertCurrent: () => void) {
      return underAuthority(context, (_db, _auth, access) => {
        const tool = requireSkillTool(toolId, access)
        assertCurrent()
        return tool
      })
    },
    call(
      context: ConsumerToolAuthority,
      args: typeof toolCallSchema._output,
      assertCurrent: () => void,
    ) {
      return underAuthority(context, async (db, auth, access) => {
        const tool = requireSkillTool(args.toolId, access)
        if (tool.definitionFingerprint !== args.definitionFingerprint) {
          throw toolDefinitionChanged()
        }

        const toolScope = {
          workspaceId: auth.workspaceId,
          dashboardOrigin: context.dashboardOrigin,
        }
        function assertLive() {
          assertLiveSkillAuthority(context, auth, assertCurrent)
        }
        assertLive()
        if (tool === syncTool) {
          const { legacyScopeIds } = parseInput(skillSyncInputSchema, args.arguments)
          if (!legacyScopeIds) {
            return skillSyncWorkflow
          }

          const matchedScopeIds = await matchLegacyScopes(db, auth, legacyScopeIds)
          assertLive()
          return {
            ...skillSyncWorkflow,
            legacyScopes: { scopeId: scope(auth).scopeId, matchedScopeIds },
          }
        }
        if (tool === createTool) {
          return createClientSkill(
            db,
            toolScope,
            parseInput(skillCreateInputSchema, args.arguments),
            assertLive,
          )
        }
        if (tool === updateTool) {
          return updateClientSkill(
            db,
            toolScope,
            parseInput(skillUpdateInputSchema, args.arguments),
            assertLive,
          )
        }
        if (tool === setStatusTool) {
          return setClientSkillStatus(
            db,
            toolScope,
            parseInput(skillSetStatusInputSchema, args.arguments),
            assertLive,
          )
        }
        if (tool === getTool) {
          const input = parseInput(skillGetInputSchema, args.arguments)
          requireSkillStatusAccess(input.status, access)
          if (input.format && input.status !== 'enabled') {
            throw invalidToolInput()
          }

          const bundle = await getClientSkill(db, toolScope, input)
          const authored = { ...scope(auth), ...bundle }
          if (input.format) {
            const prefix = await readSkillLocalSyncPrefix(db, auth.workspaceId)
            const localSyncName = localSkillName(authored.name, prefix)
            if (!localSyncName) {
              throw new OperationError(
                'INPUT_INVALID',
                'This skill has no portable local sync name. Shorten the prefix or rename the skill.',
              )
            }

            const files = await prepareLocalSkillBundle(authored.files, localSyncName, authored)
            assertLive()
            return { ...authored, format: input.format, localSyncName, files }
          }

          assertLive()
          return authored
        }

        const input = parseInput(skillListInputSchema, args.arguments)
        requireSkillStatusAccess(input.status, access)
        const skills = await listClientSkills(db, toolScope, input.status === 'enabled')
        const localSyncPrefix =
          input.status === 'enabled' ? await readSkillLocalSyncPrefix(db, auth.workspaceId) : null
        const entries =
          input.status === 'enabled'
            ? skills.map((skill) => {
                return { ...skill, localSyncName: localSkillName(skill.name, localSyncPrefix) }
              })
            : skills
        const binding = JSON.stringify([
          context.authorizationId,
          context.resource,
          auth.workspaceId,
          input.status,
          input.limit,
          localSyncPrefix,
          entries,
        ])
        const { items, nextCursor } = await toolSearchPage(
          entries,
          input,
          binding,
          key,
          installationId,
          'skills-catalog',
        )
        assertLive()
        return {
          ...scope(auth),
          workspaceId: auth.workspaceId,
          status: input.status,
          localSyncPrefix,
          entries: items,
          complete: nextCursor === undefined,
          ...(nextCursor && { nextCursor }),
        }
      })
    },
  }
}

function assertLiveSkillAuthority(
  context: ConsumerToolAuthority,
  auth: Authorization,
  assertCurrent: () => void,
) {
  if (Math.min(auth.expiresAt, context.expiresAt * 1000) <= Date.now()) {
    throw toolUnavailable()
  }
  assertCurrent()
}

function parseInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw invalidToolInput()
  }
  return parsed.data
}
