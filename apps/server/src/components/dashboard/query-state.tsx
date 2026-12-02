import { Icon, type IconName } from '../icon'
import { Alert, AlertDescription, AlertTitle } from '../ui/alert'
import { Button } from '../ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '../ui/empty'
import { Skeleton } from '../ui/skeleton'

export function QueryError({
  title = 'Could not load this section',
  message,
  onRetry,
}: {
  title?: string
  message: string
  onRetry?: () => void
}) {
  return (
    <Alert variant="destructive" role="alert">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {message}
        {onRetry && (
          <Button variant="outline" className="mt-2 w-fit" onClick={onRetry}>
            Retry
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

export function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-3 rounded-xl border bg-card p-5">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  )
}

export function EmptyState({
  title,
  description,
  icon = 'plug',
}: {
  title: string
  description?: string
  icon?: IconName
}) {
  return (
    <Empty className="rounded-xl border bg-card px-4 py-8">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon name={icon} />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  )
}
