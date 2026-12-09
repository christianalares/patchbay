import { isUtf8 } from 'node:buffer'
import {
  localSkillName,
  type SkillFile,
  skillBundleByteLimit,
  skillDescriptionSchema,
  skillNameSchema,
  skillRootFile,
} from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { Composer, CST, isMap, isScalar, Parser, visit } from 'yaml'

const windowsDeviceName = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)$/i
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
        !part ||
        /[. ]$/.test(part) ||
        invalidPathCharacters.test(part) ||
        windowsDeviceName.test(stem)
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

export function validateSkillBundlePaths(paths: string[]) {
  const entries = new Map<string, 'file' | 'directory'>()
  for (const path of paths) {
    checkedPath(path, entries)
  }
  if (entries.get(skillRootFile) !== 'file') {
    throw invalidBundle('Include one UTF-8 SKILL.md at the root of the skill bundle.')
  }
}

export function isPortableSkillDirectoryName(name: string) {
  return skillNameSchema.safeParse(name).success && !windowsDeviceName.test(name)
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
  const nameNode = document.get('name', true)
  return {
    name: name.data,
    description: description.data,
    nameNode,
    offset: yaml[0].indexOf('\n') + 1,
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

export async function prepareLocalSkillBundle(files: SkillFile[], prefix: string | null) {
  const {
    name,
    description,
    nameNode,
    offset,
    source,
    files: stored,
  } = await parseSkillBundle(files)
  const proposed = localSkillName(name, prefix)
  const installedName = isPortableSkillDirectoryName(proposed) ? proposed : null

  if (installedName && installedName !== name) {
    if (!isScalar(nameNode) || !nameNode.range) {
      throw invalidBundle('SKILL.md must contain a scalar name.')
    }

    const [start, end] = nameNode.range
    const value = source.slice(offset + start, offset + end)
    let updated = installedName
    if (nameNode.type === 'QUOTE_SINGLE' || nameNode.type === 'QUOTE_DOUBLE') {
      updated = `${value[0]}${installedName}${value[0]}`
    } else if (nameNode.type === 'BLOCK_FOLDED' || nameNode.type === 'BLOCK_LITERAL') {
      // The portable value occupies one content line. Keep the header, comments and chomping.
      updated = value.replace(/^([ \t]+)[a-z0-9-]+(?=\r?$)/m, `$1${installedName}`)
    }

    const root = stored.find((file) => file.path === skillRootFile)
    if (!root || updated === value) {
      throw invalidBundle('SKILL.md name could not be prepared for local sync.')
    }
    const rewritten = source.slice(0, offset + start) + updated + source.slice(offset + end)
    root.content = Buffer.from(rewritten, 'utf8').toString('base64')
  }

  return { name, description, installedName, files: stored }
}

export function readSkillFile({ path, content }: { path: string; content: string }): SkillFile {
  const bytes = Buffer.from(content, 'base64')
  return isUtf8(bytes) && !bytes.includes(0)
    ? { path, encoding: 'utf-8', content: bytes.toString('utf8') }
    : { path, encoding: 'base64', content }
}
