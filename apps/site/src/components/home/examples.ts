import claude from '../prototype/scroll-craft/client-marks/claude.svg'
import github from '../prototype/scroll-craft/provider-marks/github.svg'
import calendar from '../prototype/scroll-craft/provider-marks/google-calendar.svg'
import notion from '../prototype/scroll-craft/provider-marks/notion.svg'
import codex from './assets/agents/codex.svg'
import gmail from './assets/gmail.svg'
import railway from './assets/railway.svg'
import slack from './assets/slack.svg'
import vercel from './assets/vercel.svg'

export const clients = [
  { name: 'Codex', icon: codex, readOnly: false },
  { name: 'Claude', icon: claude, readOnly: true },
] as const

// Fictional sessions. The inspector summarises the request and response for
// each tool, without embedding any live Connection IDs or credentials.
export type Step = {
  icon: string
  connection: string
  action: string
  tool: string
  input: string
  result: string
  detail: string
  write?: boolean
}

export type Example = {
  name: string
  symbol: string
  request: string
  steps: readonly Step[]
  answer: string
  readOnlyAnswer: string
}

export const examples = [
  {
    name: 'Launch',
    symbol:
      'M8 16C8 10 12 3 21 3C21 12 14 16 8 16ZM8 16l-2-2m2 2 2 2 M10 9H6l-4 4 6 1m7 0v4l-4 4-1-6M5 17q-2 1-2 4 3 0 4-2M16 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
    request:
      'Check #launch in Slack. If the invite fix is live, add it to the release notes in Notion and email the team.',
    steps: [
      {
        icon: slack,
        connection: 'Team Slack',
        action: 'Reading #launch',
        tool: 'slack_search_messages',
        input: 'in:launch invites',
        result: 'Found PR #479',
        detail: 'Maya linked PR #479 as the last fix needed for launch.',
      },
      {
        icon: github,
        connection: 'GitHub Work',
        action: 'Checking #479',
        tool: 'pull_request_read',
        input: 'web · PR #479',
        result: 'Merged at 10:28',
        detail: 'The team merged the mobile invite fix in commit 3bc58ef.',
      },
      {
        icon: vercel,
        connection: 'Vercel',
        action: 'Checking deploys',
        tool: 'listDeployments',
        input: 'web · production',
        result: 'Live at 10:42',
        detail: 'The production deployment of 3bc58ef is ready.',
      },
      {
        icon: notion,
        connection: 'Team Notion',
        action: 'Updating notes',
        tool: 'notion-update-page',
        input: 'v2.4 · Release notes',
        result: 'Notes updated',
        write: true,
        detail: 'Added “Invite links now open correctly on mobile” to the fixes.',
      },
      {
        icon: gmail,
        connection: 'Work Gmail',
        action: 'Sending email',
        tool: 'sendEmail',
        input: 'Team · v2.4 is live',
        result: 'Email sent',
        write: true,
        detail: 'Sent the team a link to the updated release notes.',
      },
    ],
    answer:
      'The invite fix went live at 10:42. I updated the v2.4 notes and emailed the team a link.',
    readOnlyAnswer:
      'The fix is live. I have read\u2011only access, so the notes are unchanged and I didn’t send an email.',
  },
  {
    name: 'Meeting',
    symbol: 'M4 5h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V6q0-1 1-1ZM7 3v4m10-4v4M3 10h18M8 15l3 3 5-5',
    request:
      'When’s our call with Orbit? Check the notes, #sales and the SSO issue, then email Maya a short agenda.',
    steps: [
      {
        icon: calendar,
        connection: 'Work Calendar',
        action: 'Finding Orbit',
        tool: 'listEvents',
        input: 'Orbit · this week',
        result: 'Fri at 14:00',
        detail: 'Orbit’s pilot review is on Friday from 14:00 to 14:30.',
      },
      {
        icon: notion,
        connection: 'Team Notion',
        action: 'Reading notes',
        tool: 'notion-fetch',
        input: 'Orbit · Pilot notes',
        result: 'SSO required',
        detail: 'Orbit needs single sign-on before they can expand the pilot.',
      },
      {
        icon: slack,
        connection: 'Team Slack',
        action: 'Reading #sales',
        tool: 'slack_search_messages',
        input: 'in:sales Orbit',
        result: '20 more seats',
        detail: 'Maya asked if we could add another 20 seats next week.',
      },
      {
        icon: github,
        connection: 'GitHub Work',
        action: 'Checking SSO',
        tool: 'issue_read',
        input: 'web · Issue #361',
        result: 'SSO in testing',
        detail: 'Issue #361 is open. QA is testing the new sign-in flow.',
      },
      {
        icon: gmail,
        connection: 'Work Gmail',
        action: 'Sending agenda',
        tool: 'sendEmail',
        input: 'Maya · Orbit review',
        result: 'Agenda sent',
        write: true,
        detail: 'Sent Maya a two-item agenda with a link to the SSO issue.',
      },
    ],
    answer:
      'Friday at 14:00. I emailed Maya an agenda covering SSO testing and the 20 extra seats.',
    readOnlyAnswer:
      'Friday at 14:00. I’d cover SSO testing and 20 extra seats. I can’t send mail with read\u2011only access.',
  },
  {
    name: 'Support',
    symbol:
      'M3 14v-2a9 9 0 0 1 18 0v4q0 5-5 5h-3M5 12h2v6H5a2 2 0 0 1-2-2v-2q0-2 2-2ZM19 12h-2v6h2a2 2 0 0 0 2-2v-2q0-2-2-2ZM11 21h2',
    request:
      'Dig into Leo’s PDF bug in #support. Check the logs, file an issue if it’s new and email him the link.',
    steps: [
      {
        icon: slack,
        connection: 'Team Slack',
        action: 'Reading #support',
        tool: 'slack_search_messages',
        input: 'in:support PDF',
        result: 'Export failed',
        detail: 'Leo reported a failed PDF export at 09:14 for a 32-page file.',
      },
      {
        icon: railway,
        connection: 'Railway',
        action: 'Reading logs',
        tool: 'get_logs',
        input: 'PDF worker · 09:14',
        result: '30s timeout',
        detail: 'The export worker hit its 30\u2011second limit on page 28.',
      },
      {
        icon: github,
        connection: 'GitHub Work',
        action: 'Finding issues',
        tool: 'search_issues',
        input: 'PDF export timeout',
        result: 'No duplicates',
        detail: 'No existing issue matches the timeout in the export worker.',
      },
      {
        icon: github,
        connection: 'GitHub Work',
        action: 'Filing issue',
        tool: 'issue_write',
        input: 'New issue · PDF timeout',
        result: 'Opened #512',
        write: true,
        detail: 'Filed #512 with the failing page count and log timestamp.',
      },
      {
        icon: gmail,
        connection: 'Work Gmail',
        action: 'Emailing Leo',
        tool: 'sendEmail',
        input: 'Leo · PDF exports',
        result: 'Link sent',
        write: true,
        detail: 'Sent Leo a link to track the fix in issue #512.',
      },
    ],
    answer: 'The PDF export timed out after 30 seconds. I filed issue #512 and sent Leo the link.',
    readOnlyAnswer:
      'The export timed out after 30 seconds. I can read issues, but I can’t file one or email Leo.',
  },
] as const satisfies readonly Example[]
