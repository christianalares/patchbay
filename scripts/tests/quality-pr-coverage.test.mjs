import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coveredPullRequest } from '../quality-pr-coverage.mjs'

const repository = 'example/patchbay'
const testedMerge = 'a'.repeat(40)
const push = { ref: 'refs/heads/staging', before: 'base', after: 'merged' }

function fixture() {
  const calls = []
  const merged = {
    parents: [{ sha: 'base' }],
    tree: { sha: 'tree' },
    committer: { email: 'noreply@github.com' },
    verification: { verified: true },
  }
  const tested = { parents: [{ sha: 'base' }, { sha: 'head' }], tree: { sha: 'tree' } }
  const pull = {
    number: 42,
    merged_at: '2026-01-01T00:00:00Z',
    merge_commit_sha: 'merged',
    head: { sha: 'head' },
    base: { ref: 'staging', repo: { full_name: repository } },
  }
  const run = {
    id: 12,
    run_attempt: 2,
    event: 'pull_request',
    head_sha: 'head',
    conclusion: 'success',
  }
  const quality = {
    name: 'quality',
    conclusion: 'success',
    steps: [{ name: `Verified checkout for PR #42 at ${testedMerge}`, conclusion: 'success' }],
  }
  const integration = { name: 'PostgreSQL integration', conclusion: 'success' }
  const responses = new Map([
    ['/git/commits/merged', merged],
    ['/commits/merged/pulls', [pull]],
    [
      '/actions/workflows/quality.yml/runs?event=pull_request&status=success&head_sha=head&per_page=5',
      {
        workflow_runs: [run],
      },
    ],
    [
      '/actions/runs/12/attempts/2/jobs?per_page=100',
      {
        total_count: 3,
        jobs: [{ name: 'Check prior PR coverage', conclusion: 'skipped' }, quality, integration],
      },
    ],
    [`/git/commits/${testedMerge}`, tested],
  ])
  return {
    calls,
    merged,
    pull,
    quality,
    integration,
    responses,
    tested,
    async lookup(path) {
      calls.push(path)
      assert.ok(responses.has(path), `Unexpected lookup for ${path}`)
      return responses.get(path)
    },
  }
}

test('reuses a successful PR run that covered the exact pushed tree', async () => {
  const { lookup } = fixture()
  assert.deepEqual(await coveredPullRequest(lookup, push, repository), {
    pullNumber: 42,
    runId: 12,
  })
})

test('runs tests when a direct push has no matching merged PR', async () => {
  const { lookup, pull } = fixture()
  pull.merge_commit_sha = 'other-commit'
  assert.equal(await coveredPullRequest(lookup, push, repository), null)
})

test('runs the full workflow on production pushes', async () => {
  const { lookup, calls } = fixture()
  assert.equal(
    await coveredPullRequest(lookup, { ...push, ref: 'refs/heads/main' }, repository),
    null,
  )
  assert.deepEqual(calls, [])
})

test('runs tests when a local push automatically closes a PR', async () => {
  const { lookup, merged } = fixture()
  merged.verification.verified = false
  assert.equal(await coveredPullRequest(lookup, push, repository), null)
})

test('runs tests when a push fast-forwards to the PR head', async () => {
  const { lookup, pull } = fixture()
  pull.head.sha = push.after
  assert.equal(await coveredPullRequest(lookup, push, repository), null)
})

test('runs tests when the branch was force-pushed', async () => {
  const { lookup, calls } = fixture()
  assert.equal(await coveredPullRequest(lookup, { ...push, forced: true }, repository), null)
  assert.deepEqual(calls, [])
})

test('runs tests when the tested merge and the pushed files differ', async () => {
  const { lookup, tested } = fixture()
  tested.tree.sha = 'earlier-tree'
  assert.equal(await coveredPullRequest(lookup, push, repository), null)
})

test('runs tests when the successful workflow lacks proof for this PR', async () => {
  const { lookup, quality } = fixture()
  quality.steps[0].name = `Verified checkout for PR #41 at ${testedMerge}`
  assert.equal(await coveredPullRequest(lookup, push, repository), null)
})

test('runs tests when an integration job was skipped', async () => {
  const { lookup, integration } = fixture()
  integration.conclusion = 'skipped'
  assert.equal(await coveredPullRequest(lookup, push, repository), null)
})
