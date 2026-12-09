import { skillRootFile } from '@patchbay/contracts'
import { cn } from 'cn'
import type { ReactNode } from 'react'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'

type Folder = {
  files: Array<{ name: string; path: string }>
  folders: Map<string, Folder>
}

const treeItemClass =
  'w-full justify-start gap-2 px-2 font-normal text-muted-foreground hover:text-foreground hover:no-underline'

function fileTree(paths: string[]) {
  const root: Folder = { files: [], folders: new Map() }
  const ordered = [...paths].sort((left, right) => {
    return (
      Number(right === skillRootFile) - Number(left === skillRootFile) || left.localeCompare(right)
    )
  })
  for (const path of ordered) {
    const parts = path.split('/')
    const name = parts.pop() ?? path
    let node = root
    for (const part of parts) {
      let folder = node.folders.get(part)
      if (!folder) {
        folder = { files: [], folders: new Map() }
        node.folders.set(part, folder)
      }
      node = folder
    }
    node.files.push({ name, path })
  }
  return root
}

type FileSelection = {
  selected: string
  onSelect: (path: string) => void
}

export function SkillFileTree({ paths, ...selection }: FileSelection & { paths: string[] }) {
  return <SkillFileEntries folder={fileTree(paths)} directory="" {...selection} />
}

export function SkillTreePanel({ children }: { children: ReactNode }) {
  return (
    <CollapsibleContent
      keepMounted
      className="h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-200 ease-out data-starting-style:h-0 data-starting-style:opacity-0 data-ending-style:h-0 data-ending-style:opacity-0 motion-reduce:transition-none"
    >
      {children}
    </CollapsibleContent>
  )
}

export function SkillTreeChevron() {
  return (
    <Icon
      name="chevronRight"
      className="transition-transform duration-200 group-aria-expanded:rotate-90 motion-reduce:transition-none"
    />
  )
}

function SkillFileEntries({
  folder,
  directory,
  selected,
  onSelect,
}: FileSelection & { folder: Folder; directory: string }) {
  return (
    <ul className="ml-3 border-l pl-1">
      {folder.files.map(({ name, path }) => {
        return (
          <li key={path}>
            <Button
              variant="link"
              size="sm"
              aria-current={selected === path ? 'true' : undefined}
              className={cn(treeItemClass, 'aria-current:text-foreground')}
              onClick={() => onSelect(path)}
            >
              <Icon name="fileText" />
              <span className="truncate">{name}</span>
            </Button>
          </li>
        )
      })}
      {[...folder.folders].map(([name, nested]) => {
        const path = `${directory}${name}/`

        return (
          <li key={name}>
            <Collapsible defaultOpen>
              <CollapsibleTrigger
                className={cn(
                  'group',
                  treeItemClass,
                  selected.startsWith(path) && 'text-foreground',
                )}
                render={<Button variant="link" size="sm" />}
              >
                <SkillTreeChevron />
                <Icon name="folder" />
                <span className="truncate">{name}</span>
              </CollapsibleTrigger>
              <SkillTreePanel>
                <SkillFileEntries
                  folder={nested}
                  directory={path}
                  selected={selected}
                  onSelect={onSelect}
                />
              </SkillTreePanel>
            </Collapsible>
          </li>
        )
      })}
    </ul>
  )
}
