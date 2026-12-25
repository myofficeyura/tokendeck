import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AppSettings,
  PersistedState,
  ProviderId,
  ProviderManualState,
} from '../shared/types.js';
import { DEFAULT_PROMOS } from '../shared/promos.js';

export const DATA_DIR = path.join(os.homedir(), '.tokendeck');
export const STATE_FILE = path.join(DATA_DIR, 'state.json');

export function createDefaultSettings(): AppSettings {
  return {
    privacyShield: false,
    alertsEnabled: false,
    soundEnabled: false,
    warningThresholdPercent: 85,
    customPaths: {},
    promos: structuredClone(DEFAULT_PROMOS),
  };
}

export function createDefaultState(): PersistedState {
  return {
    version: 2,
    settings: createDefaultSettings(),
    manual: {},
  };
}

function mergeSettings(raw: Partial<AppSettings> | undefined): AppSettings {
  const defaults = createDefaultSettings();
  if (!raw || typeof raw !== 'object') return defaults;

  return {
    privacyShield: typeof raw.privacyShield === 'boolean' ? raw.privacyShield : defaults.privacyShield,
    alertsEnabled: typeof raw.alertsEnabled === 'boolean' ? raw.alertsEnabled : defaults.alertsEnabled,
    soundEnabled: typeof raw.soundEnabled === 'boolean' ? raw.soundEnabled : defaults.soundEnabled,
    warningThresholdPercent:
      typeof raw.warningThresholdPercent === 'number' &&
      raw.warningThresholdPercent >= 50 &&
      raw.warningThresholdPercent <= 99
        ? Math.round(raw.warningThresholdPercent)
        : defaults.warningThresholdPercent,
    customPaths: raw.customPaths && typeof raw.customPaths === 'object' ? { ...raw.customPaths } : {},
    // Promos are locked to built-in verified rules
    promos: structuredClone(DEFAULT_PROMOS),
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
      version: 2,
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
    promos: structuredClone(DEFAULT_PROMOS),
    customPaths: patch.customPaths
      ? { ...state.settings.customPaths, ...patch.customPaths }
      : state.settings.customPaths,
  });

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
