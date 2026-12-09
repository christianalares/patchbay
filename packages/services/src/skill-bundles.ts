import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import {
  isWindowsDeviceName,
  type SkillFile,
  skillBundleByteLimit,
  skillDescriptionSchema,
  type skillGetOutputSchema,
  skillInstallIncompatibleCode,
  skillNameSchema,
  skillRootFile,
} from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { Composer, CST, isMap, Parser, Scalar, visit } from 'yaml'
import { skillInstallChecksumPlaceholder, skillInstallMetadata } from './skill-sync-workflow.js'

const invalidPathCharacters = /[<>:"\\|?*\p{Cc}\p{Cs}]/u

function invalidBundle(message: string) {
  return new OperationError('INPUT_INVALID', message)
}

function checkedPath(path: string, entries: Map<string, 'file' | 'directory'>) {
  const parts = path.split('/')
  if (
    path !== path.normalize('NFC') ||
    Buffer.byteLength(path) > 240 ||
    parts.length > 8 ||
    parts.some((part) => {
      const stem = part.split('.')[0]?.trimEnd() ?? ''
      return (
        !part || /[. ]$/.test(part) || invalidPathCharacters.test(part) || isWindowsDeviceName(stem)
      )
    })
  ) {
    throw invalidBundle('Use portable relative paths for all skill files.')
  }

  let prefix = ''
  for (const [index, part] of parts.entries()) {
    prefix = index ? `${prefix}/${part}` : part
    const previous = entries.get(prefix)
    const kind = index < parts.length - 1 ? 'directory' : 'file'
    if (previous === 'directory' && kind === 'directory') {
      continue
    }

    // Unicode case-insensitive matching covers case pairs that uppercase strings can miss.
    const literal = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const caseInsensitivePath = new RegExp(`^${literal}$`, 'iu')
    if ([...entries.keys()].some((saved) => caseInsensitivePath.test(saved))) {
      throw invalidBundle('Skill file paths and folders must have unique, consistent names.')
    }
    entries.set(prefix, kind)
  }
}

function validateSkillBundlePaths(paths: string[]) {
  const entries = new Map<string, 'file' | 'directory'>()
  for (const path of paths) {
    checkedPath(path, entries)
  }
  if (entries.get(skillRootFile) !== 'file') {
    throw invalidBundle('Include one UTF-8 SKILL.md at the root of the skill bundle.')
  }
}

function decodeFile({ encoding, content }: SkillFile) {
  const bytes = Buffer.from(content, encoding === 'utf-8' ? 'utf8' : 'base64')
  if (encoding === 'utf-8' ? /\p{Cs}/u.test(content) : bytes.toString('base64') !== content) {
    throw invalidBundle('Use valid UTF-8 or canonical padded Base64 for skill files.')
  }
  return bytes
}

async function metadata(source: string) {
  const yaml = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(source)
  const frontmatter = yaml?.[1]
  if (yaml?.index !== 0 || !frontmatter) {
    throw invalidBundle('SKILL.md must begin with a YAML frontmatter mapping.')
  }

  const [error, document] = await tryCatch(() => parseFrontmatter(frontmatter))
  if (error) {
    throw invalidBundle(
      'Use a bounded YAML frontmatter mapping without duplicate keys, aliases, or custom tags.',
    )
  }
  const name = skillNameSchema.safeParse(document.get('name'))
  const description = skillDescriptionSchema.safeParse(document.get('description'))
  if (!name.success || !description.success) {
    throw invalidBundle('SKILL.md needs a portable name and a non-blank description.')
  }
  const frontmatterStart = yaml[0].indexOf('\n') + 1
  return {
    name: name.data,
    description: description.data,
    document,
    frontmatterStart,
    frontmatterEnd: frontmatterStart + frontmatter.length,
  }
}

function parseFrontmatter(source: string) {
  const tokens = [...new Parser().parse(source)]
  const documents = tokens.filter((entry) => entry.type === 'document')
  const [token] = documents
  if (!token || documents.length !== 1) {
    throw invalidBundle('SKILL.md must contain one YAML document.')
  }
  // Bound YAML composition and key comparisons before composing the parsed tokens.
  let nodes = 0
  CST.visit(token, (_item, path) => {
    if (++nodes > 2048 || path.length > 32) {
      throw invalidBundle('SKILL.md frontmatter is too complex.')
    }
  })

  const [document] = [
    ...new Composer({
      prettyErrors: false,
      stringKeys: true,
      uniqueKeys: true,
      merge: false,
    }).compose(tokens),
  ]
  if (
    !document ||
    document.errors.length ||
    document.warnings.length ||
    !isMap(document.contents)
  ) {
    throw invalidBundle('SKILL.md must contain a valid YAML frontmatter mapping.')
  }
  visit(document, {
    Alias() {
      throw invalidBundle('SKILL.md frontmatter cannot use YAML aliases.')
    },
  })
  return document
}

async function parseSkillBundle(files: SkillFile[]) {
  validateSkillBundlePaths(files.map(({ path }) => path))
  let source: string | undefined
  let total = 0
  const stored = files.map((file) => {
    const bytes = decodeFile(file)
    total += bytes.byteLength
    if (total > skillBundleByteLimit) {
      throw invalidBundle('Skill bundles may contain up to 160 KiB of decoded files.')
    }
    if (file.path === skillRootFile && isUtf8(bytes) && !bytes.includes(0)) {
      source = bytes.toString('utf8')
    }
    return { path: file.path, content: bytes.toString('base64') }
  })
  if (source === undefined) {
    throw invalidBundle('Include one UTF-8 SKILL.md at the root of the skill bundle.')
  }
  const fields = await metadata(source)
  return { ...fields, source, files: stored }
}

export async function validateSkillBundle(files: SkillFile[]) {
  const { name, description, files: stored } = await parseSkillBundle(files)
  return { name, description, files: stored }
}

function ownershipScalar(value: string) {
  const scalar = new Scalar(value)
  scalar.type = Scalar.QUOTE_DOUBLE
  return scalar
}

function sha256(bytes: string | Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function prepareLocalSkillBundle(
  files: SkillFile[],
  localSyncName: string,
  {
    scopeId,
    skillId,
    revision,
  }: Pick<typeof skillGetOutputSchema._output, 'scopeId' | 'skillId' | 'revision'>,
) {
  const {
    document,
    source,
    frontmatterStart,
    frontmatterEnd,
    files: stored,
  } = await parseSkillBundle(files)
  // Reading the value treats an empty or null YAML scalar like an absent field.
  const authoredMetadata = document.get('metadata')
  if (
    authoredMetadata !== undefined &&
    (!isMap(authoredMetadata) || authoredMetadata.tag === 'tag:yaml.org,2002:set')
  ) {
    throw new OperationError(
      skillInstallIncompatibleCode,
      'To sync this skill, change its authored SKILL.md metadata to a YAML mapping and save a new revision.',
    )
  }

  const fields = authoredMetadata ?? document.createNode({})
  const { scope, skill, revision: revisionKey, checksum } = skillInstallMetadata
  const digest = ownershipScalar(skillInstallChecksumPlaceholder)
  fields.set(scope, ownershipScalar(scopeId))
  fields.set(skill, ownershipScalar(skillId))
  fields.set(revisionKey, ownershipScalar(String(revision)))
  fields.set(checksum, digest)
  document.set('name', localSyncName)
  document.set('metadata', fields)

  const opening = source.slice(0, frontmatterStart)
  const remainder = source.slice(frontmatterEnd)
  function installedRoot() {
    const yaml = document.toString({ lineWidth: 0 })
    const frontmatter = opening.endsWith('\r\n') ? yaml.replaceAll('\n', '\r\n') : yaml
    return opening + frontmatter + remainder
  }

  const rootWithPlaceholder = installedRoot()
  const records = stored.map(({ path, content }) => {
    const bytes = path === skillRootFile ? rootWithPlaceholder : Buffer.from(content, 'base64')
    return sha256(path) + sha256(bytes)
  })
  digest.value = sha256(records.sort().join(''))
  const root = installedRoot()
  return stored.map((file): SkillFile => {
    if (file.path === skillRootFile) {
      return { path: file.path, encoding: 'utf-8', content: root }
    }
    return readSkillFile(file)
  })
}

export function readSkillFile({ path, content }: { path: string; content: string }): SkillFile {
  const bytes = Buffer.from(content, 'base64')
  return isUtf8(bytes) && !bytes.includes(0)
    ? { path, encoding: 'utf-8', content: bytes.toString('utf8') }
    : { path, encoding: 'base64', content }
}
