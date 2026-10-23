# Domain docs

This repository uses one domain context: root `CONTEXT.md` and `docs/adr/`. App/package folders do not automatically create separate domain contexts.

## Before exploring

Read the root glossary and ADRs relevant to the work. Also follow `AGENTS.md` and the applicable guides in `docs/agents/`.

If a domain document is absent, proceed without flagging it or creating an empty placeholder. Domain-modeling creates documentation when terms and decisions are resolved.

## Language and decisions

Use glossary terms in code, issues, tests, and proposals. Respect its avoided synonyms; Access Groups are policies, and consumers can be people or automated systems. If a needed concept is missing, reconsider the wording or note the gap for domain-modeling.

Keep `CONTEXT.md` a concise domain glossary. Implementation rules belong in `docs/agents/`; discussion records belong in `docs/design/`.

Record accepted architectural trade-offs in sequential `docs/adr/NNNN-slug.md` files. Prefer a title and one to three sentences describing the decision and reason. Do not publish proposals as accepted decisions.

Surface conflicts with existing ADRs explicitly and seek a decision when needed rather than silently overriding them. An ADR or glossary update does not itself approve implementation scope.
