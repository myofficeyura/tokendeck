import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// A throwaway home with stand-ins for the `claude` and `agy` CLIs, set up before the server code loads
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tokendeck-test-'));
const binDir = path.join(home, 'bin');
const dataDir = path.join(home, '.tokendeck');
process.env.HOME = process.env.USERPROFILE = home;
process.env.PATH = binDir + path.delimiter + process.env.PATH;

const write = (file: string, content: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
};
/** Prints reply.json to a `claude` that was sent a get_usage request, and usage.json to `agy usage --json`. */
const installCli = (name: string, script: string) => {
  write(path.join(binDir, `${name}.mjs`), script);
  write(path.join(binDir, `${name}.cmd`), `@node "%~dp0${name}.mjs" %*\r\n`);
  write(path.join(binDir, name), `#!/bin/sh\nexec node "${path.join(binDir, `${name}.mjs`)}" "$@"\n`);
  fs.chmodSync(path.join(binDir, name), 0o755);
};
installCli(
  'claude',
  `import fs from 'node:fs';
const { request_id, request } = JSON.parse(fs.readFileSync(0, 'utf8'));
if (request.subtype !== 'get_usage' || !process.argv.includes('--safe-mode')) process.exit(1);
const rate_limits = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(home, 'claude.json'))}, 'utf8'));
console.log(JSON.stringify({ type: 'system', subtype: 'init' }));
console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id, response: { rate_limits_available: true, rate_limits } } }));`,
);
installCli(
  'agy',
  `import fs from 'node:fs';
if (process.argv.slice(2).join(' ') !== 'usage --json') process.exit(1);
process.stdout.write(fs.readFileSync(${JSON.stringify(path.join(home, 'agy.json'))}, 'utf8'));`,
);

const now = Date.now();
const inMinutes = (m: number) => new Date(now + m * 60_000).toISOString();
const unix = (m: number) => Math.floor(now / 1000) + m * 60;

const { getDashboard, rescan, setDashboardChangeListener } = await import('../src/server/services/dashboard.js');
const view = (id: string) => getDashboard({ forceScan: true }).providers.find((p) => p.id === id)!;
/** Rescans and waits until both CLIs have answered or failed. */
const refresh = async () => {
  const settled = new Promise<void>((resolve) =>
    setDashboardChangeListener(() => {
      if (!getDashboard().refreshing) resolve();
    }),
  );
  rescan();
  await settled;
};

test('Claude shows what /usage shows, not a guess from local logs or an old hook reading', async () => {
  // The hook last fired in the previous window; the current one began 4h09m ago outside this terminal
  write(path.join(dataDir, 'claude_live.json'), {
    updatedAt: inMinutes(-400),
    five_hour: { used_percentage: 37, resets_at: unix(-249) },
    seven_day: { used_percentage: 20, resets_at: unix(4000) },
  });
  write(
    path.join(home, '.claude', 'projects', 'p', 's.jsonl'),
    `${JSON.stringify({ type: 'assistant', timestamp: inMinutes(-4), sessionId: 's', message: { id: 'm', usage: { input_tokens: 9, output_tokens: 9 } } })}\n`,
  );

  // No answer from the CLI: say so instead of inventing 0% or a reset time
  await refresh();
  let claude = view('anthropic');
  assert.deepEqual([claude.fiveHour.usedPercent, claude.fiveHour.resetsAt], [null, null]);
  assert.equal(claude.weekly.usedPercent, 20);
  assert.equal(claude.weekly.speed, null); // Read 400 minutes ago: no speed to show for now
  assert.equal(claude.limitsUpdatedAt, inMinutes(-400));

  write(path.join(home, 'claude.json'), {
    five_hour: { utilization: 1, resets_at: inMinutes(51) },
    seven_day: { utilization: 23, resets_at: inMinutes(4000) },
  });
  await refresh();
  claude = view('anthropic');
  assert.deepEqual([claude.fiveHour.usedPercent, claude.fiveHour.resetsAt], [1, inMinutes(51)]);
  assert.deepEqual([claude.weekly.usedPercent, claude.weekly.resetsAt], [23, inMinutes(4000)]);
  assert.ok(Date.parse(claude.limitsUpdatedAt!) >= now);
  // 1% over the 4h09m since the window began is next to nothing. The hook read 20% of this week 400 minutes ago,
  // which leaves 6.7% for the last 24 hours, and 14.3% is the normal speed
  assert.ok(claude.fiveHour.speed! > 0 && claude.fiveHour.speed! < 0.05);
  assert.ok(Math.abs(claude.weekly.speed! - 0.47) < 0.01);

  // The last good answer survives a failure, with its real age: when the CLI repeats it, or says nothing
  for (const fail of [() => {}, () => fs.rmSync(path.join(home, 'claude.json'))]) {
    fail();
    await refresh();
    assert.equal(view('anthropic').fiveHour.usedPercent, 1);
    assert.equal(view('anthropic').limitsUpdatedAt, claude.limitsUpdatedAt);
  }
});

