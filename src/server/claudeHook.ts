import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ClaudeHookStatus } from '../shared/types.js';
import { DATA_DIR } from './store.js';

export const CLAUDE_LIVE_FILE = path.join(DATA_DIR, 'claude_live.json');
export const CLAUDE_HOOK_SCRIPT = path.join(DATA_DIR, 'claude-hook.mjs');
export const PREV_STATUSLINE_FILE = path.join(DATA_DIR, 'prev_claude_statusline.json');
export const CLAUDE_SETTINGS_FILE = path.join(os.homedir(), '.claude', 'settings.json');
export const CLAUDE_SETTINGS_BACKUP = path.join(DATA_DIR, 'claude_settings.backup.json');

export interface ClaudeLivePayload {
  updatedAt: string;
  five_hour?: {
    used_percentage?: number;
    resets_at?: number | string | null;
  } | null;
  seven_day?: {
    used_percentage?: number;
    resets_at?: number | string | null;
  } | null;
  model?: string | null;
}

const HOOK_SCRIPT_SOURCE = `#!/usr/bin/env node
// tokendeck official Claude Code statusLine hook
// Reads session JSON from stdin (documented Claude Code statusLine contract),
// saves exact rate_limits locally to ~/.tokendeck/claude_live.json,
// and forwards stdin cleanly to any previously configured statusLine command.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const dataDir = path.join(os.homedir(), '.tokendeck');
const liveFile = path.join(dataDir, 'claude_live.json');
const prevFile = path.join(dataDir, 'prev_claude_statusline.json');

let raw = '';
try {
  raw = fs.readFileSync(0, 'utf8');
} catch {
  process.exit(0);
}

try {
  const payload = JSON.parse(raw);
  const rl = payload && payload.rate_limits;
  if (rl && (rl.five_hour || rl.seven_day)) {
    fs.mkdirSync(dataDir, { recursive: true });
    const record = {
      updatedAt: new Date().toISOString(),
      five_hour: rl.five_hour || null,
      seven_day: rl.seven_day || null,
      model: (payload.model && (payload.model.id || payload.model.display_name)) || null,
    };
    const tmp = liveFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(record, null, 2), 'utf8');
    fs.renameSync(tmp, liveFile);
  }
} catch {
  // Never break Claude Code if stdin payload varies
}

// Forward stdin to any previous statusLine command so nothing is lost
try {
  if (fs.existsSync(prevFile)) {
    const prev = JSON.parse(fs.readFileSync(prevFile, 'utf8'));
    if (prev && typeof prev.command === 'string' && prev.command.trim()) {
      const child = spawnSync(prev.command, {
        input: raw,
        shell: true,
        encoding: 'utf8',
        timeout: 4000,
      });
      if (child.stdout) process.stdout.write(child.stdout);
      process.exit(0);
    }
  }
} catch {
  // Fallback quietly
}
`;

export function readClaudeLiveQuota(): ClaudeLivePayload | null {
  try {
    if (!fs.existsSync(CLAUDE_LIVE_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(CLAUDE_LIVE_FILE, 'utf8')) as ClaudeLivePayload;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getClaudeHookStatus(): ClaudeHookStatus {
  let installed = false;
  try {
    if (fs.existsSync(CLAUDE_SETTINGS_FILE)) {
      const settings = JSON.parse(fs.readFileSync(CLAUDE_SETTINGS_FILE, 'utf8')) as {
        statusLine?: { command?: string };
      };
      const cmd = settings?.statusLine?.command ?? '';
      installed = typeof cmd === 'string' && cmd.includes('claude-hook.mjs');
    }
  } catch {
    installed = false;
  }

  const live = readClaudeLiveQuota();
  const hasLiveData = Boolean(
    live &&
      (typeof live.five_hour?.used_percentage === 'number' ||
        typeof live.seven_day?.used_percentage === 'number'),
  );

  return {
    installed,
    hasLiveData,
    lastUpdatedAt: live?.updatedAt ?? null,
  };
}

export function installClaudeHook(): {
  ok: boolean;
  status: ClaudeHookStatus;
  settingsPath: string;
  scriptPath: string;
  message: string;
} {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CLAUDE_HOOK_SCRIPT, HOOK_SCRIPT_SOURCE, 'utf8');

  const claudeDir = path.dirname(CLAUDE_SETTINGS_FILE);
  fs.mkdirSync(claudeDir, { recursive: true });

  let settings: Record<string, unknown> = {};
  if (fs.existsSync(CLAUDE_SETTINGS_FILE)) {
    const existingRaw = fs.readFileSync(CLAUDE_SETTINGS_FILE, 'utf8');
    // Save one-time backup before touching settings
    if (!fs.existsSync(CLAUDE_SETTINGS_BACKUP)) {
      fs.writeFileSync(CLAUDE_SETTINGS_BACKUP, existingRaw, 'utf8');
    }
    try {
      const parsed = JSON.parse(existingRaw);
      if (parsed && typeof parsed === 'object') {
        settings = parsed as Record<string, unknown>;
      }
    } catch {
      settings = {};
    }
  }

  const prevStatusLine = settings.statusLine as { type?: string; command?: string } | undefined;
  if (
    prevStatusLine &&
    typeof prevStatusLine.command === 'string' &&
    prevStatusLine.command.trim() &&
    !prevStatusLine.command.includes('claude-hook.mjs')
  ) {
    fs.writeFileSync(PREV_STATUSLINE_FILE, JSON.stringify(prevStatusLine, null, 2), 'utf8');
  }

  const normalizedScript = CLAUDE_HOOK_SCRIPT.replace(/\\/g, '/');
  settings.statusLine = {
    type: 'command',
    command: `node "${normalizedScript}"`,
  };

  const tmpSettings = `${CLAUDE_SETTINGS_FILE}.tmp`;
  fs.writeFileSync(tmpSettings, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(tmpSettings, CLAUDE_SETTINGS_FILE);

  const status = getClaudeHookStatus();
  return {
    ok: true,
    status,
    settingsPath: CLAUDE_SETTINGS_FILE,
    scriptPath: CLAUDE_HOOK_SCRIPT,
    message:
      'Installed official Claude Code statusLine hook. Exact 5h & weekly limits will auto-sync on your next Claude Code prompt.',
  };
}
