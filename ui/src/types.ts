export type OsFamily = 'macos' | 'windows' | 'linux';
export type ThemeChoice = 'system' | 'dark' | 'light' | 'high-contrast';
export type OsOverride = 'auto' | OsFamily;
export type ConfirmMode = 'chiedi' | 'comodo' | 'tutto';
export type VerifyLevel = 'rigida' | 'base' | 'nessuna';

export interface PlatformInfo {
  os_family: OsFamily;
  os_name: string;
  arch: string;
  theme_pack: 'aqua' | 'fluent' | 'gtk';
  button_order: 'primary-right' | 'primary-left';
  modifier_key: 'Cmd' | 'Ctrl';
  window_controls: 'left' | 'right';
  desktop_env: string;
  data_dir: string;
  config_dir: string;
  default_workspace: string;
  home_dir: string;
  system_color_scheme: 'dark' | 'light' | 'unknown';
}

export interface ProviderConfig {
  nome: string;
  base_url: string;
  modello: string;
  locale: boolean;
  visione: boolean;
  segreto?: string;
  attivo: boolean;
}

export interface PlatformPayload {
  platform: PlatformInfo;
  authenticated: boolean;
  onboarding_completed: boolean;
  can_setup: boolean;
  ui: {
    theme: ThemeChoice;
    os_override: OsOverride;
    language: 'en' | 'it';
    reduced_motion: boolean;
  };
  vault?: {
    preferred: string;
    keyring_available: boolean;
    keyring_label: string;
    infisical_available: boolean;
  };
  secrets_configured?: {
    gemini: boolean;
    brave: boolean;
    groq: boolean;
    openrouter: boolean;
  };
  config?: {
    model: string;
    fallback_model: string;
    workspace: string;
    cartelle: Record<string, string>;
    modo_conferme: ConfirmMode;
    verifica: { predefinito: VerifyLevel; modelli: Record<string, VerifyLevel> };
    ruoli: string[];
    mcp: { attivo: boolean; server: Record<string, { comando: string[]; strumenti: string[] }> };
    provider: ProviderConfig[];
    capabilities: { voice: boolean; desktop: boolean };
  };
}

export interface VerifyResult {
  ok: boolean;
  errori: string[];
  avvisi: string[];
}

export interface RunTurn {
  q: string;
  a: string;
  allegati?: { id: string; nome: string; tipo: string }[];
  verifica?: VerifyResult | null;
}

export interface PendingApproval {
  id: string;
  testo: string;
}

export interface RunItem {
  id: string;
  nome: string;
  stato: string;
  obiettivo: string;
  ruolo: string;
  attivo: boolean;
  risultato: string;
  inizio: number;
  cartella: string;
  modo: ConfirmMode | null;
  sid: string | null;
  turni: RunTurn[];
  conferme: PendingApproval[];
  log: string[];
}

export interface StatoPayload {
  bloccato: boolean;
  oggi: number;
  richieste: number;
  rpm: number;
  modello: string;
  ruoli: string[];
  cartelle: string[];
  modo: ConfirmMode;
  runs: RunItem[];
}

export interface UsageModel {
  nome: string;
  richieste: number;
  tok_in: number;
  tok_out: number;
  limite: number | null;
  rpm: number | null;
  tpm: number | null;
  esaurito: boolean;
}

export interface UsageSummary {
  giorno: string;
  reset: number;
  rpm: number;
  richieste_sessione?: number;
  modelli: UsageModel[];
  storia: { giorno: string; richieste: number; token: number }[];
  provider?: { nome: string; modello: string; locale: boolean; attivo: boolean }[];
}

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  size?: number;
  protected: boolean;
  readonly: boolean;
  git?: string;
  children?: FileTreeNode[];
}

export interface OpenEditorTab {
  path: string;
  content: string;
  original: string;
  savedContent: string;
  readonly: boolean;
  diffMode: boolean;
  previewMode: boolean;
}

export interface GitStatusPayload {
  is_repo: boolean;
  branch: string;
  files: { path: string; index: string; worktree: string; staged: boolean; untracked: boolean }[];
  commits: { hash: string; subject: string; author: string; when: string }[];
}

export interface SnippetItem {
  id: string;
  title: string;
  content: string;
  language: string;
  source: string;
  created_at: number;
}

export interface McpPayload {
  active: boolean;
  servers: Record<string, { comando: string[]; strumenti: string[] }>;
  connected: string[];
  tools: { name: string; description: string }[];
  errors: string[];
}

export interface TraceStep {
  index: number;
  turn: number;
  tool: string;
  args: Record<string, unknown>;
  result: string;
  ok: boolean;
}

export interface TracePayload {
  run_id: string;
  sid: string;
  stato: string;
  verifica: VerifyResult | null;
  steps: TraceStep[];
}

export interface AuditRow {
  t: number;
  chi: string;
  strumento: string;
  args: string;
  esito: string;
}

export interface TelemetryPayload {
  os: string;
  arch: string;
  uptime_s: number | null;
  cpu_percent: number | null;
  cpu_count: number;
  load_avg: number[] | null;
  memory: { total_gb: number; used_gb: number; available_gb: number; percent: number } | null;
  disks: { mount: string; total_gb: number; used_gb: number; free_gb: number; percent: number }[];
  battery: { percent: number; plugged: boolean } | null;
  top_processes: { pid: number; name: string; cpu: number; mem: number }[];
  gpu: string | null;
}

export interface AttachmentMeta {
  id: string;
  nome: string;
  tipo: string;
  mime: string;
  size: number;
}
