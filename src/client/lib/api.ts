import type {
  AppSettings,
  DashboardResponse,
  LocalPathInfo,
  PhoneBridgeStatus,
  ProviderId,
  ProviderManualState,
  UpdateCheckResult,
} from '../../shared/types.js';

async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('tokendeck is not responding. Is it still running?');
  }
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export function fetchDashboard(demo: boolean): Promise<DashboardResponse> {
  return request(`/api/dashboard?demo=${demo}`);
}

export function rescanProviders(demo: boolean): Promise<DashboardResponse> {
  return request('/api/rescan', 'POST', { demo });
}

export async function saveManualSync(
  providerId: ProviderId,
  patch: ProviderManualState,
): Promise<DashboardResponse> {
  const { dashboard } = await request<{ dashboard: DashboardResponse }>(
    `/api/providers/${providerId}/manual`,
    'PUT',
    patch,
  );
  return dashboard;
}

export function saveSettings(patch: Partial<AppSettings>, demo: boolean): Promise<DashboardResponse> {
  return request('/api/settings', 'PUT', { patch, demo });
}

export async function installClaudeHook(): Promise<DashboardResponse> {
  const { dashboard } = await request<{ dashboard: DashboardResponse }>('/api/claude/install-hook', 'POST');
  return dashboard;
}

export async function fetchLocalPaths(): Promise<LocalPathInfo[]> {
  const { paths } = await request<{ paths: LocalPathInfo[] }>('/api/paths');
  return paths;
}

export function fetchPhoneStatus(): Promise<PhoneBridgeStatus> {
  return request('/api/phone/status');
}

export function setLanEnabled(enabled: boolean): Promise<PhoneBridgeStatus> {
  return request('/api/phone/lan', 'POST', { enabled });
}

export function connectUsbPhone(
  serial?: string,
): Promise<{ ok: boolean; message: string; status: PhoneBridgeStatus }> {
  return request('/api/phone/usb-connect', 'POST', { serial });
}

export function checkForUpdate(): Promise<UpdateCheckResult> {
  return request('/api/check-update');
}

/** Downloads the newest version and resolves once tokendeck has restarted as it. */
export async function installUpdate(currentVersion: string): Promise<void> {
  await request('/api/update', 'POST');
  for (let second = 0; second < 60; second++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const running = await request<{ version: string }>('/api/health').catch(() => null);
    if (running && running.version !== currentVersion) return;
  }
  throw new Error('The new version is downloaded but did not start. Close tokendeck and open it again.');
}
