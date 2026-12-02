import type { DBAdapter } from 'better-auth'

export function serializeAuthAdapter(
  base: DBAdapter,
  serialize: <T>(operation: () => T | Promise<T>) => Promise<T>,
  current = () => base,
): DBAdapter {
  return {
    ...base,
    create<T extends Record<string, unknown>, R = T>(
      input: Parameters<typeof base.create<T, R>>[0],
    ) {
      return serialize(() => current().create<T, R>(input))
    },
    findOne<T>(input: Parameters<typeof base.findOne<T>>[0]) {
      return serialize(() => current().findOne<T>(input))
    },
    findMany<T>(input: Parameters<typeof base.findMany<T>>[0]) {
      return serialize(() => current().findMany<T>(input))
    },
    count: (input) => serialize(() => current().count(input)),
    update<T>(input: Parameters<typeof base.update<T>>[0]) {
      return serialize(() => current().update<T>(input))
    },
    updateMany: (input) => serialize(() => current().updateMany(input)),
    delete: (input) => serialize(() => current().delete(input)),
    deleteMany: (input) => serialize(() => current().deleteMany(input)),
    consumeOne<T>(input: Parameters<typeof base.consumeOne<T>>[0]) {
      return serialize(() => current().consumeOne<T>(input))
    },
    incrementOne<T>(input: Parameters<typeof base.incrementOne<T>>[0]) {
      return serialize(() => current().incrementOne<T>(input))
    },
  }
}
