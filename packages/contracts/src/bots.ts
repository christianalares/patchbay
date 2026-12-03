import { z } from 'zod'
import { connectionGrantTargetSchema, connectionGrantWriteSchema } from './connection-grants.js'
import { workspaceIdSchema } from './workspaces.js'

const name = z.string().trim().min(1).max(100)
export const botCreateSchema = z.strictObject({ name })
export const botIdSchema = z.strictObject({ botId: z.uuid() })
export const botUpdateSchema = botIdSchema.extend({
  ...botCreateSchema.shape,
  workspaceId: workspaceIdSchema.shape.id,
})
export const botTokenLifetimeSchema = z.enum(['7', '30', '90', 'never'])
export const botTokenSuffixSchema = z.string().regex(/^[A-Za-z0-9_-]{4}$/)
const lifetime = botTokenLifetimeSchema.default('30')

export const botTokenCreateSchema = botIdSchema.extend({ name, lifetime })
export const botTokenIdSchema = botIdSchema.extend({ tokenId: z.uuid() })
export const botTokenRotateSchema = botTokenIdSchema.extend({ lifetime })

export const botConnectionGrantTargetSchema = connectionGrantTargetSchema.extend(botIdSchema.shape)
export const botConnectionGrantSaveSchema = connectionGrantWriteSchema.extend(botIdSchema.shape)
