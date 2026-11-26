# 0028: Enforce unique Connection Shortcut names

When Patchbay introduces Connection Shortcuts, enforce installation-wide database uniqueness on the portable shortcut name derived from each Connection's label. The shared create and rename paths reject labels that would claim the same shortcut name, including labels whose punctuation normalizes to the same result. Connection IDs remain the identity for grants and invocation, so changing a label preserves those bindings.

The [server contract](../design/connection-shortcut-server-contract.md#names-and-retained-state) defines the derivation rule and the retained-state migration behavior.
