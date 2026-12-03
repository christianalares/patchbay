import { tryCatch } from '@patchbay/utils'
import { z } from 'zod'
import { fetchCatalog } from './catalog-fetch.js'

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

type CatalogIndex = Map<string, Set<string>>
let index: { until: number; entries: Promise<CatalogIndex> } | undefined
const images = new Map<string, { until: number; image: Promise<string | null> }>()

function catalogIndex() {
  if (!index || index.until <= Date.now()) {
    const entries: Promise<CatalogIndex> = loadIndex().catch(() => {
      if (index?.entries === entries) {
        index.until = Date.now() + 60_000
      }

      return new Map()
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
  const entries: CatalogIndex = new Map()

  for (const { slug, title, aliases, variants } of manifest.icons) {
    if (!variants.includes('default')) {
      continue
    }

    for (const key of [slug, title, ...aliases].map(logoKey)) {
      const matches = entries.get(key) ?? new Set<string>()
      matches.add(slug)
      entries.set(key, matches)
    }
  }

  return entries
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

export async function catalogClientLogo(names: string[]) {
  if (names.length === 0) {
    return null
  }

  const entries = await catalogIndex()
  const slug = names
    .map((name) => entries.get(name))
    .find((matches) => matches?.size === 1)
    ?.values()
    .next().value

  if (!slug) {
    return null
  }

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
