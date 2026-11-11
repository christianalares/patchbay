# Import selected Slack browser sessions

The default selection below is superseded by [ADR 0025](0025-slack-web-api-user-oauth.md)
on 2026-11-11 after the Owner accepted trying app authorization. Browser-session
import and its custody/reconnect boundaries remain supported as an alternative.

Offer SlackCLI browser sign-in as Slack's default setup because the Owner needs user access without registering or installing a developer app. Import only an explicitly selected, verified workspace/user into an encrypted Connection and call a fixed native Slack adapter, preserving live Access Group enforcement and one invocation per call instead of inheriting the external CLI's retry and profile-fallback behavior. Keep official Slack app OAuth available; the [browser-session contract](../design/slack-browser-session-contract.md) records the unofficial API, credential custody and reconnect limits.
