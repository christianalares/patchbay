import { personalWorkspaceName, skillRootFile } from '@patchbay/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { cn } from 'cn'
import { useState } from 'react'
import { workspaceAccessDenied } from '../../lib/connection-workspace'
import { RequestResultError } from '../../lib/request-result'
import { type MutationInput, mutationOptions } from '../../mutations'
import { type QueryOutput, queryOptions } from '../../queries'
import { PageHeading } from '../dashboard/page-heading'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { SkillLocalSyncPrefixForm } from '../forms/skill-local-sync-prefix-form'
import { Icon } from '../icon'
import { PageMain } from '../page'
import { Badge } from '../ui/badge'
import { Button, buttonVariants } from '../ui/button'
import { Collapsible, CollapsibleTrigger } from '../ui/collapsible'
import { DeleteSkillDialog } from './delete-skill-dialog'
import { SkillFileTree, SkillTreePanel } from './skill-file-tree'
import { SkillDetailActions, SkillRowActions } from './skill-status-controls'

type LibrarySkill = QueryOutput['skills']['library']['skills'][number]
type DeleteSkillTarget = {
  name: string
  enabled: boolean
  input: MutationInput['skills']['deleteSkill']
}

export function SkillsLibrary({ personalId, skillId }: { personalId: string; skillId?: string }) {
  const library = useQuery(queryOptions.skills.library(personalId, skillId))
  const unavailable =
    workspaceAccessDenied(library.error) ||
    (library.error instanceof RequestResultError && library.error.code === 'SKILL_UNAVAILABLE')
  if (library.isPending) {
    return (
      <PageMain className="p-4 sm:p-6">
        <LoadingRows label="Loading Skills…" />
      </PageMain>
    )
  }
  if (!library.data || unavailable) {
    return (
      <PageMain className="p-4 sm:p-6">
        <QueryError
          title="Skills could not be loaded"
          message={library.error?.message ?? 'Try opening Skills again.'}
        />
        {skillId && (
          <Link to="/skills" className="text-sm underline">
            Back to Skills
          </Link>
        )}
      </PageMain>
    )
  }

  return (
    <SkillsLibraryContent
      personalId={personalId}
      skillId={skillId}
      data={library.data}
      refreshFailed={!!library.error}
      onRetry={() => {
        void library.refetch()
      }}
    />
  )
}

