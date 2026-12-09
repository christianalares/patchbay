import { personalWorkspaceName, type SkillFile, skillRootFile } from '@patchbay/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { queryOptions } from '../../queries'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { PageMain } from '../page'
import { Button } from '../ui/button'
import { SkillFileTree } from './skill-file-tree'

export function SkillsLibrary({ personalId, skillId }: { personalId: string; skillId?: string }) {
  const library = useQuery(queryOptions.skills.library(personalId, skillId))
  const [filePath, setFilePath] = useState(skillRootFile)

  if (library.isPending) {
    return (
      <PageMain>
        <LoadingRows label="Loading Skills…" />
      </PageMain>
    )
  }
  if (library.error) {
    return (
      <PageMain>
        <QueryError title="Skills could not be loaded" message={library.error.message} />
        {skillId && (
          <Link to="/skills" className="text-sm underline">
            Back to Skills
          </Link>
        )}
      </PageMain>
    )
  }

  const { skills, files } = library.data
  const file = files?.find(({ path }) => path === filePath)
  return (
    <main className="-mx-4 -my-6 grid min-h-[calc(100dvh-3.5rem)] sm:-mx-6 md:-my-8 lg:-mx-8 lg:h-[calc(100dvh-3.5rem)] lg:grid-cols-[17rem_minmax(0,1fr)]">
      <nav
        aria-label="Skill library"
        className="min-h-0 min-w-0 border-b bg-muted/40 lg:overflow-y-auto lg:border-r lg:border-b-0"
      >
        <h1 className="border-b px-4 py-4 text-sm font-semibold">{personalWorkspaceName}</h1>
        <ul className="space-y-1 p-3">
          {skills.map((skill) => {
            const active = skill.skillId === skillId
            return (
              <li key={skill.skillId}>
                <Button
                  variant="ghost"
                  size="sm"
                  nativeButton={false}
                  render={<Link to="/skills/$skillId" params={{ skillId: skill.skillId }} />}
                  aria-current={active ? 'page' : undefined}
                  aria-expanded={active}
                  className="w-full justify-start gap-2 px-2 font-normal aria-current:bg-sidebar-accent aria-current:font-medium"
                  onClick={() => {
                    if (active) {
                      setFilePath(skillRootFile)
                    }
                  }}
                >
                  <Icon name={active ? 'folderOpen' : 'folder'} className="text-muted-foreground" />
                  <span className="truncate">{skill.name}</span>
                </Button>
                {active && files && (
                  <div className="mt-1 mb-2">
                    <SkillFileTree
                      paths={files.map(({ path }) => path)}
                      selected={filePath}
                      onSelect={setFilePath}
                    />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </nav>
      <div className="min-h-0 min-w-0 bg-card lg:overflow-y-auto">
        {file && <SkillFileViewer file={file} />}
        {skills.length === 0 && (
          <p className="p-5 text-sm text-muted-foreground">
            No skills yet. Ask your agent to create a skill in Patchbay.
          </p>
        )}
      </div>
    </main>
  )
}

function SkillFileViewer({ file }: { file: SkillFile & { size: number } }) {
  const name = file.path.split('/').at(-1) ?? file.path
  const extension = name.lastIndexOf('.') > 0 ? name.split('.').at(-1)?.toUpperCase() : undefined
  return (
    <section aria-label="Read-only file viewer" className="min-w-0">
      <header className="border-b bg-muted/40 px-4 py-3 text-sm">
        <h2 className="font-medium wrap-anywhere">{name}</h2>
      </header>
      {file.encoding === 'utf-8' ? (
        <pre className="min-h-72 px-4 py-4 font-mono text-[13px] leading-6 whitespace-pre-wrap wrap-anywhere sm:px-5">
          <code>{file.content}</code>
        </pre>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 px-4 py-5 text-sm sm:px-5">
          <dt className="text-muted-foreground">Type</dt>
          <dd>{extension ? `${extension} file` : 'Binary file'}</dd>
          <dt className="text-muted-foreground">Size</dt>
          <dd>
            {file.size.toLocaleString()} {file.size === 1 ? 'byte' : 'bytes'}
          </dd>
        </dl>
      )}
    </section>
  )
}
