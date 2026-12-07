import { cn } from 'cn'

export function PatchbayLogo({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={cn('size-5 shrink-0 text-patchbay-logo', className)}
      viewBox="11.5 9.5 76 76"
      fill="none"
      stroke="currentColor"
      strokeWidth="4.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 77V30c0-7 5-12 12-12h25c12 0 22 10 22 22S69 62 57 62h-9" />
      <path d="M29 77V31c0-2 2-4 4-4h24a13 13 0 0 1 0 26h-9" />
      <path d="M38 77V36h19a4 4 0 0 1 0 8h-9" />
    </svg>
  )
}
