# Use a shared Slack app for hosted Connections

Allow a PostgreSQL deployment to configure one Slack OAuth App Registration and register one exact dashboard callback. Each authorization attempt binds its initiating browser session, Workspace, and Connection, and each Connection stores its own grant. Installations can continue to use an operator-provided app, and existing Connections reuse their approved app and redirect on the same origin. See the [Slack Web API contract](../design/slack-web-api-contract.md#deployment-configured-slack-app).
