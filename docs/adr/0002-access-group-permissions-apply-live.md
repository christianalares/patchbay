# Access Group permissions apply live

Each Client Authorization follows exactly one Access Group's current permissions. Administrator additions and removals of connections apply to existing authorizations without renewed consent, because ongoing access administration is a core feature; consent must describe this continuing delegation rather than promise a fixed connection list. The server must check current policy when dispatching tools, independently of token refresh or a client's cached catalog.

For each connection in a group, All tools includes tools added later, Selected tools includes only explicit selections, and Read-only includes tools established as read-only while excluding unknown tools until classified. These modes follow live policy without additional user OAuth consent.

The user accepted one group per authorization, live connection changes, and these tool modes on 2026-10-23. [ADR 0015](0015-tool-discovery-and-live-dispatch-policy.md) and its D4 contract settle classification authority, changed definitions, precedence, and the boundary for already dispatched work.
