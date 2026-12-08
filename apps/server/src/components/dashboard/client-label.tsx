import { cn } from 'cn'
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar'

export function ClientLabel({
  label,
  icon,
  invertInDark = false,
  wrap = false,
}: {
  label: string
  icon?: string | null | undefined
  invertInDark?: boolean
  wrap?: boolean
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5">
      <Avatar aria-hidden="true" size="sm" className="rounded-md after:rounded-md">
        {icon && (
          <AvatarImage
            src={icon}
            alt=""
            className={cn('rounded-none object-contain p-1', invertInDark && 'dark:invert')}
          />
        )}
        <AvatarFallback className="rounded-md bg-brand/10 text-[10px] text-brand">
          {label.slice(0, 2).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <span className={wrap ? 'break-all' : 'max-w-48 truncate'} title={label}>
        {label}
      </span>
    </span>
  )
}
