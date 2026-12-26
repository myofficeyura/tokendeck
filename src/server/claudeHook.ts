import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ClaudeHookStatus } from '../shared/types.js';
import { DATA_DIR } from './store.js';

const CLAUDE_LIVE_FILE = path.join(DATA_DIR, 'claude_live.json');
const CLAUDE_HOOK_SCRIPT = path.join(DATA_DIR, 'claude-hook.mjs');
const PREV_STATUSLINE_FILE = path.join(DATA_DIR, 'prev_claude_statusline.json');
const CLAUDE_SETTINGS_FILE = path.join(os.homedir(), '.claude', 'settings.json');
const CLAUDE_SETTINGS_BACKUP = path.join(DATA_DIR, 'claude_settings.backup.json');

export interface ClaudeLiveWindow {
  used_percentage?: number;
  resets_at?: number | string | null;
}

interface ClaudeLivePayload {
  updatedAt?: string;
  five_hour?: ClaudeLiveWindow | null;
  seven_day?: ClaudeLiveWindow | null;
}

const HOOK_SCRIPT_SOURCE = `#!/usr/bin/env node
// tokendeck statusLine hook for Claude Code
// Saves rate_limits from the session JSON on stdin to ~/.tokendeck/claude_live.json,
// then forwards stdin to any previously configured statusLine command.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const dataDir = path.join(os.homedir(), '.tokendeck');
const liveFile = path.join(dataDir, 'claude_live.json');
const prevFile = path.join(dataDir, 'prev_claude_statusline.json');

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

let raw = '';
try {
  raw = fs.readFileSync(0, 'utf8');
  const limits = JSON.parse(raw)?.rate_limits;
  if (limits?.five_hour || limits?.seven_day) {
    // Claude Code may send only one window; keep the last known value of the other
    const last = readJson(liveFile);
    const record = {
      updatedAt: new Date().toISOString(),
      five_hour: limits.five_hour || last?.five_hour || null,
      seven_day: limits.seven_day || last?.seven_day || null,
    };
    // Several Claude Code sessions can run this at once, so each writes its own temp file
    const tmp = liveFile + '.' + process.pid + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(record, null, 2), 'utf8');
      fs.renameSync(tmp, liveFile);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
} catch {
  // Never break Claude Code if the stdin payload varies
}

// Forward stdin to any previous statusLine command so nothing is lost
const prev = readJson(prevFile);
if (typeof prev?.command === 'string' && prev.command.trim()) {
  const child = spawnSync(prev.command, {
    input: raw,
    shell: true,
    encoding: 'utf8',
    timeout: 4000,
    windowsHide: true,
  });
  if (child.stdout) process.stdout.write(child.stdout);
}
`;

/** Windows editors may save JSON with a byte order mark, which JSON.parse rejects. */
function parseJson(raw: string): unknown {
  return JSON.parse(raw.replace(/^\uFEFF/, ''));
}

export function readClaudeLiveQuota(): ClaudeLivePayload | null {
  try {
    return parseJson(fs.readFileSync(CLAUDE_LIVE_FILE, 'utf8')) as ClaudeLivePayload | null;
  } catch {
    return null;
  }
}

export function getClaudeHookStatus(live = readClaudeLiveQuota()): ClaudeHookStatus {
  let installed = false;
  try {
    const settings = parseJson(fs.readFileSync(CLAUDE_SETTINGS_FILE, 'utf8')) as {
      statusLine?: { command?: string };
    };
    installed = Boolean(settings.statusLine?.command?.includes('claude-hook.mjs'));
  } catch {
    // Missing or unreadable settings: not installed
  }
  return { installed, lastUpdatedAt: live?.updatedAt ?? null };
}

/** Brings a hook script installed by an older version up to date. */
export function refreshInstalledHook(): void {
  try {
    if (fs.readFileSync(CLAUDE_HOOK_SCRIPT, 'utf8') !== HOOK_SCRIPT_SOURCE) {
      fs.writeFileSync(CLAUDE_HOOK_SCRIPT, HOOK_SCRIPT_SOURCE, 'utf8');
    }
  } catch {
    // Not installed
  }
}

export function installClaudeHook(): { settingsPath: string; scriptPath: string; message: string } {
  let settings: Record<string, unknown> = {};
  let settingsFile = CLAUDE_SETTINGS_FILE;
  let mode = 0o600;
  if (fs.existsSync(CLAUDE_SETTINGS_FILE)) {
    // Follow a dotfiles symlink instead of replacing it
    settingsFile = fs.realpathSync(CLAUDE_SETTINGS_FILE);
    mode = fs.statSync(settingsFile).mode;
    const raw = fs.readFileSync(settingsFile, 'utf8');
    try {
      if (raw.trim()) settings = { ...(parseJson(raw) as Record<string, unknown>) };
    } catch {
      throw new Error('~/.claude/settings.json is not valid JSON. Fix it and try again; nothing was changed.');
    }
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(CLAUDE_HOOK_SCRIPT, HOOK_SCRIPT_SOURCE, 'utf8');
  if (fs.existsSync(settingsFile) && !fs.existsSync(CLAUDE_SETTINGS_BACKUP)) {
    fs.copyFileSync(settingsFile, CLAUDE_SETTINGS_BACKUP);
  }

  const prevStatusLine = settings.statusLine as { command?: string } | undefined;
  if (prevStatusLine?.command?.trim() && !prevStatusLine.command.includes('claude-hook.mjs')) {
    fs.writeFileSync(PREV_STATUSLINE_FILE, JSON.stringify(prevStatusLine, null, 2), 'utf8');
  }
  settings.statusLine = {
    ...prevStatusLine,
    type: 'command',
    command: `node "${CLAUDE_HOOK_SCRIPT.replace(/\\/g, '/')}"`,
  };

  const tmpSettings = `${settingsFile}.tmp`;
  fs.writeFileSync(tmpSettings, JSON.stringify(settings, null, 2), { encoding: 'utf8', mode });
  fs.renameSync(tmpSettings, settingsFile);

  return {
    settingsPath: CLAUDE_SETTINGS_FILE,
    scriptPath: CLAUDE_HOOK_SCRIPT,
    message: 'Claude Code hook installed. Exact 5h & weekly limits sync on your next Claude Code prompt.',
  };
}
