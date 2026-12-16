import { createFileRoute } from '@tanstack/react-router'
import {
  GooglePolicy,
  GooglePolicyContact,
  googlePolicyHead,
} from '../components/google-policy/google-policy'

const title = 'Google connection terms'

export const Route = createFileRoute('/terms')({
  head: () => googlePolicyHead(title, '/terms'),
  component: GoogleTerms,
})

function GoogleTerms() {
  return (
    <GooglePolicy title={title}>
      <p>
        These terms apply to Google accounts you connect through the Patchbay OAuth app. For
        support, contact <GooglePolicyContact />.
      </p>

      <h2>Account access</h2>
      <p>
        Connect accounts and data you are entitled to use. Keep credentials private. Choose which
        clients can use each Connection and review the tools they can call. Write tools may change
        data in your Google account when an authorized client calls them.
      </p>

      <h2>Google and connected clients</h2>
      <p>
        Google’s terms and your account or Workspace policies govern access to your Google account.
        Clients you authorize may receive the results of Google tools. Their own terms and data
        practices apply to how they handle those results. See the{' '}
        <a href="/privacy">Google connection privacy policy</a> for details.
      </p>

      <h2>Availability and ending access</h2>
      <p>
        Google permissions, service availability, and Connection settings affect which tools are
        available. Review tool results before relying on them for an important decision.
      </p>
      <p>
        You can disconnect a Connection in Patchbay at any time and revoke the Patchbay OAuth grant
        from <a href="https://myaccount.google.com/connections">Google Account connections</a>.
      </p>
    </GooglePolicy>
  )
}
