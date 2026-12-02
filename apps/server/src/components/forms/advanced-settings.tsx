import type { PropsWithChildren } from 'react'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'

export function AdvancedSettings({
  defaultOpen,
  children,
}: PropsWithChildren<{ defaultOpen: boolean }>) {
  return (
    <Collapsible defaultOpen={defaultOpen}>
      <CollapsibleTrigger render={<Button type="button" variant="outline" className="group" />}>
        <Icon
          name="chevronRight"
          data-icon="inline-start"
          className="group-aria-expanded:rotate-90"
        />
        Advanced settings
      </CollapsibleTrigger>
      <CollapsibleContent keepMounted className="space-y-4 pt-4">
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}
