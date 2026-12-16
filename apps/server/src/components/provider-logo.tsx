import { cn } from 'cn'
import { Icon } from './icon'
import { PatchbayLogo } from './patchbay-logo'

const logos = import.meta.glob<string>('../assets/providers/*.{svg,png}', {
  eager: true,
  import: 'default',
  query: '?url',
})

export function ProviderLogo({
  builtIn = false,
  providerId,
  className,
  name,
}: {
  builtIn?: boolean
  providerId?: string | undefined
  name?: string | undefined
  className?: string
}) {
  const logoPath = `../assets/providers/${providerId ?? ''}`
  const logo = logos[`${logoPath}.svg`] ?? logos[`${logoPath}.png`]
  const customIcon = /bank/i.test(name ?? '')
    ? 'bank'
    : /memor/i.test(name ?? '')
      ? 'database'
      : 'plug'

  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-xl border bg-background text-muted-foreground',
        className,
      )}
    >
      {builtIn ? (
        <PatchbayLogo />
      ) : logo ? (
        <img
          src={logo}
          alt=""
          width={24}
          height={24}
          className={cn(
            'size-6 object-contain',
            ['notion', 'vercel', 'github', 'railway', 'x'].includes(providerId ?? '') &&
              'dark:invert',
          )}
        />
      ) : (
        <Icon name={customIcon} className="size-5" />
      )}
    </span>
  )
}
