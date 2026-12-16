import { createFileRoute } from '@tanstack/react-router'
import {
  GooglePolicy,
  GooglePolicyContact,
  googlePolicyHead,
} from '../components/google-policy/google-policy'

const title = 'Google connection privacy policy'

export const Route = createFileRoute('/privacy')({
  head: () => googlePolicyHead(title, '/privacy'),
  component: GooglePrivacy,
})

function GooglePrivacy() {
  return (
    <GooglePolicy title={title}>
      <p>
        This policy describes how the Patchbay OAuth app handles Google data when you connect a
        Google account to Patchbay. Contact the operator at <GooglePolicyContact /> for questions or
        data requests.
      </p>

      <h2>Data and permissions</h2>
      <p>
        Google shows the permissions requested for the Connection you choose. The tools offered
        depend on the service, the Patchbay installation, and your Workspace settings. The connected
        Google account and the authorization you grant determine which data the tools can access.
      </p>
      <ul>
        <li>
          Gmail can read messages, threads, and labels. Write tools can edit drafts and labels.
        </li>
        <li>Calendar can list calendars and read events. Write tools can edit events and RSVPs.</li>
        <li>
          Drive can find and read files. Write tools can create, copy, and update eligible files.
        </li>
        <li>
          Docs, Sheets, and Slides tools can read or edit document, spreadsheet, or slide content.
        </li>
        <li>Tasks tools can read task lists and create, update, complete, or restore tasks.</li>
        <li>
          Chat tools can read conversations and memberships or change read and notification
          settings.
        </li>
        <li>Contacts can read Google profiles, contacts, and available directory entries.</li>
      </ul>

      <h2>How tools use and share Google data</h2>
      <p>
        Patchbay uses the Google grant to run tools requested by the MCP clients you authorize.
        Patchbay sends the authorized request to Google and returns results to the requesting
        client. These results may contain Google account data, such as a message body or document
        contents. A client or its AI service may process or retain those results under its own
        terms. Choose the clients and tools appropriate for the data you connect.
      </p>
      <p>Patchbay does not sell Google data or use it for advertising or model training.</p>

      <h2>Storage and retention</h2>
      <p>
        Patchbay stores credentials encrypted with the Connection for continued access. It processes
        tool inputs and results to fulfill requests. Patchbay Activity records operational details
        such as the Connection, tool, caller, time, and outcome. They exclude tool input and result
        contents.
      </p>
      <p>
        The active installation retains the stored grant while the Connection uses it. Disconnecting
        or removing the Connection clears the active credential. Encrypted backups can retain a copy
        until the backup expires or is deleted.
      </p>

      <h2>Withdraw access and request deletion</h2>
      <p>
        In Patchbay, remove the Connection or disconnect it in its Authentication settings. Under
        Clients, revoke a client or remove its permissions to stop future requests from it. To
        revoke the grant at Google, use{' '}
        <a href="https://myaccount.google.com/connections">Google Account connections</a>.
      </p>
      <p>
        For deletion of data held by the operator, including backup-related requests, email{' '}
        <GooglePolicyContact />. To delete data retained by a client or AI service, contact that
        service.
      </p>

      <h2>Google API data use</h2>
      <p>
        Patchbay’s use and transfer of information received from Google APIs will adhere to the{' '}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">
          Google API Services User Data Policy
        </a>
        , including its Limited Use requirements.
      </p>
    </GooglePolicy>
  )
}
