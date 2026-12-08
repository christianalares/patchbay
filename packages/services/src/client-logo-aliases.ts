// Keys are normalized OAuth client names. Values are theSVG slugs in preference order.
export const clientLogoAliases = new Map<string, readonly string[]>([
  ['chatgpt', ['openai-badge', 'openai']],
  ['claudecode', ['claude', 'claude-ai']],
  ['claudedesktop', ['claude', 'claude-ai']],
  ['codex', ['openai-badge', 'openai']],
  ['gemini', ['gemini', 'gemini-google']],
  ['geminicli', ['gemini', 'gemini-google']],
  ['githubcopilotchat', ['github-copilot']],
  ['grok', ['grok-xai']],
  ['openaicodex', ['codex', 'openai-badge', 'openai']],
  ['vscode', ['visual-studio-code']],
])
