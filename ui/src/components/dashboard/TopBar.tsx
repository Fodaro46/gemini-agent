import React from 'react';
import {
  Command,
  FolderGit2,
  GitBranch,
  Monitor,
  OctagonX,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  SunMoon,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useHarnessStore } from '../../store/useHarnessStore';
import type { OsOverride, ThemeChoice } from '../../types';

export const TopBar: React.FC = () => {
  const {
    platformData,
    cartella,
    git,
    usage,
    bloccato,
    themeChoice,
    osOverride,
    effectiveOs,
    setCartella,
    setScreen,
    setThemeChoice,
    setOsOverride,
    setCommandPaletteOpen,
    refreshState,
    refreshWorkspace,
    notify,
  } = useHarnessStore();

  const os = effectiveOs();
  const isMac = os === 'macos';
  const modKey = isMac ? '⌘' : 'Ctrl+';

  const primaryModel = platformData?.config?.model || 'gemini-3.5-flash-lite';
  const primaryUsage = usage?.modelli.find((m) => m.nome === primaryModel);
  const usedToday = primaryUsage?.richieste ?? usage?.modelli.reduce((acc, m) => acc + m.richieste, 0) ?? 0;
  const limitToday = primaryUsage?.limite ?? 500;
  const pct = Math.min(100, Math.round((usedToday / Math.max(limitToday, 1)) * 100));

  const activeFallbacks = (usage?.provider || []).filter((p) => p.attivo).map((p) => p.nome);
  const folders = Object.keys(platformData?.config?.cartelle || {});

  const toggleKillSwitch = async () => {
    try {
      await api.setBlocco(!bloccato);
      await refreshState();
      notify(!bloccato ? 'GLOBAL KILL SWITCH ENGAGED — All agents halted.' : 'Kill switch disengaged.', !bloccato ? 'error' : 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Kill switch failed', 'error');
    }
  };

  const cycleTheme = () => {
    const order: ThemeChoice[] = ['system', 'dark', 'light', 'high-contrast'];
    setThemeChoice(order[(order.indexOf(themeChoice) + 1) % order.length]);
  };

  const cycleOs = () => {
    const order: OsOverride[] = ['auto', 'macos', 'windows', 'linux'];
    setOsOverride(order[(order.indexOf(osOverride) + 1) % order.length]);
  };

  const resetTime = usage?.reset
    ? new Date(usage.reset * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '09:00';

  return (
    <header
      className="h-11 px-3 flex items-center justify-between gap-2 shrink-0 select-none"
      style={{ background: 'var(--bg-chrome)', borderBottom: '1px solid var(--border-subtle)' }}
    >
      {/* Left: OS Chrome + Workspace & Branch */}
      <div className="flex items-center gap-2 min-w-0">
        {isMac && (
          <div className="flex items-center gap-1.5 mr-1.5" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f57]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#febc2e]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#28c840]" />
          </div>
        )}
        <div className="flex items-center gap-1.5 font-semibold text-xs shrink-0">
          <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          <span className="hidden sm:inline">Gemini Agent</span>
        </div>

        <div className="h-4 w-px mx-1" style={{ background: 'var(--border-subtle)' }} />

        {/* Allowlisted Workspace Switcher */}
        <div className="flex items-center gap-1">
          <FolderGit2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <select
            value={cartella}
            onChange={(e) => void setCartella(e.target.value)}
            className="os-input px-2 py-1 text-xs max-w-[170px]"
            aria-label="Workspace folder"
          >
            <option value="">Default workspace</option>
            {folders.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        {/* Git Branch Pill */}
        {git?.is_repo && (
          <span
            className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono border shrink-0"
            style={{
              borderRadius: 'var(--radius-sm)',
              borderColor: 'var(--border-subtle)',
              background: 'var(--bg-elevated)',
              color: 'var(--text-secondary)',
            }}
          >
            <GitBranch className="w-3 h-3" style={{ color: 'var(--accent)' }} />
            {git.branch}
            {git.files.length > 0 && (
              <span className="ml-1 px-1 rounded text-[10px]" style={{ background: 'color-mix(in srgb, var(--warn) 22%, transparent)', color: 'var(--warn)' }}>
                {git.files.length}
              </span>
            )}
          </span>
        )}
      </div>

      {/* Center: Command Palette Trigger */}
      <button
        type="button"
        onClick={() => setCommandPaletteOpen(true)}
        className="os-input px-3 py-1 text-xs flex items-center gap-2 min-w-[180px] max-w-[280px] justify-between hover:border-[var(--accent)]"
        style={{ color: 'var(--text-muted)' }}
      >
        <span className="flex items-center gap-1.5 truncate">
          <Command className="w-3.5 h-3.5" />
          Command Palette...
        </span>
        <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
          {modKey}K
        </kbd>
      </button>

      {/* Right: Model/Quota Telemetry + OS Theme + Wizard + Kill Switch */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Model + Fallback + Quota */}
        <div
          className="hidden lg:flex items-center gap-2 px-2.5 py-1 text-[11px] border"
          style={{ borderRadius: 'var(--radius-sm)', borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
          title={`Primary: ${primaryModel} | Fallbacks: ${activeFallbacks.join(', ') || 'fallback_model'} | Reset at ${resetTime}`}
        >
          <span className="font-mono truncate max-w-[140px]">{primaryModel}</span>
          {activeFallbacks.length > 0 && (
            <span style={{ color: 'var(--ok)' }}>→ {activeFallbacks[0]}</span>
          )}
          <div className="w-12 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-input)' }}>
            <div
              className="h-full"
              style={{
                width: `${pct}%`,
                background: pct > 85 ? 'var(--danger)' : pct > 60 ? 'var(--warn)' : 'var(--accent)',
              }}
            />
          </div>
          <span className="font-mono" style={{ color: 'var(--text-muted)' }}>
            {usedToday}/{limitToday}
          </span>
        </div>

        <button
          type="button"
          onClick={cycleOs}
          className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
          title="Switch OS look-and-feel preview (Auto / macOS Aqua / Windows Fluent / Linux GTK)"
        >
          <Monitor className="w-3.5 h-3.5" />
          <span className="hidden xl:inline capitalize">{osOverride === 'auto' ? os : osOverride}</span>
        </button>

        <button
          type="button"
          onClick={cycleTheme}
          className="os-btn-ghost p-1.5"
          title={`Color theme: ${themeChoice} (click to cycle)`}
        >
          <SunMoon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => {
            void refreshState();
            void refreshWorkspace();
          }}
          className="os-btn-ghost p-1.5"
          title="Refresh workspace and runs"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setScreen('wizard')}
          className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
          title="Open Onboarding & Settings Wizard"
        >
          <Sliders className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Wizard</span>
        </button>

        {/* Global Kill Switch */}
        <button
          type="button"
          onClick={() => void toggleKillSwitch()}
          className="px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 border transition-colors"
          style={{
            borderRadius: 'var(--radius-sm)',
            background: bloccato ? 'var(--danger)' : 'color-mix(in srgb, var(--danger) 14%, transparent)',
            borderColor: 'var(--danger)',
            color: bloccato ? '#ffffff' : 'var(--danger)',
          }}
          title="Persistent emergency kill switch — immediately stops all agents and blocks all tool execution"
        >
          {bloccato ? <ShieldCheck className="w-3.5 h-3.5" /> : <OctagonX className="w-3.5 h-3.5" />}
          <span>{bloccato ? 'LOCKED (Unlock)' : 'Kill Switch'}</span>
        </button>
      </div>
    </header>
  );
};
