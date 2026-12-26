import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AppSettings,
  PersistedState,
  ProviderId,
  ProviderManualState,
} from '../shared/types.js';
import { nextWeeklyReset } from '../shared/pacing.js';

export const DATA_DIR = path.join(os.homedir(), '.tokendeck');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

export async function writeFileAtomic(filePath: string, data: string): Promise<void> {
  const tmpFile = `${filePath}.${process.pid}.tmp`;
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  await fs.promises.writeFile(tmpFile, data);
  try {
    await fs.promises.rename(tmpFile, filePath);
  } catch {
    // Windows refuses the rename while another process holds the file open
    await fs.promises.writeFile(filePath, data);
    await fs.promises.rm(tmpFile, { force: true });
  }
}

function createDefaultSettings(): AppSettings {
  return {
    privacyShield: false,
    alertsEnabled: false,
    soundEnabled: false,
    warningThresholdPercent: 85,
    customPaths: {},
  };
}

function createDefaultState(): PersistedState {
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

function saveState(state: PersistedState): void {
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

export function updateSettings(patch: Partial<AppSettings>): void {
  const state = loadState();
  state.settings = mergeSettings({
    ...state.settings,
    ...patch,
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
}

export function updateProviderManual(providerId: ProviderId, patch: ProviderManualState): void {
  const state = loadState();
  const prev = state.manual[providerId] ?? {};
  const subQuotas = { ...prev.subQuotas };
  // A new percentage must not inherit the previous reset time, which may already have passed
  for (const [id, sub] of Object.entries(patch.subQuotas ?? {})) {
    subQuotas[id] = {
      ...subQuotas[id],
      ...(sub.usedPercent != null && { resetsAt: null }),
      ...(sub.weeklyUsedPercent != null && { weeklyResetsAt: null }),
      ...sub,
    };
  }
  // Only quota readings compete with live data by age; editing the plan or credits must not revive old ones
  const hasQuotaReading =
    patch.fiveHourUsedPercent != null ||
    patch.weeklyUsedPercent != null ||
    patch.subQuotas != null ||
    patch.usingCreditsOverride != null;

  state.manual[providerId] = {
    ...prev,
    ...(patch.fiveHourUsedPercent != null && { fiveHourResetsAt: null }),
    ...(patch.weeklyUsedPercent != null && {
      weeklyResetsAt: providerId === 'anthropic' ? nextWeeklyReset(prev.weeklyResetsAt) : null,
    }),
    ...patch,
    subQuotas,
    updatedAt: hasQuotaReading ? new Date().toISOString() : prev.updatedAt,
  };
  saveState(state);
}
