import type { DBAdapter } from 'better-auth'

export function serializeAuthAdapter(
  base: DBAdapter,
  serialize: <T>(operation: () => T | Promise<T>) => Promise<T>,
): DBAdapter {
  return {
    ...base,
    create<T extends Record<string, unknown>, R = T>(
      input: Parameters<typeof base.create<T, R>>[0],
    ) {
      return serialize(() => base.create<T, R>(input))
    },
    findOne<T>(input: Parameters<typeof base.findOne<T>>[0]) {
      return serialize(() => base.findOne<T>(input))
    },
    findMany<T>(input: Parameters<typeof base.findMany<T>>[0]) {
      return serialize(() => base.findMany<T>(input))
    },
    count: (input) => serialize(() => base.count(input)),
    update<T>(input: Parameters<typeof base.update<T>>[0]) {
      return serialize(() => base.update<T>(input))
    },
    updateMany: (input) => serialize(() => base.updateMany(input)),
    delete: (input) => serialize(() => base.delete(input)),
    deleteMany: (input) => serialize(() => base.deleteMany(input)),
    consumeOne<T>(input: Parameters<typeof base.consumeOne<T>>[0]) {
      return serialize(() => base.consumeOne<T>(input))
    },
    incrementOne<T>(input: Parameters<typeof base.incrementOne<T>>[0]) {
      return serialize(() => base.incrementOne<T>(input))
    },
  }
}
