import type {
  AttachmentMeta,
  AuditRow,
  ConfirmMode,
  FileTreeNode,
  GitStatusPayload,
  McpPayload,
  PlatformPayload,
  SnippetItem,
  StatoPayload,
  TelemetryPayload,
  TracePayload,
  UsageSummary,
} from '../types';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export async function pickNativeFolder(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const selected = await invoke<string | null>('pick_directory');
    return selected || null;
  } catch {
    return null;
  }
}

export async function sendNativeNotification(title: string, body: string): Promise<void> {
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('show_native_notification', { title, body });
      return;
    } catch {
      // fallback to web Notification API
    }
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    new Notification(title, { body });
  }
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.errore || data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  // Platform & Setup Wizard
  platform: () => reqJson<PlatformPayload>('/api/v2/platform'),
  validateWorkspace: (path: string) =>
    reqJson<{
      ok: boolean;
      resolved?: string;
      exists?: boolean;
      writable?: boolean;
      free_gb?: number | null;
      warnings?: string[];
      error?: string | null;
    }>('/api/v2/setup/validate-workspace', { method: 'POST', body: JSON.stringify({ path }) }),
  probeOllama: (url = 'http://127.0.0.1:11434') =>
    reqJson<{ reachable: boolean; url: string; models: { name: string; size_gb: number; family: string; params: string }[]; error?: string }>(
      `/api/v2/setup/probe-ollama?url=${encodeURIComponent(url)}`
    ),
  testProvider: (payload: { kind: string; api_key?: string; base_url?: string; model?: string; use_stored?: boolean; secret_name?: string }) =>
    reqJson<{ ok: boolean; message: string; models?: unknown[] }>('/api/v2/setup/test-provider', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  saveSetup: (payload: Record<string, unknown>) =>
    reqJson<{
      ok: boolean;
      secrets: Record<string, { ok: boolean; message: string }>;
      autostart?: { ok: boolean; message: string } | null;
      onboarding_completed: boolean;
    }>('/api/v2/setup/save', { method: 'POST', body: JSON.stringify(payload) }),
  verifyEnv: () =>
    reqJson<{ ok: boolean; steps: { id: string; label: string; status: 'ok' | 'warn' | 'error'; detail: string }[]; logs: string[] }>(
      '/api/v2/setup/verify-env',
      { method: 'POST', body: JSON.stringify({}) }
    ),

  // Core v1 Harness Endpoints
  stato: (runId?: string) => reqJson<StatoPayload>(`/api/stato${runId ? `?run=${encodeURIComponent(runId)}` : ''}`),
  consumi: () => reqJson<UsageSummary>('/api/consumi'),
  registro: (n = 200) => reqJson<{ righe: AuditRow[]; bloccato: boolean }>(`/api/registro?n=${n}`),
  setBlocco: (attivo: boolean) => reqJson<{ bloccato: boolean }>('/api/blocco', { method: 'POST', body: JSON.stringify({ attivo }) }),
  nuovoRun: (payload: { obiettivo: string; ruolo: string; modo: ConfirmMode; cartella: string; allegati?: string[]; sid?: string }) =>
    reqJson<{ id: string }>('/api/nuovo', { method: 'POST', body: JSON.stringify(payload) }),
  continuaRun: (payload: { id: string; obiettivo: string; modo: ConfirmMode; allegati?: string[] }) =>
    reqJson<{ ok: boolean }>('/api/continua', { method: 'POST', body: JSON.stringify(payload) }),
  conferma: (run: string, id: string, ok: boolean) =>
    reqJson<{ ok: boolean }>('/api/conferma', { method: 'POST', body: JSON.stringify({ run, id, ok }) }),
  stopRun: (run: string) => reqJson<{ ok: boolean }>('/api/stop', { method: 'POST', body: JSON.stringify({ run }) }),
  sessioni: () => reqJson<{ sessioni: { sid: string; titolo: string; quando: number }[] }>('/api/sessioni'),
  eliminaSessione: (sid: string) => reqJson<{ eliminati: number }>('/api/elimina', { method: 'POST', body: JSON.stringify({ sid }) }),
  uploadAllegato: async (file: File): Promise<AttachmentMeta> => {
    const res = await fetch('/api/allegato', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'gemini-agent',
        'X-Nome': encodeURIComponent(file.name),
      },
      body: await file.arrayBuffer(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.errore || `Upload failed (${res.status})`);
    return data as AttachmentMeta;
  },
  transcribeVoice: async (blob: Blob): Promise<string> => {
    const res = await fetch('/api/voce', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'gemini-agent' },
      body: await blob.arrayBuffer(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.errore || `Transcription failed (${res.status})`);
    return data.testo || '';
  },

  // Coding Dashboard v2 Endpoints
  tree: (cartella = '') =>
    reqJson<{ root: string; name: string; tree: FileTreeNode[] }>(`/api/v2/tree?cartella=${encodeURIComponent(cartella)}`),
  readFile: (path: string, cartella = '') =>
    reqJson<{ path: string; content: string; original: string; readonly: boolean; size: number }>(
      `/api/v2/file?path=${encodeURIComponent(path)}&cartella=${encodeURIComponent(cartella)}`
    ),
  saveFile: (path: string, content: string, cartella = '') =>
    reqJson<{ ok: boolean; path: string; size: number }>('/api/v2/file', {
      method: 'POST',
      body: JSON.stringify({ path, content, cartella }),
    }),
  gitStatus: (cartella = '') => reqJson<GitStatusPayload>(`/api/v2/git/status?cartella=${encodeURIComponent(cartella)}`),
  gitStage: (path: string, unstage = false, cartella = '') =>
    reqJson<{ ok: boolean; output: string }>('/api/v2/git/stage', {
      method: 'POST',
      body: JSON.stringify({ path, unstage, cartella }),
    }),
  gitCommit: (message: string, cartella = '') =>
    reqJson<{ ok: boolean; output: string }>('/api/v2/git/commit', {
      method: 'POST',
      body: JSON.stringify({ message, cartella }),
    }),
  snippets: () => reqJson<{ snippets: SnippetItem[] }>('/api/v2/snippets'),
  createSnippet: (payload: { title: string; content: string; language: string; source?: string }) =>
    reqJson<{ snippet: SnippetItem }>('/api/v2/snippets', { method: 'POST', body: JSON.stringify(payload) }),
  deleteSnippet: (id: string) => reqJson<{ ok: boolean }>(`/api/v2/snippets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  mcp: () => reqJson<McpPayload>('/api/v2/mcp'),
  updateMcp: (active: boolean, servers: Record<string, { comando: string[]; strumenti: string[] }>) =>
    reqJson<McpPayload & { ok: boolean }>('/api/v2/mcp', { method: 'POST', body: JSON.stringify({ active, servers }) }),
  trace: (runId: string) => reqJson<TracePayload>(`/api/v2/runs/${encodeURIComponent(runId)}/trace`),
  telemetry: () => reqJson<TelemetryPayload>('/api/v2/telemetry'),
};

export function wsUrl(path: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}
