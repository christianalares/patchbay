# Reusable enrollment passwords for Access Groups

Each Access Group has a generated, reusable Enrollment Password entered into Patchbay's OAuth browser page; its holder can authorize additional clients without the administrator issuing a new invitation for each one. Clients receive separate revocable OAuth authorizations and appear under their Access Group, so shared enrollment authority does not require sharing one runtime credential. This supports human and automated consumers without introducing named human accounts in the first version.

Automated consumers may be authorized once by an operator, then run unattended using client-held OAuth credentials, subject to normal refresh, expiration, and revocation. Fully automated initial authorization is outside the first version.

Reset access generates a new Enrollment Password and invalidates the group's existing browser sessions and Client Authorizations. Individual Client Authorizations can also be revoked separately; ordinary connection and permission changes continue to apply live without re-authentication.

The user accepted enrollment, one-time bot setup, and reset semantics on 2026-10-23. Exact credential storage and session mechanisms remain to be designed; an enrollment password is not a verified personal identity.
