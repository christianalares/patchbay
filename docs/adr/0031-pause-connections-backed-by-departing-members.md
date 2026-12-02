# 0031: Pause shared Connections backed by departing members

When a member leaves a Shared Workspace, pause any Connection in that Workspace that relies on the departing member's own provider authorization. Another authorized member must reconnect it before tool calls resume. A Connection using a valid team-owned provider credential can stay active because its provider authority is independent of that member.
