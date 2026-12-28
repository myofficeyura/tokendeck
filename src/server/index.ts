import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AppSettings,
  DashboardResponse,
  ProviderId,
  ProviderManualState,
  UpdateCheckResult,
} from '../shared/types.js';
import { getClaudeHookStatus, installClaudeHook, refreshInstalledHook } from './claudeHook.js';
import { installLatest } from './desktop.js';
import { PhoneBridgeManager } from './phoneBridge.js';
import { getDashboard, getLocalPathsInfo, rescan, setDashboardChangeListener } from './services/dashboard.js';
import { updateProviderManual, updateSettings } from './store.js';

const APP_VERSION = '2.12.0';
const REMOTE_PKG_URL = 'https://raw.githubusercontent.com/myofficeyura/tokendeck/main/package.json';
const VALID_PROVIDERS = new Set<ProviderId>(['anthropic', 'openai', 'antigravity']);

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const result: UpdateCheckResult = {
    currentVersion: APP_VERSION,
    latestVersion: null,
    updateAvailable: false,
  };
  try {
    const res = await fetch(REMOTE_PKG_URL, {
      signal: AbortSignal.timeout(3500),
      headers: { 'User-Agent': 'tokendeck' },
    });
    if (!res.ok) return { ...result, error: `GitHub returned ${res.status}` };
    const { version } = (await res.json()) as { version: string };
    const isNewer = version.localeCompare(APP_VERSION, 'en', { numeric: true }) > 0;
    return { ...result, latestVersion: version, updateAvailable: isNewer };
  } catch {
    return { ...result, error: 'Unable to reach GitHub right now.' };
  }
}

