import React, { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { FileCode2, Monitor, OctagonX, Search, Sliders, SunMoon } from 'lucide-react';
import { api } from '../../lib/api';
import { useHarnessStore } from '../../store/useHarnessStore';
import type { FileTreeNode } from '../../types';

function flattenFiles(nodes: FileTreeNode[]): FileTreeNode[] {
  const out: FileTreeNode[] = [];
  for (const n of nodes) {
    if (n.type === 'file' && !n.protected) out.push(n);
    if (n.children) out.push(...flattenFiles(n.children));
  }
  return out;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    tree,
    openFile,
    setScreen,
    setThemeChoice,
    setOsOverride,
    bloccato,
    refreshState,
    notify,
  } = useHarnessStore();

  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  const files = useMemo(() => flattenFiles(tree), [tree]);

  const actions = [
    {
      id: 'wizard',
      label: 'Open Onboarding & Configuration Wizard',
      icon: Sliders,
      run: () => setScreen('wizard'),
    },
    {
      id: 'theme-dark',
      label: 'Theme: Switch to Dark Mode',
      icon: SunMoon,
      run: () => setThemeChoice('dark'),
    },
    {
      id: 'theme-light',
      label: 'Theme: Switch to Light Mode',
      icon: SunMoon,
      run: () => setThemeChoice('light'),
    },
    {
      id: 'theme-hc',
      label: 'Theme: Switch to High Contrast',
      icon: SunMoon,
      run: () => setThemeChoice('high-contrast'),
    },
    {
      id: 'os-mac',
      label: 'OS Preview: macOS Aqua Look-and-Feel',
      icon: Monitor,
      run: () => setOsOverride('macos'),
    },
    {
      id: 'os-win',
      label: 'OS Preview: Windows 11 Fluent Look-and-Feel',
      icon: Monitor,
      run: () => setOsOverride('windows'),
    },
    {
      id: 'os-lin',
      label: 'OS Preview: Linux GTK / Libadwaita Look-and-Feel',
      icon: Monitor,
      run: () => setOsOverride('linux'),
    },
    {
      id: 'kill',
      label: bloccato ? 'Disengage Global Kill Switch' : 'Engage Global Kill Switch (Stop All Agents)',
      icon: OctagonX,
      run: async () => {
        await api.setBlocco(!bloccato);
        await refreshState();
        notify(!bloccato ? 'Global Kill Switch engaged' : 'Kill Switch disengaged', !bloccato ? 'error' : 'ok');
      },
    },
  ];

  const q = query.trim().toLowerCase();
  const filteredActions = actions.filter((a) => !q || a.label.toLowerCase().includes(q));
  const filteredFiles = files.filter((f) => !q || f.path.toLowerCase().includes(q)).slice(0, 12);

  return (
    <Dialog.Root
      open={commandPaletteOpen}
      onOpenChange={(open) => {
        setCommandPaletteOpen(open);
        if (!open) setQuery('');
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/55 backdrop-blur-sm z-40" />
        <Dialog.Content
          className="fixed left-1/2 top-[16%] -translate-x-1/2 w-[92vw] max-w-[540px] z-50 overflow-hidden shadow-2xl"
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-lg)',
          }}
        >
          <Dialog.Title className="sr-only">Command Palette</Dialog.Title>
          <div className="flex items-center gap-2 px-3.5 py-2.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
            <Search className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Jump to workspace file, switch OS theme, or run harness command..."
              className="flex-1 bg-transparent outline-none text-xs"
            />
          </div>

          <div className="max-h-[360px] overflow-y-auto p-2 space-y-2">
            {filteredFiles.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Workspace Files
                </div>
                {filteredFiles.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => {
                      void openFile(f.path);
                      setCommandPaletteOpen(false);
                    }}
                    className="w-full px-2.5 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-[var(--bg-hover)]"
                    style={{ borderRadius: 'var(--radius-sm)' }}
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                    <span className="font-mono truncate">{f.path}</span>
                  </button>
                ))}
              </div>
            )}

            {filteredActions.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Harness Commands
                </div>
                {filteredActions.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      void a.run();
                      setCommandPaletteOpen(false);
                    }}
                    className="w-full px-2.5 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-[var(--bg-hover)]"
                    style={{ borderRadius: 'var(--radius-sm)' }}
                  >
                    <a.icon className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                    <span>{a.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
