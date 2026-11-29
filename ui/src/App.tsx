import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { wsUrl } from './lib/api';
import { useHarnessStore } from './store/useHarnessStore';
import { OnboardingWizard } from './components/wizard/OnboardingWizard';
import { TopBar } from './components/dashboard/TopBar';
import { Sidebar } from './components/dashboard/Sidebar';
import { EditorPane } from './components/dashboard/EditorPane';
import { ConsoleDock } from './components/dashboard/ConsoleDock';
import { AgentPanel } from './components/dashboard/AgentPanel';
import { ApprovalBar } from './components/dashboard/ApprovalBar';
import { CommandPalette } from './components/dashboard/CommandPalette';

export const App: React.FC = () => {
  const {
    loading,
    screen,
    themeChoice,
    osOverride,
    reducedMotion,
    platformData,
    activeRunId,
    toast,
    effectiveOs,
    bootstrap,
    refreshState,
    refreshWorkspace,
    applyLiveEvent,
  } = useHarnessStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Synchronize OS look-and-feel + dark/light/high-contrast + reduced-motion attributes on <html>
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.os = effectiveOs();
    html.dataset.reducedMotion = reducedMotion ? 'true' : 'false';

    const applyColor = () => {
      if (themeChoice === 'system') {
        const prefersLight =
          typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches;
        html.dataset.theme = prefersLight ? 'light' : 'dark';
      } else {
        html.dataset.theme = themeChoice;
      }
    };
    applyColor();

    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', applyColor);
    return () => mq.removeEventListener('change', applyColor);
  }, [themeChoice, osOverride, reducedMotion, platformData, effectiveOs]);

  // Live WebSocket event stream + resilient background sync when on Dashboard
  useEffect(() => {
    if (screen !== 'dashboard') return;

    let ws: WebSocket | null = null;
    let alive = true;
    try {
      ws = new WebSocket(wsUrl(`/api/v2/ws/events${activeRunId ? `?run=${encodeURIComponent(activeRunId)}` : ''}`));
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'state') {
            applyLiveEvent(msg);
          }
        } catch {
          // ignore malformed frames
        }
      };
    } catch {
      // fallback polling handles updates
    }

    const poll = setInterval(() => {
      if (!alive) return;
      void refreshState();
    }, 3500);

    const wsPoll = setInterval(() => {
      if (!alive) return;
      void refreshWorkspace();
    }, 8000);

    return () => {
      alive = false;
      clearInterval(poll);
      clearInterval(wsPoll);
      ws?.close();
    };
  }, [screen, activeRunId, applyLiveEvent, refreshState, refreshWorkspace]);

  if (loading) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent)' }} />
        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Connecting to cross-platform harness runtime...
        </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full flex flex-col overflow-hidden relative">
      {screen === 'wizard' ? (
        <OnboardingWizard />
      ) : (
        <>
          <TopBar />
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <Sidebar />
            <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
              <EditorPane />
              <ConsoleDock />
            </div>
            <AgentPanel />
          </div>
          <ApprovalBar />
          <CommandPalette />
        </>
      )}

      {/* Toast Notification Banner */}
      {toast && (
        <div
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 text-xs shadow-xl border"
          style={{
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-elevated)',
            borderColor:
              toast.kind === 'error' ? 'var(--danger)' : toast.kind === 'ok' ? 'var(--ok)' : 'var(--accent)',
            color: 'var(--text-primary)',
          }}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};
