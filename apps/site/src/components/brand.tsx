// Geometry from the dashboard's PatchbayLogo.
export const stripes = [
  { name: 'outer', path: 'M20 77V30c0-7 5-12 12-12h25c12 0 22 10 22 22S69 62 57 62h-9' },
  { name: 'middle', path: 'M29 77V31c0-2 2-4 4-4h24a13 13 0 0 1 0 26h-9' },
  { name: 'inner', path: 'M38 77V36h19a4 4 0 0 1 0 8h-9' },
] as const

export function PatchbayMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="11.5 9.5 76 76"
      fill="none"
      stroke="currentColor"
      strokeWidth="4.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {stripes.map(({ name, path }) => {
        return <path key={name} d={path} />
      })}
    </svg>
  )
}

const mark = stripes.map(({ path }) => `<path d="${path}"/>`).join('')
export const favicon = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="11.5 9.5 76 76" fill="none" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"><style>path{stroke:#151516}@media(prefers-color-scheme:dark){path{stroke:#f4f4f4}}</style>${mark}</svg>`)}`
