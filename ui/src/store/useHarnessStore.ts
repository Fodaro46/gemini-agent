import { create } from 'zustand';
import { api } from '../lib/api';
import type {
  AuditRow,
  ConfirmMode,
  FileTreeNode,
  GitStatusPayload,
  McpPayload,
  OpenEditorTab,
  OsFamily,
  OsOverride,
  PlatformPayload,
  RunItem,
  SnippetItem,
  TelemetryPayload,
  ThemeChoice,
  UsageSummary,
} from '../types';

interface HarnessState {
  // Bootstrap & Adaptive UI
  loading: boolean;
  platformData: PlatformPayload | null;
  screen: 'wizard' | 'dashboard';
  themeChoice: ThemeChoice;
  osOverride: OsOverride;
  language: 'en' | 'it';
  reducedMotion: boolean;
  commandPaletteOpen: boolean;

  // Workspace & Editor
  cartella: string;
  workspaceRoot: string;
  tree: FileTreeNode[];
  tabs: OpenEditorTab[];
  activeTabPath: string | null;

  // Agent Harness Live State
  bloccato: boolean;
  runs: RunItem[];
  activeRunId: string | null;
  modo: ConfirmMode;
  ruolo: string;
  usage: UsageSummary | null;
  auditRows: AuditRow[];
  git: GitStatusPayload | null;
  snippets: SnippetItem[];
  mcp: McpPayload | null;
  telemetry: TelemetryPayload | null;
  sessions: { sid: string; titolo: string; quando: number }[];

  // Composer bridge (allows Editor/Console quick actions to inject prompts)
  composerDraft: string;
  toast: { id: number; text: string; kind: 'info' | 'ok' | 'error' } | null;

  // Derived helpers
  effectiveOs: () => OsFamily;

  // Actions
  bootstrap: () => Promise<void>;
  setScreen: (s: 'wizard' | 'dashboard') => void;
  setThemeChoice: (t: ThemeChoice) => void;
  setOsOverride: (o: OsOverride) => void;
  setLanguage: (l: 'en' | 'it') => void;
  setReducedMotion: (v: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setCartella: (c: string) => Promise<void>;
  setModo: (m: ConfirmMode) => void;
  setRuolo: (r: string) => void;
  setActiveRunId: (id: string | null) => void;
  setComposerDraft: (text: string) => void;
  appendComposerDraft: (text: string) => void;
  notify: (text: string, kind?: 'info' | 'ok' | 'error') => void;

  // Data loaders
  refreshState: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  refreshSidebarExtras: () => Promise<void>;
  openFile: (path: string, diffMode?: boolean) => Promise<void>;
  updateTabContent: (path: string, content: string) => void;
  toggleTabDiff: (path: string) => void;
  toggleTabPreview: (path: string) => void;
  saveActiveTab: (path?: string) => Promise<void>;
  closeTab: (path: string) => void;
  applyLiveEvent: (ev: {
    bloccato?: boolean;
    runs?: RunItem[];
    consumi?: UsageSummary;
  }) => void;
}

function detectBrowserOs(): OsFamily {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('win')) return 'windows';
  return 'linux';
}

