import { tryCatch } from '@patchbay/utils'
import { z } from 'zod'
import { fetchCatalog } from './catalog-fetch.js'
import { clientLogoAliases } from './client-logo-aliases.js'

const origin = 'https://thesvg.org'
const day = 86_400_000
const manifestSchema = z.object({
  icons: z.array(
    z.object({
      slug: z
        .string()
        .max(120)
        .regex(/^[a-z0-9][a-z0-9-]*$/),
      title: z.string(),
      aliases: z.array(z.string()),
      variants: z.array(z.string()),
    }),
  ),
})

function logoKey(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

export function clientLogoNames(registration: Record<string, unknown> | undefined) {
  const name = typeof registration?.client_name === 'string' ? registration.client_name.trim() : ''
  const redirects = registration?.redirect_uris
  const callback: unknown = Array.isArray(redirects) && redirects.length === 1 ? redirects[0] : null
  const scheme =
    typeof callback === 'string' ? callback.match(/^com\.([a-z0-9-]+)\.[a-z]+:/i) : null

  return [
    ...new Set(
      [name, name.replace(/\s+(?:mcp client|mcp|ios|android)$/i, ''), scheme?.[1] ?? ''].map(
        logoKey,
      ),
    ),
  ].filter(Boolean)
}

type CatalogIndex = {
  byName: Map<string, Set<string>>
  slugs: Set<string>
}
let index: { until: number; entries: Promise<CatalogIndex> } | undefined
const images = new Map<string, { until: number; image: Promise<string | null> }>()

function catalogIndex() {
  if (!index || index.until <= Date.now()) {
    const entries: Promise<CatalogIndex> = loadIndex().catch(() => {
      if (index?.entries === entries) {
        index.until = Date.now() + 60_000
      }

      return { byName: new Map(), slugs: new Set() }
    })
    index = { until: Date.now() + day, entries }
  }

  return index.entries
}

async function loadIndex() {
  const body = await fetchCatalog(
    `${origin}/api/registry.json`,
    false,
    false,
    AbortSignal.timeout(3_000),
  )
  const manifest = manifestSchema.parse(body === null ? null : JSON.parse(body))
  const byName = new Map<string, Set<string>>()
  const slugs = new Set<string>()

  for (const { slug, title, aliases, variants } of manifest.icons) {
    if (!variants.includes('default')) {
      continue
    }

    slugs.add(slug)
    for (const key of [slug, title, ...aliases].map(logoKey)) {
      const matches = byName.get(key) ?? new Set<string>()
      matches.add(slug)
      byName.set(key, matches)
    }
  }

  return { byName, slugs }
}

async function loadIcon(slug: string) {
  const [error, svg] = await tryCatch(() => {
    return fetchCatalog(
      `${origin}/icons/${slug}/default.svg`,
      false,
      false,
      AbortSignal.timeout(3_000),
    )
  })

  if (error || !svg || Buffer.byteLength(svg) > 65_536 || !/^\s*<svg[\s>]/i.test(svg)) {
    return null
  }

  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

async function cachedIcon(slug: string) {
  const cached = images.get(slug)

  if (cached && cached.until > Date.now()) {
    return cached.image
  }

  if (images.size >= 128 && !cached) {
    const oldest = images.keys().next().value
    if (oldest) {
      images.delete(oldest)
    }
  }

  const pending = { until: Date.now() + day, image: loadIcon(slug) }
  images.set(slug, pending)
  const image = await pending.image
  if (!image) {
    pending.until = Date.now() + 60_000
  }

  return image
}

export async function catalogClientLogo(names: string[]) {
  if (names.length === 0) {
    return { icon: null, invertInDark: false }
  }

  const { byName, slugs } = await catalogIndex()
  const exact = names.flatMap((name) => {
    const matches = byName.get(name)

    return matches?.size === 1 ? [...matches] : []
  })
  const aliases = names
    .flatMap((name) => clientLogoAliases.get(name) ?? [])
    .filter((slug) => slugs.has(slug))

  for (const slug of new Set([...exact, ...aliases])) {
    const icon = await cachedIcon(slug)

    if (icon) {
      return { icon, invertInDark: slug === 'openai' }
    }
  }

  return { icon: null, invertInDark: false }
}
