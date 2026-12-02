import { appendFile, readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const lookupJob = 'Check prior PR coverage'
const qualityJob = 'quality'
const stagingBranch = 'staging'

export async function coveredPullRequest(get, push, repository) {
  const { after, before } = push
  if (push.ref !== `refs/heads/${stagingBranch}` || push.created || push.forced || push.deleted) {
    return null
  }

  const merged = await get(`/git/commits/${after}`)
  // A local push can also make GitHub mark a PR merged. Reuse only a merge
  // commit created by GitHub as a single update to the base branch.
  if (
    merged.parents[0]?.sha !== before ||
    merged.committer.email !== 'noreply@github.com' ||
    merged.verification?.verified !== true
  ) {
    return null
  }

  const pulls = await get(`/commits/${after}/pulls`)
  const pull = pulls.find(
    (pull) =>
      pull.merged_at &&
      pull.merge_commit_sha === after &&
      pull.head.sha !== after &&
      pull.base.ref === stagingBranch &&
      pull.base.repo.full_name === repository,
  )
  if (!pull) {
    return null
  }

  const runs = await get(
    `/actions/workflows/quality.yml/runs?event=pull_request&status=success&head_sha=${pull.head.sha}&per_page=5`,
  )
  for (const run of runs.workflow_runs) {
    if (
      run.event !== 'pull_request' ||
      run.conclusion !== 'success' ||
      run.head_sha !== pull.head.sha
    ) {
      continue
    }

    const { jobs, total_count } = await get(
      `/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
    )
    const tests = jobs.filter((job) => job.name !== lookupJob)
    if (
      total_count !== jobs.length ||
      tests.length < 2 ||
      tests.some((job) => job.conclusion !== 'success')
    ) {
      continue
    }

    // The run's head SHA is the PR tip. The post-test step records the exact
    // GitHub test merge commit that actions/checkout used instead.
    const steps = tests.find((job) => job.name === qualityJob)?.steps ?? []
    const prefix = `Verified checkout for PR #${pull.number} at `
    const proof = steps.find(
      (step) => step.conclusion === 'success' && step.name.startsWith(prefix),
    )
    const commit = proof?.name.slice(prefix.length)
    if (!commit || !/^[0-9a-f]{40}$/.test(commit)) {
      continue
    }

    const tested = await get(`/git/commits/${commit}`)
    if (tested.parents[1]?.sha === pull.head.sha && tested.tree.sha === merged.tree.sha) {
      return { pullNumber: pull.number, runId: run.id }
    }
  }

  return null
}

async function main(env) {
  const repository = env.GITHUB_REPOSITORY
  let proof
  try {
    const push = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8'))
    proof = await coveredPullRequest(
      async (path) => {
        const response = await fetch(`${env.GITHUB_API_URL}/repos/${repository}${path}`, {
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          },
          signal: AbortSignal.timeout(10_000),
        })
        if (!response.ok) {
          throw new Error(`GitHub API request failed with status ${response.status}.`)
        }

        return response.json()
      },
      push,
      repository,
    )
  } catch (error) {
    console.warn(`Could not verify prior PR coverage. Running Quality. ${error.message}`)
  }

  const summary = proof
    ? `Reused [Quality run ${proof.runId}](${env.GITHUB_SERVER_URL}/${repository}/actions/runs/${proof.runId}) for PR #${proof.pullNumber}. The tested and pushed Git trees match.`
    : 'No successful PR run verified this push. Running Quality.'
  await appendFile(env.GITHUB_STEP_SUMMARY, `${summary}\n`)
  await appendFile(env.GITHUB_OUTPUT, `reuse=${!!proof}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.env)
}
