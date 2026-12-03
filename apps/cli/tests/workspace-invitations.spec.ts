import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { githubAuthorizationSchema } from '@patchbay/contracts'
import type { BrowserContext, Page } from '@playwright/test'
import Database from 'better-sqlite3'
import { friend, githubFixture, operator } from './github-fixture.js'
import { type createInstallation, expect, test } from './installation.js'
import { readInvitationLink, selectInvitationRole } from './invitation-controls.js'
import { visitPersonalWorkspace, visitWorkspaceDirectory } from './workspace-navigation.js'

type Installation = Awaited<ReturnType<typeof createInstallation>>
type GitHub = Awaited<ReturnType<typeof githubFixture>>

const collaborator = {
  id: 789,
  login: 'collaborator',
  email: 'collaborator@example.test',
}
const coOwner = { id: 1010, login: 'co-owner', email: 'co-owner@example.test' }

function startServer(installation: Installation, github: GitHub) {
  return installation.launch(
    [
      'serve',
      '--data-dir',
      installation.dataDir,
      '--port',
      String(installation.port),
      '--origin',
      installation.url,
    ],
    false,
    undefined,
    { ...github.environment, PATCHBAY_APP_OWNER_GITHUB_ID: String(operator.id) },
  )
}

async function startClaimedInstallation(
  installation: Installation,
  github: GitHub,
  page: Page,
  context: BrowserContext,
  existingAccounts: (typeof friend)[],
) {
  const output = join(installation.directory, 'setup-code')
  const setup = await installation
    .launch(['operator', 'setup', '--data-dir', installation.dataDir, '--output', output, '--json'])
    .result()
  expect(setup.code, setup.stderr).toBe(0)
  const code = await readFile(output, 'utf8')
  const server = startServer(installation, github)
  await server.ready()
  await github.intercept(context)
  await page.goto(`${installation.url}/setup`)
  await page.getByLabel('Setup code', { exact: true }).fill(code.trim())
  await page.getByRole('button', { name: 'Continue with GitHub' }).click()
  await expect(page.getByRole('heading', { name: 'Confirm Installation Operator' })).toBeVisible()
  const confirmed = await page.request.post(`${installation.url}/api/identity/confirm-operator`, {
    headers: browserHeaders(installation.url),
    data: { githubAccountId: String(operator.id) },
  })
  expect(confirmed.status()).toBe(200)
  await page.goto(`${installation.url}/workspaces`)
  await visitPersonalWorkspace(page)

  for (const account of existingAccounts) {
    github.select(account)
    await github.registerSelected(page, account.email)
  }
  github.select(operator)
  return server
}

