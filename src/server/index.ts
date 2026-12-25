import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppSettings, ProviderId, ProviderManualState } from '../shared/types.js';
import { getClaudeHookStatus, installClaudeHook } from './claudeHook.js';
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

export interface StartServerOptions {
  port?: number;
  demo?: boolean;
  serveClient?: boolean;
}

export async function startServer(options: StartServerOptions = {}): Promise<{
  server: http.Server;
  port: number;
  url: string;
}> {
  const port = options.port ?? Number(process.env.API_PORT || 3848);
  const defaultDemo = Boolean(options.demo);
  const serveClient = Boolean(options.serveClient);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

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

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, localOnly: true, version: '2.4.0', defaultDemo });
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

  app.get('/api/claude/hook-status', (_req, res) => {
    res.json(getClaudeHookStatus());
  });

  app.post('/api/claude/install-hook', async (_req, res) => {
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

  app.put('/api/providers/:id/manual', async (req, res) => {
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

  app.put('/api/settings', async (req, res) => {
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

  app.get('/api/paths', async (_req, res) => {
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
            } else if (filePath.endsWith('.html')) {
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
    const server = app.listen(port, '127.0.0.1', () => {
      const url = `http://localhost:${port}`;
      void warmDashboardCache();
      resolve({ server, port, url });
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
