import { cn } from 'cn'
import { type ReactNode, useState } from 'react'
import { toolTitle } from '../connections/credential-inventory'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Field, FieldLabel } from '../ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group'

const pageSize = 50

export function ToolSelectionList<Tool extends { id: string; name: string }>({
  tools,
  searchLabel = 'Find tools',
  scrollable = false,
  renderTool,
}: {
  tools: Tool[]
  searchLabel?: string
  scrollable?: boolean
  renderTool: (tool: Tool) => ReactNode
}) {
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const query = search.trim().toLowerCase()
  const matches = query
    ? tools.filter(({ name }) => {
        return name.toLowerCase().includes(query) || toolTitle(name).toLowerCase().includes(query)
      })
    : tools
  const remaining = matches.length - visibleCount

  return (
    <div className="min-w-0 space-y-2">
      {(tools.length > 10 || search !== '') && (
        <InputGroup>
          <InputGroupAddon>
            <Icon name="search" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label={searchLabel}
            placeholder="Find tools…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setVisibleCount(pageSize)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
              }
            }}
          />
        </InputGroup>
      )}
      {matches.length ? (
        <ul
          className={cn(
            'space-y-1 px-2 py-1',
            scrollable && 'max-h-[min(42dvh,24rem)] overflow-y-auto overscroll-contain',
          )}
        >
          {matches.slice(0, visibleCount).map((tool) => {
            return <li key={tool.id}>{renderTool(tool)}</li>
          })}
        </ul>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          No matching tools.
        </p>
      )}
      {remaining > 0 && (
        <div className="flex flex-wrap items-center gap-2 py-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setVisibleCount((count) => count + pageSize)}
          >
            Show more tools
          </Button>
          <span className="text-xs text-muted-foreground">
            Showing {visibleCount} of {matches.length} tools
          </span>
        </div>
      )}
    </div>
  )
}

export function ToolSelectionCheckbox({
  id,
  name,
  checked,
  disabled,
  onChange,
}: {
  id: string
  name: string
  checked: boolean
  disabled: boolean
  onChange: (selected: boolean) => void
}) {
  return (
    <Field orientation="horizontal" className="gap-2 py-1">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      <FieldLabel htmlFor={id} className="wrap-anywhere font-mono">
        {name.startsWith('["openapi",') ? toolTitle(name) : name}
      </FieldLabel>
    </Field>
  )
}
