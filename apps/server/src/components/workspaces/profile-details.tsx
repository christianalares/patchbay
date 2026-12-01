import { personalShortcutPrefix } from '@patchbay/contracts'
import type { QueryOutput } from '../../queries'
import { Badge } from '../ui/badge'
import { Card, CardContent } from '../ui/card'
export function ProfileDetails({
  workspace,
}: {
  workspace: NonNullable<QueryOutput['identity']['workspace']>
}) {
  return (
    <Card className="mt-6">
      <CardContent className="space-y-5">
        <dl className="space-y-2">
          <div>
            <dt className="text-sm text-muted-foreground">GitHub account</dt>
            <dd>@{workspace.githubLogin}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Email</dt>
            <dd>{workspace.email}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Shortcut Prefix</dt>
            <dd>{personalShortcutPrefix}</dd>
          </div>
        </dl>
        {workspace.installationOperator && <Badge variant="secondary">Installation Operator</Badge>}
      </CardContent>
    </Card>
  )
}
