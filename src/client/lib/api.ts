import type {
  AppSettings,
  DashboardResponse,
  LocalPathInfo,
  PhoneBridgeStatus,
  ProviderId,
  ProviderManualState,
  UpdateCheckResult,
} from '../../shared/types.js';

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // Keep default message
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function fetchDashboard(options?: {
  demo?: boolean;
  refresh?: boolean;
}): Promise<DashboardResponse> {
  const params = new URLSearchParams();
  if (options?.demo !== undefined) params.set('demo', String(options.demo));
  if (options?.refresh) params.set('refresh', 'true');
  const query = params.toString();
  const res = await fetch(`/api/dashboard${query ? `?${query}` : ''}`);
  return parseJson<DashboardResponse>(res);
}

export async function rescanProviders(demo: boolean): Promise<DashboardResponse> {
  const res = await fetch('/api/rescan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ demo }),
  });
  return parseJson<DashboardResponse>(res);
}

export async function saveManualSync(
  providerId: ProviderId,
  patch: ProviderManualState,
): Promise<{ saved: ProviderManualState; dashboard: DashboardResponse }> {
  const res = await fetch(`/api/providers/${providerId}/manual`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJson<{ saved: ProviderManualState; dashboard: DashboardResponse }>(res);
}

export async function saveSettings(
  patch: Partial<AppSettings>,
  demo: boolean,
): Promise<DashboardResponse> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ patch, demo }),
  });
  return parseJson<DashboardResponse>(res);
}

export async function fetchLocalPaths(): Promise<LocalPathInfo[]> {
  const res = await fetch('/api/paths');
  const body = await parseJson<{ paths: LocalPathInfo[] }>(res);
  return body.paths;
}

export async function installClaudeHookApi(): Promise<{
  ok: boolean;
  message: string;
  dashboard: DashboardResponse;
}> {
  const res = await fetch('/api/claude/install-hook', {
    method: 'POST',
  });
  return parseJson<{ ok: boolean; message: string; dashboard: DashboardResponse }>(res);
}

export async function fetchPhoneStatus(): Promise<{ status: PhoneBridgeStatus | null; forbidden: boolean }> {
  const res = await fetch('/api/phone/status');
  if (res.status === 403) {
    return { status: null, forbidden: true };
  }
  const status = await parseJson<PhoneBridgeStatus>(res);
  return { status, forbidden: false };
}

export async function setLanEnabled(enabled: boolean): Promise<PhoneBridgeStatus> {
  const res = await fetch('/api/phone/lan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  return parseJson<PhoneBridgeStatus>(res);
}

export async function connectUsbPhone(opts?: {
  serial?: string;
  openOnPhone?: boolean;
}): Promise<{ ok: boolean; message: string; status: PhoneBridgeStatus }> {
  const res = await fetch('/api/phone/usb-connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      serial: opts?.serial,
      openOnPhone: opts?.openOnPhone ?? true,
    }),
  });
  return parseJson<{ ok: boolean; message: string; status: PhoneBridgeStatus }>(res);
}

export async function checkUpdateApi(): Promise<UpdateCheckResult> {
  const res = await fetch('/api/check-update');
  return parseJson<UpdateCheckResult>(res);
}
