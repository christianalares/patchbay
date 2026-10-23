# Issue tracker: GitHub

Issues and approved specs live in [christianalares/patchbay](https://github.com/christianalares/patchbay/issues). Use the `gh` CLI.

Always pass `--repo christianalares/patchbay`; this works even before the local folder has a Git remote. Verify the target before a write.

## Planning specifications

Use the `spec` label for product specifications and planning issues. Keep unresolved decisions and proposed test seams explicit. A broad specification is not an executable `ready-for-agent` issue; bounded implementation work needs its own approved scope and test expectations.

The v1 planning specification is [issue #1](https://github.com/christianalares/patchbay/issues/1). Read its current body and comments when planning related work.

No project board is configured in the repository instructions. Verify board membership when a board is selected and report any access limitation rather than claiming placement succeeded.

## Approved delivery labels

- `question`: a decision gate. Close it with the resolved contract and supporting evidence, then update the affected decisions and dependent tickets.
- `enhancement`: a bounded implementation slice. Its existence does not mean its unresolved contracts are settled.
- `ready-for-agent`: add to an approved implementation slice only when its contracts and concrete test expectations are settled. Native blockers must also be closed before starting.
- `ready-for-human`: real-world or owner acceptance. Check native blockers and external prerequisites; fixture success does not establish acceptance.

Use native GitHub parent/sub-issue and blocking relationships as the canonical graph. Keep conditional adapter/authentication prerequisites explicit in issue bodies until resolved, then add the selected native dependency. Local D/T/H IDs identify the reviewed plan; use actual GitHub issue numbers for tracker references.

Follow [workflow.md](workflow.md) when starting or completing a slice.

## Operations

- Read: `gh issue view <number> --repo christianalares/patchbay --comments`; inspect labels, state, and assignees too.
- List: `gh issue list --repo christianalares/patchbay --state open --json number,title,labels,assignees`. Fetch relevant issue bodies and comments before deciding.
- Create: `gh issue create --repo christianalares/patchbay --title "..." --body-file <file>`.
- Edit/comment: `gh issue edit` or `gh issue comment`, with the issue number and explicit repository. Use `--body-file` for multiline text.
- Labels/assignment: `gh issue edit <number>` with the appropriate add/remove options and explicit repository.
- Close: `gh issue close <number> --repo christianalares/patchbay`, after recording verified acceptance evidence.

"Publish to the issue tracker" means create a GitHub issue from an approved draft. "Fetch the relevant ticket" means read the issue and its comments. Draft specs and ticket breakdowns for approval before publication; existing explicit approval counts. Verify state after mutations and report partial failures without creating duplicates.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## Wayfinding

A map is one issue labelled `wayfinder:map`; its tickets are child issues labelled `wayfinder:<type>` (research, prototype, grilling, or task). Prefer native GitHub sub-issues and issue dependencies through `gh api`. If unavailable, use a map task list, `Part of #<map>`, and `Blocked by: #<number>` pointers.

Read live child, blocker, and assignment state before choosing work. A stored assignment alone does not prove activity. Record decisions and verified evidence, update the map, and close only the ticket's accepted criteria.