function isLoopbackRequest(req: express.Request): boolean {
  const addr = req.socket.remoteAddress ?? '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/**
 * Any website open in a browser on this machine can send requests to 127.0.0.1, directly or through
 * a domain it points there, so being loopback is not enough: the page must be tokendeck's own.
 */
const requireOwnPage: express.RequestHandler = (req, res, next) => {
  const { host = '', origin } = req.headers;
  const foreignHost = isLoopbackRequest(req) && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  if (foreignHost || (origin && origin !== `http://${host}`)) {
    res.status(403).json({ error: 'Cross-site requests are not allowed.' });
    return;
  }
  next();
};

const requireHostOnly: express.RequestHandler = (req, res, next) => {
  if (!isLoopbackRequest(req)) {
    res.status(403).json({ error: 'Available from host machine only.' });
    return;
  }
  next();
};

/** Phones on the LAN get the dashboard without the host's folder paths. */
function sendDashboard(req: express.Request, res: express.Response, data: DashboardResponse): void {
  res.json(isLoopbackRequest(req) ? data : { ...data, settings: { ...data.settings, customPaths: {} } });
}

const handleApiError: express.ErrorRequestHandler = (err, req, res, _next) => {
  const message = isLoopbackRequest(req) && err instanceof Error ? err.message : 'Request failed';
  res.status(err?.status ?? 500).json({ error: message });
};

export interface StartServerOptions {
  port?: number;
  demo?: boolean;
  serveClient?: boolean;
  lan?: boolean;
  usb?: boolean;
  /** Called once a newer version is installed and the browser knows, to restart as that version */
  onUpdated?: () => void;
}

export async function startServer(options: StartServerOptions = {}): Promise<{
  server: http.Server;
  url: string;
  lanUrls: string[];
  usbMessage: string | null;
}> {
  const port = options.port ?? Number(process.env.API_PORT || 3848);
  const defaultDemo = Boolean(options.demo);

  const app = express();
  app.disable('x-powered-by');
  app.use('/api', requireOwnPage, express.json({ limit: '512kb' }), (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const phoneBridge = new PhoneBridgeManager(app, port);

  const sseClients = new Set<express.Response>();
  setDashboardChangeListener(() => {
    for (const client of sseClients) client.write('event: update\ndata: {}\n\n');
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, localOnly: true, version: APP_VERSION, defaultDemo });
  });

  app.get('/api/check-update', requireHostOnly, async (_req, res) => {
    res.json(await checkForUpdates());
  });

  app.post('/api/update', requireHostOnly, (_req, res, next) => {
    installLatest().then(() => {
      res.on('finish', () => options.onUpdated?.());
      res.json({ ok: true });
    }, next);
  });

  app.get('/api/events', (_req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write(': connected\n\n');
    sseClients.add(res);
    res.on('close', () => sseClients.delete(res));
  });

  app.get('/api/dashboard', (req, res) => {
    const demo = req.query.demo === undefined ? defaultDemo : req.query.demo === 'true';
    sendDashboard(req, res, getDashboard({ demo, forceScan: req.query.refresh === 'true' }));
  });

  app.post('/api/rescan', (req, res) => {
    sendDashboard(req, res, req.body?.demo === true ? getDashboard({ demo: true }) : rescan());
  });

  app.get('/api/phone/status', requireHostOnly, (_req, res, next) => {
    phoneBridge.getStatus().then((status) => res.json(status), next);
  });

  app.post('/api/phone/lan', requireHostOnly, (req, res, next) => {
    phoneBridge.setLan(Boolean(req.body?.enabled)).then((status) => res.json(status), next);
  });

  app.post('/api/phone/usb-connect', requireHostOnly, (req, res, next) => {
    const serial = typeof req.body?.serial === 'string' ? req.body.serial : undefined;
    phoneBridge.connectUsb(serial).then((result) => res.json(result), next);
  });

  app.get('/api/claude/hook-status', (_req, res) => {
    res.json(getClaudeHookStatus());
  });

  app.post('/api/claude/install-hook', requireHostOnly, (_req, res) => {
    const { message } = installClaudeHook();
    res.json({ message, dashboard: getDashboard({ forceScan: true }) });
  });

  app.put('/api/providers/:id/manual', requireHostOnly, (req, res) => {
    const providerId = req.params.id as ProviderId;
    if (!VALID_PROVIDERS.has(providerId)) {
      res.status(400).json({ error: 'Unknown provider id' });
      return;
    }
    updateProviderManual(providerId, (req.body ?? {}) as ProviderManualState);
    res.json({ dashboard: getDashboard() });
  });

  app.put('/api/settings', requireHostOnly, (req, res) => {
    const patch = (req.body?.patch ?? req.body ?? {}) as Partial<AppSettings>;
    updateSettings(patch);
    res.json(getDashboard({ demo: req.body?.demo === true, forceScan: Boolean(patch.customPaths) }));
  });

  app.get('/api/paths', requireHostOnly, (_req, res) => {
    res.json({ paths: getLocalPathsInfo() });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.use('/api', handleApiError);

  const clientDir = fileURLToPath(new URL('../client', import.meta.url));
  if (options.serveClient && fs.existsSync(clientDir)) {
    app.use(
      express.static(clientDir, {
        setHeaders: (res, filePath) => {
          const isHashed = filePath.includes(`${path.sep}assets${path.sep}`);
          res.setHeader('Cache-Control', isHashed ? 'public, max-age=31536000, immutable' : 'no-cache');
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  const server = await new Promise<http.Server>((resolve, reject) => {
    const s = app.listen(port, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  server.on('close', () => void phoneBridge.setLan(false));

  refreshInstalledHook();
  setImmediate(() => {
    try {
      rescan();
    } catch {
      // Only a pre-warm: the first dashboard request reports the error
    }
  });

  // The port is already open at this point, so failures here only cost the phone link
  const lan = options.lan ? await phoneBridge.setLan(true).catch(() => null) : null;
  const usb = options.usb ? await phoneBridge.connectUsb().catch(() => null) : null;
  return { server, url: `http://localhost:${port}`, lanUrls: lan?.lanUrls ?? [], usbMessage: usb?.message ?? null };
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  startServer()
    .then(({ url }) => {
      console.log(`tokendeck API listening at ${url} (bound to 127.0.0.1)`);
    })
    .catch((err) => {
      console.error('Failed to start tokendeck API:', err);
      process.exit(1);
    });
}
