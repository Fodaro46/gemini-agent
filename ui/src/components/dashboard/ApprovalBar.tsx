import React, { useEffect } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { api, sendNativeNotification } from '../../lib/api';
import { useHarnessStore } from '../../store/useHarnessStore';

export const ApprovalBar: React.FC = () => {
  const { runs, refreshState, notify } = useHarnessStore();

  const pending = runs.flatMap((r) =>
    r.conferme.map((c) => ({ runId: r.id, runName: r.nome, id: c.id, testo: c.testo }))
  );

  const current = pending[0];

  useEffect(() => {
    if (current) {
      document.title = `(${pending.length}) Approval Required — Gemini Agent`;
      void sendNativeNotification('Agent Approval Required', `${current.runName}: ${current.testo.slice(0, 120)}`);
    } else {
      document.title = 'Gemini Agent — Cross-Platform Coding Harness';
    }
  }, [current?.id, pending.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const decide = async (ok: boolean) => {
    if (!current) return;
    try {
      await api.conferma(current.runId, current.id, ok);
      await refreshState();
      notify(ok ? 'Action approved' : 'Action rejected — agent notified', ok ? 'ok' : 'info');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Approval request expired', 'error');
    }
  };

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        void decide(true);
      } else if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void decide(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!current) return null;

  return (
    <div
      className="px-4 py-2.5 flex items-center justify-between gap-4 shrink-0 border-t-2"
      style={{
        background: 'color-mix(in srgb, var(--warn) 14%, var(--bg-chrome))',
        borderColor: 'var(--warn)',
      }}
      role="alert"
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--warn)' }} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span>APPROVAL REQUIRED</span>
            <span
              className="px-1.5 py-0.5 text-[10px] font-mono rounded"
              style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
            >
              {current.runName}
            </span>
            {pending.length > 1 && (
              <span className="text-[11px]" style={{ color: 'var(--warn)' }}>
                +{pending.length - 1} queued
              </span>
            )}
          </div>
          <pre
            className="mt-1 text-[11px] font-mono whitespace-pre-wrap break-words max-h-24 overflow-y-auto p-2"
            style={{ background: 'var(--bg-input)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}
          >
            {current.testo}
          </pre>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void decide(false)}
          className="px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 border"
          style={{
            borderRadius: 'var(--radius-sm)',
            borderColor: 'var(--danger)',
            color: 'var(--danger)',
            background: 'color-mix(in srgb, var(--danger) 12%, transparent)',
          }}
          title="Shortcut: Alt+N"
        >
          <X className="w-3.5 h-3.5" /> Reject
        </button>
        <button
          type="button"
          onClick={() => void decide(true)}
          className="px-4 py-2 text-xs font-semibold flex items-center gap-1.5"
          style={{
            borderRadius: 'var(--radius-sm)',
            background: 'var(--ok)',
            color: '#ffffff',
          }}
          title="Shortcut: Alt+Y"
        >
          <Check className="w-3.5 h-3.5" /> Approve
        </button>
      </div>
    </div>
  );
};
