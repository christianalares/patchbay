import { useState } from 'react'
import { DashboardTable } from '../dashboard/dashboard-table'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Input } from '../ui/input'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'

export function ProviderPermissions({ scopes }: { scopes: string[] | null }) {
  const [filter, setFilter] = useState('')
  if (!scopes?.length) {
    return <p className="text-sm text-muted-foreground">The provider did not report permissions.</p>
  }

  const permissions = [...new Set(scopes)]
  const query = filter.trim().toLowerCase()
  const matching = permissions.filter((permission) => permission.toLowerCase().includes(query))

  return (
    <Collapsible className="space-y-2">
      <CollapsibleTrigger
        render={<Button type="button" variant="outline" size="sm" className="group" />}
      >
        Reported permissions ({permissions.length})
        <Icon
          name="chevronRight"
          data-icon="inline-end"
          className="rotate-90 group-aria-expanded:-rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2">
        {permissions.length > 10 && (
          <Input
            aria-label="Filter permissions"
            placeholder="Filter permissions…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        )}
        <div className="max-h-60 overflow-y-auto">
          <DashboardTable aria-label="Reported permissions" className="[&_td]:py-1">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">OAuth scope</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {matching.map((permission) => (
                <TableRow key={permission}>
                  <TableCell className="whitespace-normal">
                    <code className="break-all text-xs">{permission}</code>
                  </TableCell>
                </TableRow>
              ))}
              {!matching.length && (
                <TableRow>
                  <TableCell className="text-muted-foreground">No matching permissions</TableCell>
                </TableRow>
              )}
            </TableBody>
          </DashboardTable>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
