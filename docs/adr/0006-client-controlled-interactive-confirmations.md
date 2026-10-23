# Leave interactive confirmations to clients initially

The first version enforces OAuth authorization, current Access Group permissions, and tool-level allow/block rules, then executes permitted calls without a Patchbay-owned human approval step. Interactive confirmations remain the responsibility of each client, keeping unattended bots and ordinary MCP use free of a second approval workflow. This means Patchbay does not provide an independent checkpoint for an allowed but unintended action; an optional centrally enforced approval feature can be designed later.

Activity history retains call metadata for 30 days: time, group/client, connection/tool, outcome, and duration. It does not store tool request bodies or results by default.

The user accepted these first-version boundaries on 2026-10-23. Opt-in diagnostics remain a possible later feature.
