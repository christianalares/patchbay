import { skillRootFile } from '@patchbay/contracts'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'

type Folder = {
  files: Array<{ name: string; path: string }>
  folders: Map<string, Folder>
}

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
  return <SkillFileEntries folder={fileTree(paths)} {...selection} />
}

function SkillFileEntries({ folder, selected, onSelect }: FileSelection & { folder: Folder }) {
  return (
    <ul className="ml-3 border-l pl-1">
      {folder.files.map(({ name, path }) => {
        return (
          <li key={path}>
            <Button
              variant="ghost"
              size="sm"
              aria-current={selected === path ? 'true' : undefined}
              className="w-full justify-start gap-2 px-2 font-normal aria-current:bg-accent aria-current:font-medium"
              onClick={() => onSelect(path)}
            >
              <Icon name="fileText" className="text-muted-foreground" />
              <span className="truncate">{name}</span>
            </Button>
          </li>
        )
      })}
      {[...folder.folders].map(([name, nested]) => {
        return (
          <li key={name}>
            <Collapsible defaultOpen>
              <CollapsibleTrigger
                className="group w-full justify-start gap-2 px-2 font-normal"
                render={<Button variant="ghost" size="sm" />}
              >
                <Icon
                  name="chevronRight"
                  className="text-muted-foreground group-aria-expanded:rotate-90"
                />
                <Icon name="folder" className="text-muted-foreground" />
                <span className="truncate">{name}</span>
              </CollapsibleTrigger>
              <CollapsibleContent keepMounted>
                <SkillFileEntries folder={nested} selected={selected} onSelect={onSelect} />
              </CollapsibleContent>
            </Collapsible>
          </li>
        )
      })}
    </ul>
  )
}
