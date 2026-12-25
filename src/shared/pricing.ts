import type { TokenBreakdown } from './types.js';

export function emptyTokenBreakdown(): TokenBreakdown {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
}

export function addTokenBreakdown(target: TokenBreakdown, add: TokenBreakdown): void {
  target.input += add.input;
  target.output += add.output;
  target.cacheRead += add.cacheRead;
  target.cacheWrite += add.cacheWrite;
  target.total += add.total;
}
