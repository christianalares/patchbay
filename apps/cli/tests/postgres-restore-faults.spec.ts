import { access, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, installationCliPath, postgresTestStorage, test } from './installation.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { transformArtifact } from './restore-artifact.js'
import { restoreBackupSecret } from './restore-fixture.js'

test('PostgreSQL restore refuses foreign data and preserves a matching stage after an uncertain commit', async ({
  installation,
}) => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.')
  test.setTimeout(120_000)
  const source = await createPostgresDatabase()
  const target = await createPostgresDatabase()
  const origin = installation.url
  const archive = join(installation.directory, 'source.pby')
  const destination = join(installation.directory, 'restored')
  const proof = (where: string) => {
    return [
      'operator',
      'setup',
      '--output',
      join(installation.directory, `proof-${where.split('/').at(-1)}`),
    ]
  }
  const cli = (args: string[], dsn: string, secret?: string, nodeOptions?: string) => {
    return installation
      .launch(args, false, secret, {
        ...postgresTestStorage(dsn),
        ...(nodeOptions ? { NODE_OPTIONS: nodeOptions } : {}),
      })
      .result()
  }
  const restore = (
    input = archive,
    dataDir = destination,
    dsn = target.url,
    nodeOptions?: string,
  ) => {
    return cli(
      [
        'backup',
        'restore',
        '--input',
        input,
        '--data-dir',
        dataDir,
        '--origin',
        origin,
        '--backup-secret-stdin',
        '--yes',
      ],
      dsn,
      restoreBackupSecret,
      nodeOptions,
    )
  }
  const staging = async () => {
    const names = await readdir(installation.directory)

    return names.filter((name) => name.startsWith('.patchbay-restore-'))
  }
  const exportArgs = [
    'backup',
    'export',
    '--output',
    archive,
    '--origin',
    origin,
    '--backup-secret-stdin',
  ]

  try {
    const initialized = await cli(proof(installation.dataDir), source.url)
    expect(initialized.code, initialized.stderr).toBe(0)
    expect((await cli(exportArgs, target.url, restoreBackupSecret)).code).toBe(1)
    await expect(access(archive)).rejects.toMatchObject({ code: 'ENOENT' })
    await source.execute(
      'ALTER TABLE collaborative_mode RENAME TO mode_fixture; CREATE VIEW collaborative_mode AS SELECT * FROM mode_fixture;',
    )
    expect((await cli(exportArgs, source.url, restoreBackupSecret)).stderr).toContain(
      'BACKUP_INCOMPATIBLE',
    )
    await expect(access(archive)).rejects.toMatchObject({ code: 'ENOENT' })
    await source.execute(
      'DROP VIEW collaborative_mode; ALTER TABLE mode_fixture RENAME TO collaborative_mode;',
    )
    // Reconstruct the stopped 0002 schema using the fixture's empty invitation tables.
    // Its backup must keep the original snapshot keys and restore through the current migrations.
    await source.execute(`
      DROP TABLE workspace_invitation_consent, collaborative_invitation,
        account_invitation, upstream_oauth_attempt, personal_skill, user_client_skill_access;
      ALTER TABLE connection DROP COLUMN openapi_document;
      ALTER TABLE workspace DROP COLUMN skill_local_sync_prefix;
      DELETE FROM drizzle.__drizzle_migrations WHERE id >= 4;
    `)
    const exported = await cli(exportArgs, source.url, restoreBackupSecret)
    expect(exported.code, exported.stderr).toBe(0)

    const retiredVersion = join(installation.directory, 'retired-version.pby')
    const retiredHeader = await readFile(archive)
    retiredHeader.writeUInt16BE(1, 8)
    await writeFile(retiredVersion, retiredHeader, { mode: 0o600 })
    expect((await restore(retiredVersion)).stderr).toContain('BACKUP_UNSUPPORTED')
    await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })

    const corrupt = join(installation.directory, 'corrupt.pby')
    const bytes = await readFile(archive)
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1
    await writeFile(corrupt, bytes, { mode: 0o600 })
    const incompatible = join(installation.directory, 'incompatible.pby')
    await transformArtifact(archive, incompatible, restoreBackupSecret, ({ manifest }) => {
      manifest.migrations = [{ id: 1, checksum: '0'.repeat(64) }]
    })
    const dataOnly = join(installation.directory, 'contains-schema.pby')
    await transformArtifact(archive, dataOnly, restoreBackupSecret, ({ components }) => {
      const snapshot = JSON.parse(components[2]?.toString('utf8') ?? '')
      expect(snapshot).not.toHaveProperty('account_invitation')
      expect(snapshot).not.toHaveProperty('workspace_invitation_consent')
      expect(snapshot).not.toHaveProperty('collaborative_invitation')
      snapshot.sql = 'never accepted as a snapshot field'
      components[2] = Buffer.from(JSON.stringify(snapshot))
    })
    for (const [input, error] of [
      [corrupt, 'BACKUP_INVALID'],
      [incompatible, 'BACKUP_INCOMPATIBLE'],
      [dataOnly, 'BACKUP_INVALID'],
    ] as const) {
      expect((await restore(input)).stderr).toContain(error)
      await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })
      expect(await staging()).toEqual([])
    }

    const existing = join(installation.directory, 'existing')
    await mkdir(existing, { mode: 0o700 })
    expect((await restore(archive, existing)).stderr).toContain('RESTORE_DESTINATION_EXISTS')
    expect(await readdir(existing)).toEqual([])

    await target.execute('CREATE SCHEMA unrelated; CREATE TABLE unrelated.kept(note text);')
    expect((await restore()).stderr).toContain('RESTORE_DATABASE_NOT_EMPTY')
    await target.execute(
      "INSERT INTO unrelated.kept VALUES ('fixture'); DROP TABLE unrelated.kept; DROP SCHEMA unrelated;",
    )
    await target.execute('CREATE VIEW public.kept AS SELECT 1;')
    expect((await restore()).stderr).toContain('RESTORE_DATABASE_NOT_EMPTY')
    await target.execute('SELECT * FROM public.kept; DROP VIEW public.kept;')

    const preload = join(installation.directory, 'postgres-restore-interruption.mjs')
    const intercepted = join(installation.directory, 'postgres-restore-intercepted')
    const fixture = (phase: 'insert' | 'commit') => {
      return writeFile(
        preload,
        `
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const services = createRequire(${JSON.stringify(installationCliPath)}).resolve('@patchbay/services')
const { Client } = createRequire(services)('pg')
const query = Client.prototype.query
Client.prototype.query = function (statement, ...args) {
  const text = (statement?.text ?? statement ?? '').toLowerCase()
  if (${JSON.stringify(phase)} === 'insert' && text.includes('insert into public."installation"')) {
    writeFileSync(${JSON.stringify(intercepted)}, 'insert')
    process.kill(process.pid, 'SIGTERM')
    return Promise.reject(new Error('Interrupted before inserting the installation'))
  }
  const result = query.call(this, statement, ...args)
  if (${JSON.stringify(phase)} === 'commit' && text.trim() === 'commit') {
    return result.then(() => {
      writeFileSync(${JSON.stringify(intercepted)}, 'commit')
      throw new Error('Commit acknowledgment was lost')
    })
  }
  return result
}
`,
      )
    }
    const nodeOptions = `--import ${pathToFileURL(preload).href}`
    await fixture('insert')
    const interrupted = await restore(archive, destination, target.url, nodeOptions)
    expect(interrupted.code).toBe(1)
    expect(await readFile(intercepted, 'utf8')).toBe('insert')
    expect(interrupted.stderr).not.toContain('RESTORE_PUBLICATION_UNCONFIRMED')
    await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await staging()).toEqual([])

    await fixture('commit')
    const uncertain = await restore(archive, destination, target.url, nodeOptions)
    expect(uncertain.code, uncertain.stderr).toBe(1)
    expect(await readFile(intercepted, 'utf8')).toBe('commit')
    expect(uncertain.stderr).toContain('RESTORE_PUBLICATION_UNCONFIRMED')
    const names = await staging()
    expect(names).toHaveLength(1)
    const retained = join(installation.directory, names[0] ?? '')
    expect(JSON.parse(uncertain.stderr).error.message).toContain(retained)
    expect((await readdir(retained)).sort()).toEqual(
      ['installation-state.json', 'installation.key', 'restore-report.json'].sort(),
    )
    await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await restore()).stderr).toContain('RESTORE_DATABASE_NOT_EMPTY')
    expect(await staging()).toEqual(names)

    // An operator explicitly moves its matched, verified private files; startup does not discover them.
    await rename(retained, destination)
    const recovered = await cli(proof(destination), target.url)
    expect(recovered.code, recovered.stderr).toBe(0)
    expect((await restore()).stderr).toContain('RESTORE_DESTINATION_EXISTS')

    for (const phase of ['rename', 'sync'] as const) {
      const database = await createPostgresDatabase()
      try {
        const final = join(installation.directory, `restore-${phase}`)
        await writeFile(
          preload,
          `
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const phase = ${JSON.stringify(phase)}
const parent = ${JSON.stringify(installation.directory)}
const final = ${JSON.stringify(final)}
const rename = fs.promises.rename
const open = fs.promises.open
fs.promises.rename = async (from, to) => {
  if (phase === 'rename' && to === final) throw new Error('Interrupted before publishing the restored directory')
  return rename(from, to)
}
fs.promises.open = async (file, ...args) => {
  const handle = await open(file, ...args)
  if (phase === 'sync' && file === parent && fs.existsSync(final)) {
    handle.sync = async () => { throw new Error('Interrupted after publishing the restored directory') }
  }
  return handle
}
syncBuiltinESMExports()
`,
        )
        const failed = await restore(archive, final, database.url, nodeOptions)
        expect(failed.code, failed.stderr).toBe(1)
        expect(failed.stderr).toContain('RESTORE_PUBLICATION_UNCONFIRMED')
        const names = await staging()
        let selected = final
        if (phase === 'rename') {
          await expect(access(final)).rejects.toMatchObject({ code: 'ENOENT' })
          expect(names).toHaveLength(1)
          selected = join(installation.directory, names[0] ?? '')
        } else {
          expect(names).toEqual([])
        }

        const usable = await cli(proof(selected), database.url)
        expect(usable.code, usable.stderr).toBe(0)
        if (phase === 'rename') {
          await rename(selected, final)
        }

        const retry = await restore(
          archive,
          join(installation.directory, `retry-${phase}`),
          database.url,
        )
        expect(retry.stderr).toContain('RESTORE_DATABASE_NOT_EMPTY')
      } finally {
        await database.dispose()
      }
    }
  } finally {
    await target.dispose()
    await source.dispose()
  }
})
