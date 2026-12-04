import { builtInPatchbayConnection } from '@patchbay/contracts'
import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { PageContent } from '../../../../components/page'
import { Badge } from '../../../../components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../components/ui/table'

const layout = getRouteApi('/_protected/connections/patchbay')

export const Route = createFileRoute('/_protected/connections/patchbay/tools')({
  component: Tools,
})

function Tools() {
  const tools = layout.useLoaderData()

  return (
    <PageContent aria-label="Tools">
      {tools.map(({ name, summary, inputs }) => {
        return (
          <section key={name} className="min-w-0 space-y-4 rounded-xl border bg-card p-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono font-semibold">{name}</h2>
              <Badge variant="secondary">Read-only</Badge>
            </div>
            <p className="text-muted-foreground">{summary}</p>
            {name === builtInPatchbayConnection.connectionList.name && (
              <p>
                One-call MCP request{' '}
                <code className="break-all rounded bg-muted px-1.5 py-0.5 text-xs">
                  {'patchbay.search({"kind":"connections"})'}
                </code>
              </p>
            )}
            <Table aria-label={`${name} inputs`}>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Input</TableHead>
                  <TableHead scope="col">Type</TableHead>
                  <TableHead scope="col">Requirement</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inputs.map(({ name: input, type, required }) => {
                  return (
                    <TableRow key={input}>
                      <TableCell className="font-mono">{input}</TableCell>
                      <TableCell>{type}</TableCell>
                      <TableCell>{required ? 'Required' : 'Optional'}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </section>
        )
      })}
    </PageContent>
  )
}