async function createSharedWorkspace(page: Page, name: string) {
  await visitWorkspaceDirectory(page)
  await page.getByRole('link', { name: 'Create Shared Workspace' }).click()
  await page.getByLabel('Workspace name').fill(name)
  await page.getByRole('button', { name: 'Create Shared Workspace' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()

  return page.url()
}

async function prepareInvitation(page: Page, email: string, role: string) {
  await page.getByRole('button', { name: 'Invite member' }).click()
  await page.getByLabel('Recipient email').fill(email)
  await selectInvitationRole(page, role)
}

async function createInvitation(page: Page, email: string, role: string) {
  await prepareInvitation(page, email, role)
  await page.getByRole('button', { name: 'Create invitation' }).click()
  return readInvitationLink(page)
}

async function confirmWithGitHub(page: Page, url: string, login: string) {
  await page.goto(url)
  await page.getByRole('button', { name: 'Continue with GitHub' }).click()
  await expect(page.getByText(`@${login}`, { exact: true })).toBeVisible()
}

async function acceptInvitation(page: Page, workspace: string, role: string) {
  await page.getByRole('button', { name: 'Accept invitation' }).click()
  await expect(page).toHaveURL(workspace)
  await expect(page.locator('[data-slot="badge"]').filter({ hasText: role })).toBeVisible()
}

async function signIn(page: Page, origin: string) {
  await page.goto(`${origin}/login`)
  await page.getByRole('button', { name: 'Sign in with GitHub' }).click()
}

function browserHeaders(origin: string) {
  return {
    Origin: origin,
    'Content-Type': 'application/json',
    'X-Patchbay-Request': '1',
  }
}

function invitationWriteResponse(page: Page) {
  return page.waitForResponse((response) => {
    return response.url().includes('/_serverFn/') && response.request().method() === 'POST'
  })
}

test('Workspace Owners edit roster roles and stale or unauthorized writes are rejected', async ({
  installation,
  page,
  context,
  browser,
}) => {
  const { url } = installation
  const github = await githubFixture(url)
  const recipientContext = await browser.newContext()
  try {
    await startClaimedInstallation(installation, github, page, context, [friend])
    const ownerPersonalId = new URL(page.url()).pathname.split('/').at(-1) ?? ''
    const workspace = await createSharedWorkspace(page, 'Shared Studio')
    const invitation = await createInvitation(page, friend.email, 'Workspace Member')
    const recipient = await recipientContext.newPage()
    await github.intercept(recipientContext)
    github.select(friend)
    await confirmWithGitHub(recipient, invitation, friend.login)
    await acceptInvitation(recipient, workspace, 'Workspace Member')
    await visitPersonalWorkspace(recipient)
    const friendPersonalId = new URL(recipient.url()).pathname.split('/').at(-1) ?? ''

    await page.reload()
    const roster = page.getByRole('table', { name: 'Workspace members' })
    const role = roster.getByRole('combobox', { name: `Role for ${friend.login}` })
    await expect(roster.getByRole('combobox')).toHaveCount(1)
    await expect(role).toContainText('Workspace Member')
    await role.click()
    const promotion = invitationWriteResponse(page)
    await page.getByRole('option', { name: 'Workspace Admin', exact: true }).click()
    const promoted = await promotion
    expect(promoted.status()).toBe(200)
    await expect(role).toContainText('Workspace Admin')

    const body = promoted.request().postData() ?? ''
    expect(body).toContain(ownerPersonalId)
    const headers = { ...browserHeaders(url), 'X-TSR-ServerFn': 'true' }
    const stale = await page.request.post(promoted.url(), { headers, data: body })
    expect(stale.status()).toBe(409)
    expect(await stale.text()).toContain('WORKSPACE_MEMBER_ROLE_CHANGED')

    await recipient.goto(workspace)
    await expect(recipient.locator('[data-slot="badge"]')).toHaveText('Workspace Admin')
    await expect(recipient.getByRole('combobox', { name: /^Role for/ })).toHaveCount(0)
    const forbidden = await recipient.request.post(promoted.url(), {
      headers,
      data: body.replace(ownerPersonalId, friendPersonalId),
    })
    expect(forbidden.status()).toBe(403)

    await role.click()
    await page.getByRole('option', { name: 'Workspace Member', exact: true }).click()
    await expect(role).toContainText('Workspace Member')
    await recipient.reload()
    await expect(recipient.locator('[data-slot="badge"]')).toHaveText('Workspace Member')
    await expect(recipient.getByRole('button', { name: 'Invite member' })).toHaveCount(0)
  } finally {
    await recipientContext.close()
    await github.close()
  }
})

test('an invitation withholds Workspace details until GitHub verifies its recipient', async ({
  installation,
  page,
  context,
  browser,
}) => {
  const github = await githubFixture(installation.url)
  const recipientContext = await browser.newContext()
  const workspaceName = 'Private rehearsal studio'
  const role = 'Workspace Admin'
  try {
    await startClaimedInstallation(installation, github, page, context, [friend])
    const workspace = await createSharedWorkspace(page, workspaceName)
    const invitation = await createInvitation(page, friend.email, role)
    const recipient = await recipientContext.newPage()

    // The sender is signed in but has no recipient consent for this invitation.
    for (const viewer of [recipient, page]) {
      const navigation = await viewer.goto(invitation)
      const html = await navigation?.text()
      expect(html).toBeDefined()
      for (const detail of [workspaceName, role, friend.email]) {
        expect(html).not.toContain(detail)
        await expect(viewer.getByText(detail, { exact: true })).toHaveCount(0)
      }
      await expect(viewer.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible()
    }

    await github.intercept(recipientContext)
    github.select(collaborator)
    await recipient.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(recipient.getByRole('alert')).toContainText(
      'GitHub could not verify the recipient email',
    )
    await expect(recipient.getByText(role, { exact: true })).toHaveCount(0)
    await expect(recipient.getByRole('heading', { name: `Join ${workspaceName}` })).toHaveCount(0)

    github.select(friend)
    await confirmWithGitHub(recipient, invitation, friend.login)
    await expect(recipient.getByRole('heading', { name: `Join ${workspaceName}` })).toBeVisible()
    await expect(recipient.getByText(role, { exact: true })).toBeVisible()
    await expect(recipient.getByText(friend.email, { exact: true })).toBeVisible()
    await acceptInvitation(recipient, workspace, role)
  } finally {
    await recipientContext.close()
    await github.close()
  }
})

test('a lost recipient session keeps the open invitation available for confirmation', async ({
  installation,
  page,
  context,
  browser,
}) => {
  const { url } = installation
  const github = await githubFixture(url)
  const recipientContext = await browser.newContext()
  const workspaceName = 'Studio'
  try {
    await startClaimedInstallation(installation, github, page, context, [friend])
    const workspace = await createSharedWorkspace(page, workspaceName)
    const invitation = await createInvitation(page, friend.email, 'Workspace Member')
    await github.intercept(recipientContext)
    github.select(friend)
    const recipient = await recipientContext.newPage()
    await confirmWithGitHub(recipient, invitation, friend.login)

    const logout = await recipient.request.post(`${url}/api/identity/logout`, {
      headers: browserHeaders(url),
    })
    expect(logout.ok()).toBe(true)
    const rejectedAccept = invitationWriteResponse(recipient)
    await recipient.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(recipient.getByRole('alert')).toContainText(
      'Confirm your GitHub account for this invitation again',
    )
    expect((await rejectedAccept).status()).toBe(409)
    await expect(recipient).toHaveURL(invitation)
    await expect(recipient.getByRole('heading', { name: `Join ${workspaceName}` })).toHaveCount(0)
    await expect(recipient.getByText(`@${friend.login}`, { exact: true })).toHaveCount(0)
    await expect(recipient.getByText(friend.email, { exact: true })).toHaveCount(0)
    await expect(recipient.getByText('Workspace Member', { exact: true })).toHaveCount(0)

    await recipient.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(recipient.getByText(`@${friend.login}`, { exact: true })).toBeVisible()
    await acceptInvitation(recipient, workspace, 'Workspace Member')
  } finally {
    await recipientContext.close()
    await github.close()
  }
})

test('an Owner can invite a new Admin through a verified secondary GitHub email while public signup is off', async ({
  installation,
  page,
  context,
  browser,
}) => {
  const github = await githubFixture(installation.url)
  const recipient = await browser.newContext()
  try {
    const server = await startClaimedInstallation(installation, github, page, context, [])
    const shared = await createSharedWorkspace(page, 'Studio')
    const invitation = await createInvitation(page, ' SECONDARY@example.test ', 'Workspace Admin')

    await github.intercept(recipient)
    github.select(friend)
    const invitee = await recipient.newPage()
    await signIn(invitee, installation.url)
    await expect(invitee.getByRole('alert')).toContainText('Public signup is closed')

    await invitee.goto(invitation)
    await invitee.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(invitee).toHaveURL(shared)
    await expect(
      invitee.locator('[data-slot="badge"]').filter({ hasText: 'Workspace Admin' }),
    ).toBeVisible()

    const personal = await recipient.newPage()
    await personal.goto(`${installation.url}/workspaces`)
    await visitPersonalWorkspace(personal)
    await expect(personal.getByText(friend.email, { exact: true })).toBeVisible()
    await expect(personal.getByText('Installation Operator', { exact: true })).toHaveCount(0)
    await visitWorkspaceDirectory(personal)
    await expect(
      personal.getByRole('link', { name: 'Personal Workspace (Personal)' }),
    ).toBeVisible()
    await expect(personal.getByRole('link', { name: 'Studio (Shared)', exact: true })).toBeVisible()
    await expect(invitee.getByRole('heading', { name: 'Studio' })).toBeVisible()
    await visitWorkspaceDirectory(invitee)
    await expect(invitee.getByRole('link', { name: 'Studio' })).toBeVisible()
    await invitee.getByRole('link', { name: 'Studio' }).click()

    await server.stop()
    await startServer(installation, github).ready()
    await invitee.reload()
    await expect(
      invitee.locator('[data-slot="badge"]').filter({ hasText: 'Workspace Admin' }),
    ).toBeVisible()
    await invitee.goto(invitation)
    await expect(invitee.getByRole('heading', { name: 'Invitation unavailable' })).toBeVisible()
  } finally {
    await recipient.close()
    await github.close()
  }
})

test('a verification-only invitation started before upgrade still requires explicit acceptance', async ({
  installation,
  page,
  context,
  browser,
}) => {
  const github = await githubFixture(installation.url)
  const recipient = await browser.newContext()
  try {
    const server = await startClaimedInstallation(installation, github, page, context, [])
    const workspace = await createSharedWorkspace(page, 'Older Workspace')
    const invitation = await createInvitation(page, friend.email, 'Workspace Member')
    const invitationId = new URL(invitation).pathname.split('/').at(-1)
    const started = await recipient.request.post(`${installation.url}/api/identity/invitation`, {
      headers: browserHeaders(installation.url),
      data: { invitationId },
    })
    expect(started.ok()).toBe(true)
    const authorization: unknown = await started.json()
    const { url } = githubAuthorizationSchema.parse(authorization)
    const state = new URL(url).searchParams.get('state')
    github.select(friend)
    const callback = (await github.authorize(new URL(url))).headers.get('location')
    if (!callback || !state) {
      throw new Error('Missing GitHub callback or state.')
    }
    await server.stop()
    // Earlier releases saved the same OAuth proof and only a verification callback.
    const database = new Database(join(installation.dataDir, 'patchbay.sqlite'), {
      fileMustExist: true,
    })
    try {
      expect(
        database
          .prepare(
            "UPDATE collaborative_verification SET value=json_remove(value, '$.newUserURL') WHERE identifier=?",
          )
          .run(`auth-state:${state}`).changes,
      ).toBe(1)
    } finally {
      database.close()
    }
    await startServer(installation, github).ready()
    const guest = await recipient.newPage()
    await guest.goto(callback)
    await expect(guest.getByRole('heading', { name: 'Join Older Workspace' })).toBeVisible()
    expect((await guest.request.get(workspace)).status()).toBe(404)
    await acceptInvitation(guest, workspace, 'Workspace Member')
  } finally {
    await recipient.close()
    await github.close()
  }
})

test('workspace invitation history records redemption and supports revocation and deletion', async ({
  installation,
  page,
  context,
  browser,
}) => {
  const github = await githubFixture(installation.url)
  const recipient = await browser.newContext()
  try {
    await startClaimedInstallation(installation, github, page, context, [])
    const workspace = await createSharedWorkspace(page, 'Shared Studio')
    const first = await createInvitation(page, '', 'Workspace Member')
    await page.getByRole('link', { name: 'Invitations', exact: true }).click()
    const table = page.getByRole('table', { name: 'Workspace invitations' })
    const active = table.getByRole('row').filter({ hasText: 'Ready to share' })

    // Start the handoff before revocation. A callback in flight must recheck the link.
    const invitationId = new URL(first).pathname.split('/').at(-1)
    const started = await recipient.request.post(`${installation.url}/api/identity/invitation`, {
      headers: browserHeaders(installation.url),
      data: { invitationId },
    })
    expect(started.ok()).toBe(true)
    const { url } = githubAuthorizationSchema.parse(await started.json())
    github.select(friend)
    const callback = (await github.authorize(new URL(url))).headers.get('location')
    if (!callback) {
      throw new Error('Missing GitHub callback.')
    }

    await active.getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('button', { name: 'Confirm revocation' }).click()
    const revoked = table.getByRole('row').filter({ hasText: 'Revoked' })
    await expect(revoked).toBeVisible()
    expect((await recipient.request.get(callback, { maxRedirects: 0 })).headers().location).toBe(
      `/invitations/${invitationId}?github=failed`,
    )
    await revoked.getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('button', { name: 'Confirm deletion' }).click()
    await expect(revoked).toHaveCount(0)

    const create = page.getByRole('button', { name: 'Create invitation' })
    await create.click()
    const invite = page.getByRole('dialog', { name: 'Invite member' })
    await expect(invite.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
    await invite.getByRole('button', { name: 'Close dialog', exact: true }).click()
    await expect(invite).toHaveCount(0)
    await create.click()
    await invite.getByRole('button', { name: 'Create invitation' }).click()
    const second = await readInvitationLink(page)
    expect(second).not.toBe(first)
    const guest = await recipient.newPage()
    await github.intercept(recipient)
    await guest.goto(second)
    await guest.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(guest).toHaveURL(workspace)
    await page.reload()
    const used = table.getByRole('row').filter({ hasText: 'Anyone with the link' })
    await expect(used).toContainText('Used')
    await expect(used.getByRole('cell').nth(-2).locator('time')).toHaveAttribute('datetime', /^20/)
    await expect(used.getByRole('button', { name: 'Copy link' })).toHaveCount(0)
  } finally {
    await recipient.close()
    await github.close()
  }
})

test('current Workspace roles control who can issue invitations and what role they can appoint', async ({
  installation,
  page,
  context,
  browser,
}) => {
  const { url } = installation
  const github = await githubFixture(url)
  const adminContext = await browser.newContext()
  const memberContext = await browser.newContext()
  try {
    await startClaimedInstallation(installation, github, page, context, [
      friend,
      collaborator,
      coOwner,
    ])
    const personal = page.url()
    await expect(page.getByRole('button', { name: 'Invite member' })).toHaveCount(0)
    await page.goto(`${personal}/invite`)
    await expect(page.getByRole('heading', { name: 'Workspace not found' })).toBeVisible()
    const workspace = await createSharedWorkspace(page, 'Studio')
    const adminInvite = await createInvitation(page, friend.email, 'Workspace Admin')

    const admin = await adminContext.newPage()
    await github.intercept(adminContext)
    github.select(friend)
    await confirmWithGitHub(admin, adminInvite, friend.login)
    await acceptInvitation(admin, workspace, 'Workspace Admin')
    await admin.getByRole('button', { name: 'Invite member' }).click()
    const roleSelector = admin.getByRole('combobox', { name: 'Workspace role' })
    await expect(roleSelector).toContainText('Workspace Member')
    await roleSelector.click()
    await expect(admin.getByRole('option')).toHaveCount(1)
    await expect(
      admin.getByRole('option', { name: 'Workspace Member', selected: true }),
    ).toBeVisible()
    await admin.goto(workspace)

    await page.goto(workspace)
    await prepareInvitation(page, coOwner.email, 'Workspace Owner')
    // The inviter's old form is still open after the browser signs in as the Admin.
    const signInTab = await context.newPage()
    await signIn(signInTab, url)
    await visitPersonalWorkspace(signInTab)
    await expect(signInTab.getByText(`@${friend.login}`, { exact: true })).toBeVisible()
    const staleWrite = invitationWriteResponse(page)
    await page.getByRole('button', { name: 'Create invitation' }).click()
    const staleResponse = await staleWrite
    expect(staleResponse.status()).toBe(409)
    expect(await staleResponse.text()).toContain('WORKSPACE_SESSION_CHANGED')
    const previousPersonalId = new URL(personal).pathname.split('/').at(-1) ?? ''
    const currentPersonalId = new URL(signInTab.url()).pathname.split('/').at(-1) ?? ''
    const staleBody = staleResponse.request().postData() ?? ''
    expect(previousPersonalId).toMatch(/^[0-9a-f-]{36}$/)
    expect(currentPersonalId).toMatch(/^[0-9a-f-]{36}$/)
    expect(staleBody).toContain(previousPersonalId)

    const forbidden = await admin.request.post(staleResponse.url(), {
      headers: { ...browserHeaders(url), 'X-TSR-ServerFn': 'true' },
      data: staleBody.replace(previousPersonalId, currentPersonalId),
    })
    expect(forbidden.status()).toBe(403)
    expect(await forbidden.text()).toContain('You cannot invite someone to this Workspace role.')

    const memberInvite = await createInvitation(admin, collaborator.email, 'Workspace Member')
    const member = await memberContext.newPage()
    await github.intercept(memberContext)
    github.select(collaborator)
    await confirmWithGitHub(member, memberInvite, collaborator.login)
    await acceptInvitation(member, workspace, 'Workspace Member')
    await expect(member.getByRole('button', { name: 'Invite member' })).toHaveCount(0)
    await member.goto(`${workspace}/invite`)
    await expect(member.getByRole('heading', { name: 'Workspace not found' })).toBeVisible()

    github.select(operator)
    await signIn(signInTab, url)
    await visitPersonalWorkspace(signInTab)
    await expect(signInTab).toHaveURL(personal)
    await signInTab.goto(workspace)
    const ownerInvite = await createInvitation(signInTab, coOwner.email, 'Workspace Owner')
    github.select(coOwner)
    await confirmWithGitHub(member, ownerInvite, coOwner.login)
    await acceptInvitation(member, workspace, 'Workspace Owner')
    await expect(member.getByRole('button', { name: 'Invite member' })).toBeVisible()

    await signInTab.goto(workspace)
    const duplicate = await createInvitation(signInTab, friend.email, 'Workspace Owner')
    github.select(friend)
    await confirmWithGitHub(admin, duplicate, friend.login)
    const rejectedAccept = invitationWriteResponse(admin)
    await admin.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(admin.getByRole('alert')).toContainText(
      'You are already a member of this Shared Workspace.',
    )
    expect((await rejectedAccept).status()).toBe(409)
    await admin.goto(workspace)
    await expect(
      admin.locator('[data-slot="badge"]').filter({ hasText: 'Workspace Admin' }),
    ).toBeVisible()

    for (const operation of ['invite-member', 'accept-invitation', 'update-member-role']) {
      const response = await member.request.post(`${url}/api/auth/organization/${operation}`, {
        headers: browserHeaders(url),
        data: {},
      })
      expect(response.status()).toBe(404)
    }
  } finally {
    await memberContext.close()
    await adminContext.close()
    await github.close()
  }
})

test('each invitation requires fresh verification and consent from its own GitHub browser session', async ({
  installation,
  page,
  context,
  browser,
}) => {
  const { url } = installation
  const github = await githubFixture(url)
  const recipientContext = await browser.newContext()
  const wrongBrowser = await browser.newContext()
  try {
    await startClaimedInstallation(installation, github, page, context, [friend])
    const studio = await createSharedWorkspace(page, 'Studio')
    const firstInvite = await createInvitation(page, friend.email, 'Workspace Member')
    const kitchen = await createSharedWorkspace(page, 'Kitchen')
    const secondInvite = await createInvitation(page, friend.email, 'Workspace Member')
    const recipient = await recipientContext.newPage()
    await github.intercept(recipientContext)

    github.select(collaborator)
    await recipient.goto(firstInvite)
    await recipient.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(recipient.getByRole('alert')).toContainText(
      'GitHub could not verify the recipient email',
    )
    await expect(recipient.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0)
    await signIn(recipient, url)
    await expect(recipient.getByRole('alert')).toContainText('Public signup is closed')

    const secondConsent = await recipientContext.newPage()
    github.select(friend)
    await confirmWithGitHub(secondConsent, secondInvite, friend.login)
    await recipient.goto(firstInvite)
    await expect(recipient.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0)

    for (const account of [
      { ...friend, email: 'moved@example.test' },
      { ...friend, verified: false },
      { ...friend, id: 998, login: 'different-account' },
    ]) {
      github.select(account)
      await recipient.goto(firstInvite)
      await recipient.getByRole('button', { name: 'Continue with GitHub' }).click()
      await expect(recipient.getByRole('alert')).toContainText(
        'GitHub could not verify the recipient email',
      )
      await expect(recipient.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0)
    }

    github.select(friend)
    const started = await recipient.request.post(`${url}/api/identity/invitation`, {
      headers: browserHeaders(url),
      data: { invitationId: new URL(firstInvite).pathname.split('/').at(-1) },
    })
    expect(started.ok()).toBe(true)
    const body: unknown = await started.json()
    const authorization = githubAuthorizationSchema.parse(body)
    const authorized = await github.authorize(new URL(authorization.url))
    const callback = authorized.headers.get('location')

    if (!callback) {
      throw new Error('Expected the GitHub fixture callback.')
    }

    const exchanges = github.tokenExchanges
    const rejected = await wrongBrowser.request.get(callback, {
      maxRedirects: 0,
    })
    expect(rejected.status()).toBe(303)
    expect(rejected.headers().location).toBe(`${new URL(firstInvite).pathname}?github=failed`)
    expect(github.tokenExchanges).toBe(exchanges)

    await confirmWithGitHub(recipient, firstInvite, friend.login)
    await secondConsent.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(secondConsent.getByRole('alert')).toContainText(
      'Confirm your GitHub account for this invitation again',
    )
    await acceptInvitation(recipient, studio, 'Workspace Member')
    await visitWorkspaceDirectory(recipient)
    await expect(
      recipient.getByRole('link', { name: 'Studio (Shared)', exact: true }),
    ).toBeVisible()
    await expect(
      recipient.getByRole('link', { name: 'Kitchen (Shared)', exact: true }),
    ).toHaveCount(0)

    await confirmWithGitHub(secondConsent, secondInvite, friend.login)
    const sameConfirmation = await recipientContext.newPage()
    await sameConfirmation.goto(secondInvite)
    const confirmations = [secondConsent, sameConfirmation]
    await Promise.all(
      confirmations.map((tab) => tab.getByRole('button', { name: 'Accept invitation' }).click()),
    )
    await expect.poll(() => confirmations.filter((tab) => tab.url() === kitchen).length).toBe(1)
    const replay = confirmations.find((tab) => tab.url() !== kitchen)

    if (!replay) {
      throw new Error('Expected the second acceptance to remain on the invitation page.')
    }

    await expect(replay.getByRole('heading', { name: 'Invitation unavailable' })).toBeVisible()
    await recipient.goto(kitchen)
    await expect(
      recipient.locator('[data-slot="badge"]').filter({ hasText: 'Workspace Member' }),
    ).toBeVisible()
    await visitWorkspaceDirectory(recipient)
    await expect(recipient.getByRole('link', { name: 'Studio' })).toBeVisible()
    await recipient.getByRole('link', { name: 'Studio' }).click()
  } finally {
    await wrongBrowser.close()
    await recipientContext.close()
    await github.close()
  }
})

test('an expired consent can be renewed while the invitation is still pending', async ({
  installation,
  page,
  context,
  browser,
}) => {
  await installation.advanceClock(0)
  const github = await githubFixture(installation.url)
  const recipientContext = await browser.newContext()
  try {
    await startClaimedInstallation(installation, github, page, context, [friend])
    const workspace = await createSharedWorkspace(page, 'Studio')
    const invitation = await createInvitation(page, friend.email, 'Workspace Member')

    await github.intercept(recipientContext)
    github.select(friend)
    const recipient = await recipientContext.newPage()
    await confirmWithGitHub(recipient, invitation, friend.login)
    await installation.advanceClock(10 * 60 * 1000 + 1)
    await recipient.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(recipient.getByRole('alert')).toContainText(
      'Confirm your GitHub account for this invitation again',
    )
    await expect(recipient.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0)
    await recipient.getByRole('button', { name: 'Continue with GitHub' }).click()
    await expect(recipient.getByText(`@${friend.login}`, { exact: true })).toBeVisible()
    await acceptInvitation(recipient, workspace, 'Workspace Member')
  } finally {
    await recipientContext.close()
    await github.close()
  }
})

test('consent cannot apply after the inviter loses authority to appoint the role', async ({
  installation,
  page,
  context,
  browser,
}) => {
  const github = await githubFixture(installation.url)
  const adminContext = await browser.newContext()
  const inviteeContext = await browser.newContext()
  try {
    const server = await startClaimedInstallation(installation, github, page, context, [
      friend,
      collaborator,
    ])
    const workspace = await createSharedWorkspace(page, 'Studio')
    const adminInvite = await createInvitation(page, friend.email, 'Workspace Admin')

    await github.intercept(adminContext)
    const admin = await adminContext.newPage()
    github.select(friend)
    await confirmWithGitHub(admin, adminInvite, friend.login)
    await acceptInvitation(admin, workspace, 'Workspace Admin')
    const pending = await createInvitation(admin, collaborator.email, 'Workspace Member')

    await github.intercept(inviteeContext)
    const invitee = await inviteeContext.newPage()
    github.select(collaborator)
    await confirmWithGitHub(invitee, pending, collaborator.login)

    // Stage the demotion in the stopped fixture until the dashboard can change roles.
    await server.stop()
    const fixture = new Database(join(installation.dataDir, 'patchbay.sqlite'), {
      fileMustExist: true,
    })
    try {
      const result = fixture
        .prepare(`
        UPDATE collaborative_member SET role = 'member'
        WHERE organization_id = (SELECT organization_id FROM workspace WHERE id = ?)
          AND user_id = (SELECT user_id FROM collaborative_account WHERE provider_id = 'github' AND account_id = ?)
      `)
        .run(new URL(workspace).pathname.split('/').at(-1), String(friend.id))
      expect(result.changes).toBe(1)
    } finally {
      fixture.close()
    }
    await startServer(installation, github).ready()

    await admin.goto(workspace)
    await expect(
      admin.locator('[data-slot="badge"]').filter({ hasText: 'Workspace Member' }),
    ).toBeVisible()
    await page.goto(`${workspace}/invite`)
    const withdrawn = page.getByRole('row').filter({ hasText: collaborator.email })
    await expect(withdrawn.getByText('Unavailable', { exact: true })).toBeVisible()
    await expect(withdrawn.getByRole('button', { name: 'Copy link' })).toHaveCount(0)
    await expect(withdrawn.getByRole('button', { name: 'Delete' })).toBeVisible()

    await invitee.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(invitee.getByRole('heading', { name: 'Invitation unavailable' })).toBeVisible()
    await invitee.goto(`${installation.url}/workspaces`)
    await visitPersonalWorkspace(invitee)
    await expect(invitee.getByText(`@${collaborator.login}`, { exact: true })).toBeVisible()
    await visitWorkspaceDirectory(invitee)
    await expect(invitee.getByRole('link', { name: 'Personal Workspace (Personal)' })).toBeVisible()
    await expect(invitee.getByRole('link', { name: 'Studio (Shared)' })).toHaveCount(0)
  } finally {
    await inviteeContext.close()
    await adminContext.close()
    await github.close()
  }
})
