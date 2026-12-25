import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AppSettings,
  PersistedState,
  ProviderId,
  ProviderManualState,
} from '../shared/types.js';
import { DEFAULT_MODEL_PRICING, DEFAULT_MONTHLY_SUB_USD } from '../shared/pricing.js';
import { DEFAULT_ROUTING_RULES } from '../shared/routing.js';
import { DEFAULT_PROMOS } from '../shared/promos.js';

export const DATA_DIR = path.join(os.homedir(), '.tokendeck');
export const STATE_FILE = path.join(DATA_DIR, 'state.json');

export function createDefaultSettings(): AppSettings {
  return {
    detailedMode: true,
    displayMode: 'both',
    privacyShield: false,
    alertsEnabled: false,
    warningThresholdPercent: 85,
    githubHandle: 'myofficeyura',
    customPaths: {},
    monthlySubUsd: { ...DEFAULT_MONTHLY_SUB_USD },
    pricing: structuredClone(DEFAULT_MODEL_PRICING),
    routingRules: structuredClone(DEFAULT_ROUTING_RULES),
    promos: structuredClone(DEFAULT_PROMOS),
  };
}

export function createDefaultState(): PersistedState {
  return {
    version: 1,
    settings: createDefaultSettings(),
    manual: {},
  };
}

function mergeSettings(raw: Partial<AppSettings> | undefined): AppSettings {
  const defaults = createDefaultSettings();
  if (!raw || typeof raw !== 'object') return defaults;

  return {
    detailedMode:
      typeof raw.detailedMode === 'boolean' ? raw.detailedMode : defaults.detailedMode,
    displayMode:
      raw.displayMode === 'both' ||
      raw.displayMode === 'percent' ||
      raw.displayMode === 'dollars' ||
      raw.displayMode === 'compact'
        ? raw.displayMode
        : defaults.displayMode,
    privacyShield: typeof raw.privacyShield === 'boolean' ? raw.privacyShield : defaults.privacyShield,
    alertsEnabled: typeof raw.alertsEnabled === 'boolean' ? raw.alertsEnabled : defaults.alertsEnabled,
    warningThresholdPercent:
      typeof raw.warningThresholdPercent === 'number' &&
      raw.warningThresholdPercent >= 50 &&
      raw.warningThresholdPercent <= 99
        ? Math.round(raw.warningThresholdPercent)
        : defaults.warningThresholdPercent,
    githubHandle:
      typeof raw.githubHandle === 'string' && raw.githubHandle.trim().length > 0
        ? raw.githubHandle.trim().replace(/^@/, '').slice(0, 60)
        : defaults.githubHandle,
    customPaths: raw.customPaths && typeof raw.customPaths === 'object' ? { ...raw.customPaths } : {},
    monthlySubUsd: {
      ...defaults.monthlySubUsd,
      ...(raw.monthlySubUsd && typeof raw.monthlySubUsd === 'object' ? raw.monthlySubUsd : {}),
    },
    pricing: {
      ...defaults.pricing,
      ...(raw.pricing && typeof raw.pricing === 'object' ? raw.pricing : {}),
    },
    routingRules:
      Array.isArray(raw.routingRules) &&
      raw.routingRules.length > 0 &&
      raw.routingRules.every(
        (r) =>
          (r.primaryProvider === 'anthropic' ||
            r.primaryProvider === 'openai' ||
            r.primaryProvider === 'antigravity') &&
          r.primaryTool !== 'ChatGPT' &&
          r.primaryTool !== 'Gemini',
      )
        ? raw.routingRules.map((r) => ({
            ...r,
            fallbacks: Array.isArray(r.fallbacks)
              ? r.fallbacks.filter(
                  (f) =>
                    f.provider === 'anthropic' ||
                    f.provider === 'openai' ||
                    f.provider === 'antigravity',
                )
              : [],
          }))
        : defaults.routingRules,
    promos: Array.isArray(raw.promos) ? raw.promos : defaults.promos,
  };
}

export function loadState(): PersistedState {
  try {
    if (!fs.existsSync(STATE_FILE)) {
      return createDefaultState();
    }
    const content = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(content) as Partial<PersistedState>;
    return {
      version: 1,
      settings: mergeSettings(parsed.settings),
      manual: parsed.manual && typeof parsed.manual === 'object' ? { ...parsed.manual } : {},
    };
  } catch {
    return createDefaultState();
  }
}

export function saveState(state: PersistedState): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, STATE_FILE);
  } catch {
    // Fallback direct write if rename fails across filesystems/antivirus locks on Windows
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
    } catch {
      // Ignore write failures in read-only environments
    }
  }
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const state = loadState();
  state.settings = mergeSettings({
    ...state.settings,
    ...patch,
    customPaths: patch.customPaths
      ? { ...state.settings.customPaths, ...patch.customPaths }
      : state.settings.customPaths,
    monthlySubUsd: patch.monthlySubUsd
      ? { ...state.settings.monthlySubUsd, ...patch.monthlySubUsd }
      : state.settings.monthlySubUsd,
    pricing: patch.pricing
      ? { ...state.settings.pricing, ...patch.pricing }
      : state.settings.pricing,
  });

  // Remove empty custom path entries cleanly
  for (const key of Object.keys(state.settings.customPaths) as ProviderId[]) {
    if (!state.settings.customPaths[key]?.trim()) {
      delete state.settings.customPaths[key];
    }
  }

  saveState(state);
  return state.settings;
}

export function updateProviderManual(
  providerId: ProviderId,
  patch: ProviderManualState,
): ProviderManualState {
  const state = loadState();
  const prev = state.manual[providerId] ?? {};
  const next: ProviderManualState = {
    ...prev,
    ...patch,
    subQuotas: patch.subQuotas
      ? {
          ...(prev.subQuotas ?? {}),
          ...Object.fromEntries(
            Object.entries(patch.subQuotas).map(([k, v]) => [k, { ...(prev.subQuotas?.[k] ?? {}), ...v }]),
          ),
        }
      : prev.subQuotas,
    updatedAt: new Date().toISOString(),
  };
  state.manual[providerId] = next;
  saveState(state);
  return next;
}