export const useHarnessStore = create<HarnessState>((set, get) => ({
  loading: true,
  platformData: null,
  screen: 'wizard',
  themeChoice: 'system',
  osOverride: 'auto',
  language: 'en',
  reducedMotion: false,
  commandPaletteOpen: false,

  cartella: '',
  workspaceRoot: '',
  tree: [],
  tabs: [],
  activeTabPath: null,

  bloccato: false,
  runs: [],
  activeRunId: null,
  modo: 'comodo',
  ruolo: 'sviluppatore',
  usage: null,
  auditRows: [],
  git: null,
  snippets: [],
  mcp: null,
  telemetry: null,
  sessions: [],

  composerDraft: '',
  toast: null,

  effectiveOs: () => {
    const ov = get().osOverride;
    if (ov !== 'auto') return ov;
    return get().platformData?.platform.os_family || detectBrowserOs();
  },

  notify: (text, kind = 'info') => {
    const id = Date.now();
    set({ toast: { id, text, kind } });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 4000);
  },

  bootstrap: async () => {
    set({ loading: true });
    try {
      const data = await api.platform();
      const showDash = data.onboarding_completed && data.authenticated;
      set({
        platformData: data,
        themeChoice: data.ui?.theme || 'system',
        osOverride: data.ui?.os_override || 'auto',
        language: data.ui?.language || 'en',
        reducedMotion: Boolean(data.ui?.reduced_motion),
        modo: data.config?.modo_conferme || 'comodo',
        screen: showDash ? 'dashboard' : 'wizard',
        loading: false,
      });
      if (showDash) {
        await Promise.all([get().refreshState(), get().refreshWorkspace(), get().refreshSidebarExtras()]);
      }
    } catch (e) {
      set({ loading: false });
      get().notify(e instanceof Error ? e.message : 'Failed to connect to harness backend', 'error');
    }
  },

  setScreen: (screen) => {
    set({ screen });
    if (screen === 'dashboard') {
      void get().refreshState();
      void get().refreshWorkspace();
      void get().refreshSidebarExtras();
    }
  },

  setThemeChoice: (themeChoice) => set({ themeChoice }),
  setOsOverride: (osOverride) => set({ osOverride }),
  setLanguage: (language) => set({ language }),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setModo: (modo) => set({ modo }),
  setRuolo: (ruolo) => set({ ruolo }),
  setActiveRunId: (activeRunId) => set({ activeRunId }),
  setComposerDraft: (composerDraft) => set({ composerDraft }),
  appendComposerDraft: (text) =>
    set((s) => ({ composerDraft: s.composerDraft ? `${s.composerDraft}\n\n${text}` : text })),

  setCartella: async (cartella) => {
    set({ cartella, tabs: [], activeTabPath: null });
    await get().refreshWorkspace();
  },

  refreshState: async () => {
    try {
      const [st, us, reg, sess] = await Promise.all([
        api.stato(get().activeRunId || undefined),
        api.consumi(),
        api.registro(150),
        api.sessioni(),
      ]);
      const curActive = get().activeRunId;
      const nextActive =
        curActive && st.runs.some((r) => r.id === curActive) ? curActive : st.runs[0]?.id || null;
      set({
        bloccato: st.bloccato,
        runs: st.runs,
        activeRunId: nextActive,
        usage: us,
        auditRows: reg.righe,
        sessions: sess.sessioni,
      });
    } catch {
      // ignore transient poll errors
    }
  },

  refreshWorkspace: async () => {
    const cartella = get().cartella;
    try {
      const [tr, gt] = await Promise.all([api.tree(cartella), api.gitStatus(cartella)]);
      set({ tree: tr.tree, workspaceRoot: tr.root, git: gt });
    } catch {
      // ignore if blocked or unauthenticated
    }
  },

  refreshSidebarExtras: async () => {
    try {
      const [sn, mc, tel] = await Promise.all([api.snippets(), api.mcp(), api.telemetry()]);
      set({ snippets: sn.snippets, mcp: mc, telemetry: tel });
    } catch {
      // ignore
    }
  },

  openFile: async (path, diffMode = false) => {
    const existing = get().tabs.find((t) => t.path === path);
    if (existing) {
      set((s) => ({
        activeTabPath: path,
        tabs: s.tabs.map((t) => (t.path === path ? { ...t, diffMode: diffMode || t.diffMode } : t)),
      }));
      return;
    }
    try {
      const res = await api.readFile(path, get().cartella);
      const tab: OpenEditorTab = {
        path: res.path,
        content: res.content,
        original: res.original,
        savedContent: res.content,
        readonly: res.readonly,
        diffMode,
        previewMode: false,
      };
      set((s) => ({
        tabs: [...s.tabs, tab],
        activeTabPath: res.path,
      }));
    } catch (e) {
      get().notify(e instanceof Error ? e.message : 'Unable to open file', 'error');
    }
  },

  updateTabContent: (path, content) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === path ? { ...t, content } : t)),
    })),

  toggleTabDiff: (path) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === path ? { ...t, diffMode: !t.diffMode, previewMode: false } : t)),
    })),

  toggleTabPreview: (path) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === path ? { ...t, previewMode: !t.previewMode, diffMode: false } : t)),
    })),

  saveActiveTab: async (targetPath) => {
    const path = targetPath || get().activeTabPath;
    if (!path) return;
    const tab = get().tabs.find((t) => t.path === path);
    if (!tab || tab.readonly) return;
    try {
      await api.saveFile(tab.path, tab.content, get().cartella);
      set((s) => ({
        tabs: s.tabs.map((t) => (t.path === path ? { ...t, savedContent: tab.content } : t)),
      }));
      get().notify(`Saved ${tab.path}`, 'ok');
      void get().refreshWorkspace();
    } catch (e) {
      get().notify(e instanceof Error ? e.message : 'Save failed', 'error');
    }
  },

  closeTab: (path) =>
    set((s) => {
      const remaining = s.tabs.filter((t) => t.path !== path);
      const nextActive =
        s.activeTabPath === path ? remaining[remaining.length - 1]?.path || null : s.activeTabPath;
      return { tabs: remaining, activeTabPath: nextActive };
    }),

  applyLiveEvent: (ev) => {
    set((s) => {
      const runs = ev.runs ?? s.runs;
      const activeRunId =
        s.activeRunId && runs.some((r) => r.id === s.activeRunId)
          ? s.activeRunId
          : runs[0]?.id || null;
      return {
        bloccato: ev.bloccato ?? s.bloccato,
        runs,
        activeRunId,
        usage: ev.consumi ?? s.usage,
      };
    });
  },
}));
