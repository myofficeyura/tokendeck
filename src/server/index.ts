import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppSettings, ProviderId, ProviderManualState } from '../shared/types.js';
import { getClaudeHookStatus, installClaudeHook } from './claudeHook.js';
import { PhoneBridgeManager } from './phoneBridge.js';
import {
  getDashboard,
  getLocalPathsInfo,
  invalidateScanCache,
  setDashboardChangeListener,
  triggerFastRescan,
  warmDashboardCache,
} from './services/dashboard.js';
import { updateProviderManual, updateSettings } from './store.js';

const VALID_PROVIDERS = new Set<ProviderId>(['anthropic', 'openai', 'antigravity']);

function isLoopbackRequest(req: express.Request): boolean {
  const addr = req.socket.remoteAddress ?? '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export interface StartServerOptions {
  port?: number;
  demo?: boolean;
  serveClient?: boolean;
  lan?: boolean;
  usb?: boolean;
}

export async function startServer(options: StartServerOptions = {}): Promise<{
  server: http.Server;
  port: number;
  url: string;
  lanUrls: string[];
  usbMessage: string | null;
}> {
  const port = options.port ?? Number(process.env.API_PORT || 3848);
  const defaultDemo = Boolean(options.demo);
  const serveClient = Boolean(options.serveClient);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  const phoneBridge = new PhoneBridgeManager(app, port);

  const sseClients = new Set<express.Response>();
  setDashboardChangeListener(() => {
    for (const client of sseClients) {
      try {
        client.write('event: update\ndata: {}\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const requireHostOnly: express.RequestHandler = (req, res, next) => {
    if (!isLoopbackRequest(req)) {
      res.status(403).json({ error: 'Available from host machine only.' });
      return;
    }
    next();
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, localOnly: true, version: '2.6.0', defaultDemo });
  });

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }
    res.write(': connected\n\n');
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  app.get('/api/dashboard', async (req, res) => {
    try {
      const demoParam = req.query.demo;
      const demo = demoParam === 'true' ? true : demoParam === 'false' ? false : defaultDemo;
      const forceScan = req.query.refresh === 'true';
      const data = await getDashboard({ demo, forceScan });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build dashboard' });
    }
  });

  app.post('/api/rescan', async (req, res) => {
    try {
      const demo = req.body?.demo === true;
      if (demo) {
        invalidateScanCache();
      } else {
        triggerFastRescan();
      }
      const data = await getDashboard({ demo, forceScan: true });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Rescan failed' });
    }
  });

  // Companion Phone Bridge routes (host-only control; companion phones stay read-only)
  app.get('/api/phone/status', requireHostOnly, async (_req, res) => {
    try {
      const status = await phoneBridge.getStatus();
      res.json(status);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect phone bridge' });
    }
  });

  app.post('/api/phone/lan', requireHostOnly, async (req, res) => {
    try {
      const enabled = Boolean(req.body?.enabled);
      const status = enabled ? await phoneBridge.enableLan() : await phoneBridge.disableLan();
      res.json(status);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to toggle Wi-Fi companion' });
    }
  });

  app.post('/api/phone/usb-connect', requireHostOnly, async (req, res) => {
    try {
      const serial = typeof req.body?.serial === 'string' ? req.body.serial : undefined;
      const openOnPhone = req.body?.openOnPhone !== false;
      const result = await phoneBridge.connectUsb({ serial, openOnPhone });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to connect USB phone' });
    }
  });

  app.get('/api/claude/hook-status', (_req, res) => {
    res.json(getClaudeHookStatus());
  });

  app.post('/api/claude/install-hook', requireHostOnly, async (_req, res) => {
    try {
      const result = installClaudeHook();
      invalidateScanCache();
      const dashboard = await getDashboard({ demo: false, forceScan: true });
      res.json({ ...result, dashboard });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to install Claude Code hook',
      });
    }
  });

  app.put('/api/providers/:id/manual', requireHostOnly, async (req, res) => {
    try {
      const providerId = req.params.id as ProviderId;
      if (!VALID_PROVIDERS.has(providerId)) {
        res.status(400).json({ error: 'Unknown provider id' });
        return;
      }
      const patch = (req.body ?? {}) as ProviderManualState;
      const saved = updateProviderManual(providerId, patch);
      const data = await getDashboard({ demo: false, forceScan: false });
      res.json({ saved, dashboard: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save manual sync' });
    }
  });

  app.put('/api/settings', requireHostOnly, async (req, res) => {
    try {
      const patch = (req.body?.patch ?? req.body ?? {}) as Partial<AppSettings>;
      const demo = req.body?.demo === true;
      updateSettings(patch);
      if (patch.customPaths || patch.pricing) {
        invalidateScanCache();
      }
      const data = await getDashboard({ demo, forceScan: Boolean(patch.customPaths || patch.pricing) });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save settings' });
    }
  });

  app.get('/api/paths', requireHostOnly, async (_req, res) => {
    try {
      const paths = await getLocalPathsInfo();
      res.json({ paths });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect local paths' });
    }
  });

  if (serveClient) {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const clientDir = path.resolve(__dirname, '..', 'client');
    if (fs.existsSync(clientDir)) {
      app.use(
        express.static(clientDir, {
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (filePath.endsWith('.html') || filePath.endsWith('manifest.json')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'Not found' });
          return;
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(clientDir, 'index.html'));
      });
    }
  }

  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', async () => {
      const url = `http://localhost:${port}`;
      server.on('close', () => {
        void phoneBridge.closeAll();
      });
      void warmDashboardCache();

      let lanUrls: string[] = [];
      let usbMessage: string | null = null;

      if (options.lan) {
        try {
          const st = await phoneBridge.enableLan();
          lanUrls = st.lanUrls;
        } catch {
          // Non-fatal
        }
      }

      if (options.usb) {
        try {
          const res = await phoneBridge.connectUsb({ openOnPhone: true });
          usbMessage = res.message;
        } catch {
          // Non-fatal
        }
      }

      resolve({ server, port, url, lanUrls, usbMessage });
    });
    server.on('error', reject);
  });
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  startServer({ port: Number(process.env.API_PORT || 3848), serveClient: false })
    .then(({ url }) => {
      console.log(`tokendeck API listening at ${url} (bound to 127.0.0.1)`);
    })
    .catch((err) => {
      console.error('Failed to start tokendeck API:', err);
      process.exit(1);
    });
}