function SkillsLibraryContent({
  personalId,
  skillId,
  data,
  refreshFailed,
  onRetry,
}: {
  personalId: string
  skillId: string | undefined
  data: QueryOutput['skills']['library']
  refreshFailed: boolean
  onRetry: () => void
}) {
  const navigate = useNavigate()
  const setStatusMutation = useMutation(mutationOptions.skills.setStatus())
  const deleteSkillMutation = useMutation(mutationOptions.skills.deleteSkill())
  const [filePath, setFilePath] = useState(skillRootFile)
  const [treeExpanded, setTreeExpanded] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState<DeleteSkillTarget | null>(null)
  const pending = setStatusMutation.isPending || deleteSkillMutation.isPending

  function changeStatus(skill: LibrarySkill, enabled: boolean) {
    setStatusMutation.mutate({
      personalId,
      skillId: skill.skillId,
      revision: skill.revision,
      enabled,
    })
  }

  function openDelete({ displayName, enabled, skillId, revision, workspaceId }: LibrarySkill) {
    deleteSkillMutation.reset()
    setDeleteTarget({
      name: displayName,
      enabled,
      input: { personalId: workspaceId, skillId, revision },
    })
  }

  function confirmDelete(input: DeleteSkillTarget['input']) {
    deleteSkillMutation.mutate(input, {
      onSuccess: ({ skillId: deletedId }) => {
        setDeleteTarget(null)
        if (deletedId === skillId) {
          void navigate({ to: '/skills', replace: true })
        }
      },
    })
  }

  const { skills, files, localSyncPrefix } = data
  const selectedSkill = skills.find((skill) => skill.skillId === skillId)
  const file = files?.find(({ path }) => path === filePath)
  return (
    <main className="grid min-h-0 flex-1 lg:grid-cols-[17rem_minmax(0,1fr)]">
      {!selectedSkill && <h1 className="sr-only">Skills</h1>}
      <nav
        aria-label="Skill library"
        className="min-h-0 min-w-0 border-b bg-muted/40 lg:overflow-y-auto lg:border-r lg:border-b-0"
      >
        <div className="border-b px-4 py-4">
          <h2 className="text-sm font-semibold">{personalWorkspaceName}</h2>
        </div>
        <SkillLocalSyncPrefixForm personalId={personalId} prefix={localSyncPrefix} />
        <ul className="space-y-1 p-3">
          {skills.map((skill) => {
            const active = skill.skillId === skillId
            const expanded = active && treeExpanded

            return (
              <Collapsible
                key={skill.skillId}
                render={<li />}
                open={expanded}
                onOpenChange={setTreeExpanded}
              >
                <div className="flex min-w-0 items-center gap-1">
                  <div
                    className={cn(
                      'flex min-w-0 flex-1 items-center rounded-md',
                      active && 'bg-sidebar-accent',
                    )}
                  >
                    {active && (
                      <CollapsibleTrigger
                        render={<Button variant="link" size="icon-sm" />}
                        className="cursor-pointer rounded-r-none text-muted-foreground hover:text-foreground"
                        aria-label={`${expanded ? 'Collapse' : 'Expand'} ${skill.displayName}`}
                      >
                        <Icon name={expanded ? 'folderOpen' : 'folder'} />
                      </CollapsibleTrigger>
                    )}
                    <Link
                      to="/skills/$skillId"
                      params={{ skillId: skill.skillId }}
                      aria-current={active ? 'page' : undefined}
                      aria-expanded={expanded}
                      aria-label={
                        skill.enabled ? skill.displayName : `${skill.displayName} Disabled`
                      }
                      title={skill.displayName}
                      className={cn(
                        buttonVariants({ variant: active ? 'link' : 'ghost', size: 'sm' }),
                        'min-w-0 flex-1 justify-start gap-2 px-2 font-normal text-foreground',
                        active && 'rounded-l-none pl-0 font-medium hover:no-underline',
                        !skill.enabled &&
                          'text-foreground/85 hover:text-foreground/85 aria-expanded:text-foreground/85',
                      )}
                      onClick={() => {
                        if (active) {
                          setFilePath(skillRootFile)
                          setTreeExpanded(true)
                        }
                      }}
                    >
                      {!active && <Icon name="folder" className="text-muted-foreground" />}
                      <span className="truncate">
                        {localSyncPrefix && skill.localSyncName ? (
                          <>
                            <span className="opacity-85">{localSyncPrefix}</span>-{skill.name}
                          </>
                        ) : (
                          skill.displayName
                        )}
                      </span>
                    </Link>
                  </div>
                  <SkillRowActions
                    name={skill.displayName}
                    enabled={skill.enabled}
                    pending={pending}
                    onChange={(enabled) => changeStatus(skill, enabled)}
                    onDelete={() => openDelete(skill)}
                  />
                </div>
                {active && files && (
                  <SkillTreePanel>
                    <div className="mt-1 mb-2">
                      <SkillFileTree
                        paths={files.map(({ path }) => path)}
                        selected={filePath}
                        onSelect={setFilePath}
                      />
                    </div>
                  </SkillTreePanel>
                )}
              </Collapsible>
            )
          })}
        </ul>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-col bg-card">
        {selectedSkill && (
          <div className="shrink-0 border-b bg-background px-4 py-4 sm:px-6 sm:py-5">
            <PageHeading
              title={selectedSkill.name}
              description={selectedSkill.description}
              badge={
                <Badge variant={selectedSkill.enabled ? 'success' : 'muted'}>
                  {selectedSkill.enabled ? 'Enabled' : 'Disabled'}
                </Badge>
              }
              actions={
                <SkillDetailActions
                  enabled={selectedSkill.enabled}
                  pending={pending}
                  onChange={(enabled) => changeStatus(selectedSkill, enabled)}
                  onDelete={() => openDelete(selectedSkill)}
                />
              }
            />
            {!selectedSkill.localSyncName && (
              <p className="mt-3 text-sm text-muted-foreground">
                Change the prefix or rename this skill to give it a portable sync name.
              </p>
            )}
          </div>
        )}
        {refreshFailed && (
          <div className="p-4">
            <QueryError
              title="Skills could not be refreshed"
              message="Showing the last loaded Skills. Retry to see recent changes."
              onRetry={onRetry}
            />
          </div>
        )}
        {setStatusMutation.error && (
          <div className="p-4">
            <QueryError
              title="Skill status could not be changed"
              message={setStatusMutation.error.message}
            />
          </div>
        )}
        {file && <SkillFileViewer key={file.path} file={file} />}
        {skills.length === 0 && (
          <p className="p-5 text-sm text-muted-foreground">
            No skills yet. Ask your agent to create a skill in Patchbay.
          </p>
        )}
      </div>
      {deleteTarget && (
        <DeleteSkillDialog
          name={deleteTarget.name}
          enabled={deleteTarget.enabled}
          pending={deleteSkillMutation.isPending}
          error={deleteSkillMutation.error}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => confirmDelete(deleteTarget.input)}
        />
      )}
    </main>
  )
}

type LibraryFile = NonNullable<QueryOutput['skills']['library']['files']>[number]

function SkillFileViewer({ file }: { file: LibraryFile }) {
  const name = file.path.split('/').at(-1) ?? file.path
  const extension = name.lastIndexOf('.') > 0 ? name.split('.').at(-1)?.toUpperCase() : undefined
  return (
    <section
      aria-label="Read-only file viewer"
      className="min-h-0 min-w-0 flex-1 lg:overflow-y-auto"
    >
      <header className="border-b bg-muted/40 px-4 py-3 text-sm lg:sticky lg:top-0 lg:bg-card">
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
