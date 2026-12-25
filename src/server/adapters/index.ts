import type { ProviderAdapter } from '../../shared/types.js';
import { ClaudeAdapter } from './claude.js';
import { CodexAdapter } from './codex.js';
import { AntigravityAdapter } from './antigravity.js';
import { GeminiAdapter } from './gemini.js';

export const PROVIDER_ADAPTERS: ProviderAdapter[] = [
  new ClaudeAdapter(),
  new CodexAdapter(),
  new AntigravityAdapter(),
  new GeminiAdapter(),
];
