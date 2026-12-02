import type { ComponentProps } from 'react'
import { tabsListVariants } from '../ui/tabs'

export function PageNavigation(props: Omit<ComponentProps<'nav'>, 'className'>) {
  return (
    <nav
      data-variant="line"
      className={tabsListVariants({
        variant: 'line',
        className: 'w-full overflow-x-auto border-b',
      })}
      {...props}
    />
  )
}