test('Antigravity reads both model groups from agy', async () => {
  const bucket = (window: string, remaining_fraction: number, reset_time?: string) => ({ window, remaining_fraction, reset_time });
  write(path.join(home, 'agy.json'), {
    command: {
      data: {
        groups: [
          { name: 'Gemini Models', buckets: [bucket('weekly', 0.75, inMinutes(5000)), bucket('5h', 0.93, inMinutes(90))] },
          { name: 'Claude and GPT models', buckets: [bucket('weekly', 1), bucket('5h', 1, '1970-01-01T00:00:00Z')] },
        ],
      },
    },
  });
  await refresh();
  const [gemini, claudeGpt] = view('antigravity').subQuotas!;
  assert.deepEqual([gemini.usedPercent, gemini.resetsAt], [7, inMinutes(90)]);
  assert.deepEqual([gemini.weeklyUsedPercent, gemini.weeklyResetsAt], [25, inMinutes(5000)]);
  // An unused limit is exactly 0%, even though agy gives it the Unix epoch as its reset
  assert.deepEqual([claudeGpt.usedPercent, claudeGpt.resetsAt], [0, null]);
  assert.equal(claudeGpt.speed, 0);
  assert.deepEqual([claudeGpt.weeklyUsedPercent, claudeGpt.weeklyResetsAt], [0, null]);
});

test('Codex ignores the separate limit of a single model', () => {
  const line = (minute: number, limit_id: string, used_percent: number) =>
    JSON.stringify({
      type: 'event_msg',
      timestamp: inMinutes(minute),
      payload: { type: 'token_count', rate_limits: { limit_id, primary: { used_percent, window_minutes: 300, resets_at: unix(60) } } },
    });
  write(
    path.join(home, '.codex', 'sessions', 'r.jsonl'),
    `${line(-9, 'codex', 42)}\n${line(-5, 'codex_bengalfox', 0)}\n`,
  );
  assert.equal(view('openai').fiveHour.usedPercent, 42);
});

test('Download installs the newest version, then restarts, and a failed download changes nothing', async () => {
  // Stands in for npm: refuses until ok.txt exists, then writes a built tokendeck where npm would
  installCli(
    'npm',
    `import fs from 'node:fs';
if (!process.argv.includes('github:myofficeyura/tokendeck') || !fs.existsSync(${JSON.stringify(path.join(home, 'ok.txt'))})) {
  console.error('npm error code ENOTFOUND');
  process.exit(1);
}
fs.mkdirSync('node_modules/tokendeck/dist/server', { recursive: true });
fs.writeFileSync('node_modules/tokendeck/dist/server/index.js', '');`,
  );
  const { startServer } = await import('../src/server/index.js');
  let restarts = 0;
  const { server } = await startServer({ port: 38470, onUpdated: () => restarts++ });
  const update = (headers = {}) => fetch('http://127.0.0.1:38470/api/update', { method: 'POST', headers });
  try {
    assert.equal((await update({ origin: 'http://evil.example' })).status, 403);

    const failed = await update();
    assert.equal(failed.status, 500);
    assert.match(((await failed.json()) as { error: string }).error, /ENOTFOUND/);
    assert.equal(restarts, 0);

    write(path.join(home, 'ok.txt'), '');
    assert.equal((await update()).status, 200);
    assert.ok(fs.existsSync(path.join(dataDir, 'app/node_modules/tokendeck/dist/server/index.js')));
    assert.equal(restarts, 1);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
