# Update provider definitions independently of Patchbay

Provider Definitions are versioned data distributed through an independently updated catalog and stored locally in the installation's database; adapter implementations remain application code. Catalog refreshes reveal new compatible providers without requiring a Patchbay upgrade, while changes to an existing connection's endpoint or authentication setup require the operator to apply an update. A local catalog copy keeps existing connections usable when the catalog service is unavailable; genuinely new adapter behavior can still require a software upgrade.

The user accepted this split and update behavior on 2026-10-23. Catalog formats, provenance, compatibility rules, refresh timing, and local overrides remain to be designed.
