# Keep named credential scopes inside one MCP Connection

A static remote MCP Connection can contain named credential scopes for one explicitly Owner-declared source account/resource. Discover independently, deduplicate only identical definitions and bind each tool to one deterministic scope, with no credential fallback after denial. This supports complementary Bank Data tokens while preserving account isolation, encrypted binding and live policy; [the contract](../design/mcp-credential-scopes-contract.md) supersedes ADR 0016's one-credential assumption only for this profile.
