# 0026: Reuse an installation Slack app registration

Save the public-client Slack app registration once per installation and reuse it
for new workspace Connections. Each Connection retains its approved OAuth setup
snapshot and user grant, so changing the installation default affects future
bindings without silently reauthorizing working Connections. Store the registration
independently of Connections so removal of the last workspace does not erase it.
See [ADR 0037](0037-use-a-shared-slack-app-for-hosted-connections.md) for the PostgreSQL deployment configuration.
