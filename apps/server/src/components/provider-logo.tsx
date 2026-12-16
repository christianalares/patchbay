import { cn } from 'cn'
import airtable from '../assets/providers/airtable.png'
import cloudflare from '../assets/providers/cloudflare.svg'
import github from '../assets/providers/github.svg'
import gmail from '../assets/providers/gmail.svg'
import calendar from '../assets/providers/google-calendar.svg'
import docs from '../assets/providers/google-docs.png'
import drive from '../assets/providers/google-drive.svg'
import sheets from '../assets/providers/google-sheets.png'
import neon from '../assets/providers/neon.svg'
import notion from '../assets/providers/notion.svg'
import outlook from '../assets/providers/outlook.svg'
import posthog from '../assets/providers/posthog.svg'
import railway from '../assets/providers/railway.svg'
import slack from '../assets/providers/slack.svg'
import stripe from '../assets/providers/stripe.svg'
import supabase from '../assets/providers/supabase.svg'
import trigger from '../assets/providers/trigger.svg'
import vercel from '../assets/providers/vercel.svg'
import x from '../assets/providers/x.svg'
import { Icon } from './icon'
import { PatchbayLogo } from './patchbay-logo'

const logos = new Map([
  ['airtable', airtable],
  ['gmail', gmail],
  ['calendar', calendar],
  ['notion', notion],
  ['vercel', vercel],
  ['github', github],
  ['supabase', supabase],
  ['trigger', trigger],
  ['railway', railway],
  ['neon', neon],
  ['posthog', posthog],
  ['slack', slack],
  ['stripe', stripe],
  ['cloudflare', cloudflare],
  ['google-docs', docs],
  ['google-drive', drive],
  ['google-sheets', sheets],
  ['outlook', outlook],
  ['x', x],
])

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
  const logo = providerId ? logos.get(providerId) : undefined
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
