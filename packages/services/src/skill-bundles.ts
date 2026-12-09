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
import { Composer, CST, isAlias, isMap, isScalar, Parser, Scalar, visit, type YAMLMap } from 'yaml'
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

  const [error, document] = await tryCatch(() => {
    const parsed = parseSkillYaml(frontmatter)
    visit(parsed, {
      Alias() {
        throw invalidBundle('SKILL.md frontmatter cannot use YAML aliases.')
      },
    })
    return parsed
  })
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

function parseSkillYaml(source: string, keepSourceTokens = false) {
  const tokens = [...new Parser().parse(source)]
  const documents = tokens.filter((entry) => entry.type === 'document')
  const [token] = documents
  if (!token || documents.length !== 1) {
    throw invalidBundle('Expected one skill YAML document.')
  }
  // Bound YAML composition and key comparisons before composing the parsed tokens.
  let nodes = 0
  CST.visit(token, (_item, path) => {
    if (++nodes > 2048 || path.length > 32) {
      throw invalidBundle('Skill YAML is too complex.')
    }
  })

  const [document] = [
    ...new Composer({
      prettyErrors: false,
      stringKeys: true,
      uniqueKeys: true,
      merge: false,
      keepSourceTokens,
    }).compose(tokens),
  ]
  if (
    !document ||
    document.errors.length ||
    document.warnings.length ||
    !isMap(document.contents)
  ) {
    throw invalidBundle('Expected a valid skill YAML mapping.')
  }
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

function isOpenAiMetadata(path: string) {
  return path === 'agents/openai.yaml' || path === 'agents/openai.yml'
}

async function localDisplayName(file: SkillFile, name: string): Promise<SkillFile> {
  if (!isOpenAiMetadata(file.path) || file.encoding !== 'utf-8') {
    return file
  }

  const [error, document] = await tryCatch(() => parseSkillYaml(file.content, true))
  if (error) {
    return file
  }

  const label = document.getIn(['interface', 'display_name'], true)
  if ((!isScalar(label) && !isAlias(label)) || !label.range) {
    return file
  }
  const value = isAlias(label) ? label.resolve(document) : label
  if (!isScalar(value) || typeof value.value !== 'string' || value.value === name) {
    return file
  }

  const [start, end] = label.range
  let replacement = JSON.stringify(name)
  if (isScalar(label) && label.srcToken?.type === 'block-scalar') {
    // Keep the block header's comment and newline when replacing its value with a quoted scalar.
    replacement += label.srcToken.props
      .slice(1)
      .map((token) => ('source' in token ? token.source : ''))
      .join('')
  }
  const edits = [{ start, end, content: replacement }]
  if (isScalar(label) && label.anchor) {
    const original = JSON.stringify(value.value)
    visit(document, {
      Alias(_key, alias) {
        // Keep values that refer to the authored label from picking up the new name.
        if (alias.range && alias.resolve(document) === label) {
          const [start, end] = alias.range
          edits.push({ start, end, content: original })
        }
      },
    })
  }
  let content = file.content
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    content = content.slice(0, edit.start) + edit.content + content.slice(edit.end)
  }
  return { ...file, content }
}

async function localSkillNames(files: SkillFile[], localSyncName: string) {
  const {
    name: authoredName,
    document,
    source,
    frontmatterStart,
    frontmatterEnd,
    files: stored,
  } = await parseSkillBundle(files)
  const localFiles = await Promise.all(
    stored.map((file) => localDisplayName(readSkillFile(file), localSyncName)),
  )
  document.set('name', localSyncName)

  const opening = source.slice(0, frontmatterStart)
  const remainder = source.slice(frontmatterEnd)
  function renderRoot() {
    const yaml = document.toString({ lineWidth: 0 })
    const frontmatter = opening.endsWith('\r\n') ? yaml.replaceAll('\n', '\r\n') : yaml
    return opening + frontmatter + remainder
  }

  return { authoredName, document, files: localFiles, renderRoot }
}

export async function prepareSkillViewerFiles(files: SkillFile[], name: string) {
  const local = await localSkillNames(files, name)
  if (local.authoredName === name) {
    return local.files
  }

  return local.files.map((file) => {
    return file.path === skillRootFile ? { ...file, content: local.renderRoot() } : file
  })
}

function isInstallMetadata(value: unknown): value is YAMLMap | undefined {
  return value === undefined || (isMap(value) && value.tag !== 'tag:yaml.org,2002:set')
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
  const { document, files: localFiles, renderRoot } = await localSkillNames(files, localSyncName)
  // Reading the value treats an empty or null YAML scalar like an absent field.
  const authoredMetadata = document.get('metadata')
  if (!isInstallMetadata(authoredMetadata)) {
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
  document.set('metadata', fields)

  const rootWithPlaceholder = renderRoot()
  const records = localFiles.map((file) => {
    const bytes = file.path === skillRootFile ? rootWithPlaceholder : decodeFile(file)
    return sha256(file.path) + sha256(bytes)
  })
  digest.value = sha256(records.sort().join(''))
  const root = renderRoot()
  return localFiles.map((file): SkillFile => {
    if (file.path === skillRootFile) {
      return { path: file.path, encoding: 'utf-8', content: root }
    }
    return file
  })
}

export function readSkillFile({ path, content }: { path: string; content: string }): SkillFile {
  const bytes = Buffer.from(content, 'base64')
  return isUtf8(bytes) && !bytes.includes(0)
    ? { path, encoding: 'utf-8', content: bytes.toString('utf8') }
    : { path, encoding: 'base64', content }
}
