import React, { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Play,
  RefreshCw,
  Send,
  Terminal as TermIcon,
} from 'lucide-react';
import { wsUrl } from '../../lib/api';
import { useHarnessStore } from '../../store/useHarnessStore';

export const ConsoleDock: React.FC = () => {
  const { cartella, telemetry, refreshSidebarExtras, appendComposerDraft, themeChoice } = useHarnessStore();
  const [tab, setTab] = useState<'terminal' | 'tests' | 'telemetry'>('terminal');
  const [collapsed, setCollapsed] = useState(false);
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'closed'>('connecting');
  const [sessionSeed, setSessionSeed] = useState(0);

  const termContainerRef = useRef<HTMLDivElement | null>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (collapsed || tab !== 'terminal' || !termContainerRef.current) return;

    const isLight = themeChoice === 'light';
    const term = new XTerm({
      cursorBlink: true,
      fontSize: 12,
      fontFamily: "ui-monospace, 'SF Mono', 'Cascadia Code', Menlo, monospace",
      theme: isLight
        ? { background: '#f8fafc', foreground: '#0f172a', cursor: '#0067c0' }
        : { background: '#0b0e14', foreground: '#e6edf3', cursor: '#58a6ff' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(termContainerRef.current);
    fit.fit();
    xtermRef.current = term;

    setConnStatus('connecting');
    const socket = new WebSocket(wsUrl(`/api/v2/ws/terminal?cartella=${encodeURIComponent(cartella)}`));
    wsRef.current = socket;

    socket.onopen = () => {
      setConnStatus('connected');
      socket.send(`\x00resize:${term.cols}x${term.rows}`);
    };
    socket.onmessage = (ev) => {
      term.write(typeof ev.data === 'string' ? ev.data : '');
    };
    socket.onclose = () => {
      setConnStatus('closed');
      term.writeln('\r\n\x1b[33m[PTY session closed — click Restart to open a new shell]\x1b[0m');
    };

    const disp = term.onData((data) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(data);
    });

    const onResize = () => {
      fit.fit();
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(`\x00resize:${term.cols}x${term.rows}`);
      }
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(termContainerRef.current);

    return () => {
      ro.disconnect();
      disp.dispose();
      socket.close();
      term.dispose();
      xtermRef.current = null;
      wsRef.current = null;
    };
  }, [collapsed, tab, cartella, sessionSeed, themeChoice]);

  const runQuickCmd = (cmd: string) => {
    setCollapsed(false);
    setTab('terminal');
    setTimeout(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(cmd + '\n');
      }
    }, 150);
  };

  return (
    <section
      className="flex flex-col border-t shrink-0"
      style={{
        height: collapsed ? '34px' : '220px',
        background: 'var(--bg-chrome)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Dock Header */}
      <div className="h-[34px] px-3 flex items-center justify-between shrink-0 text-xs">
        <div className="flex items-center gap-1">
          {[
            ['terminal', 'Interactive PTY Console', TermIcon],
            ['tests', 'Quick Test Loops', Play],
            ['telemetry', 'System Telemetry', Activity],
          ].map(([id, label, Icon]) => (
            <button
              key={id as string}
              type="button"
              onClick={() => {
                setTab(id as 'terminal' | 'tests' | 'telemetry');
                setCollapsed(false);
                if (id === 'telemetry') void refreshSidebarExtras();
              }}
              className="px-2.5 py-1 flex items-center gap-1.5 text-[11px] border-b-2 transition-colors"
              style={{
                borderColor: tab === id && !collapsed ? 'var(--accent)' : 'transparent',
                color: tab === id && !collapsed ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label as string}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {tab === 'terminal' && !collapsed && (
            <>
              <span
                className="text-[10px] px-1.5 py-0.5 rounded font-mono"
                style={{
                  color: connStatus === 'connected' ? 'var(--ok)' : 'var(--warn)',
                  background: 'var(--bg-elevated)',
                }}
              >
                {connStatus}
              </span>
              <button
                type="button"
                onClick={() => setSessionSeed((s) => s + 1)}
                className="os-btn-ghost p-1"
                title="Restart PTY Shell"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="os-btn-ghost p-1"
            title={collapsed ? 'Expand console' : 'Collapse console'}
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Dock Body */}
      {!collapsed && (
        <div className="flex-1 min-h-0 overflow-hidden">
          {tab === 'terminal' && <div ref={termContainerRef} className="w-full h-full px-1" />}

          {tab === 'tests' && (
            <div className="p-3 h-full overflow-y-auto space-y-3 text-xs">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => runQuickCmd('.venv/bin/python -m unittest discover -s tests -v')}
                  className="os-btn-ghost px-3 py-1.5 text-xs flex items-center gap-1.5"
                >
                  <Play className="w-3 h-3" style={{ color: 'var(--ok)' }} /> Run Python Unittest Suite
                </button>
                <button
                  type="button"
                  onClick={() => runQuickCmd('git status -sb')}
                  className="os-btn-ghost px-3 py-1.5 text-xs"
                >
                  Git Status
                </button>
                <button
                  type="button"
                  onClick={() =>
                    appendComposerDraft(
                      'Run the project test suite, diagnose every failure or warning, fix the root causes with minimal diffs, and re-run the tests to verify.'
                    )
                  }
                  className="os-btn-primary px-3 py-1.5 text-xs flex items-center gap-1.5"
                >
                  <Send className="w-3 h-3" /> Closed-Loop Agent Test-Fix
                </button>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Quick buttons execute directly inside the cross-platform PAL PTY shell (POSIX PTY on macOS/Linux, ConPTY on Windows). Use <strong>Closed-Loop Agent Test-Fix</strong> to delegate iterative test/patch cycles to the agent harness.
              </p>
            </div>
          )}

          {tab === 'telemetry' && (
            <div className="p-3 h-full overflow-y-auto grid grid-cols-3 gap-3 text-xs">
              <div className="os-panel p-2.5 space-y-1">
                <div className="text-[10px] uppercase font-semibold" style={{ color: 'var(--text-muted)' }}>Host &amp; CPU</div>
                <div className="font-mono">{telemetry?.os || '—'} ({telemetry?.arch || '—'})</div>
                <div>CPU: <strong>{telemetry?.cpu_percent ?? '—'}%</strong> · {telemetry?.cpu_count ?? '—'} cores</div>
                {telemetry?.memory && (
                  <div>
                    RAM: <strong>{telemetry.memory.used_gb}/{telemetry.memory.total_gb} GB</strong> ({telemetry.memory.percent}%)
                  </div>
                )}
                {telemetry?.battery && (
                  <div>
                    Battery: {telemetry.battery.percent}% ({telemetry.battery.plugged ? 'charging' : 'battery'})
                  </div>
                )}
              </div>

              <div className="os-panel p-2.5 space-y-1">
                <div className="text-[10px] uppercase font-semibold" style={{ color: 'var(--text-muted)' }}>Storage</div>
                {(telemetry?.disks || []).slice(0, 4).map((d) => (
                  <div key={d.mount} className="font-mono text-[11px] flex justify-between">
                    <span className="truncate max-w-[110px]">{d.mount}</span>
                    <span>{d.used_gb}/{d.total_gb} GB ({d.percent}%)</span>
                  </div>
                ))}
              </div>

              <div className="os-panel p-2.5 space-y-1">
                <div className="text-[10px] uppercase font-semibold" style={{ color: 'var(--text-muted)' }}>Top Processes</div>
                {(telemetry?.top_processes || []).slice(0, 4).map((p) => (
                  <div key={p.pid} className="font-mono text-[11px] flex justify-between">
                    <span className="truncate max-w-[120px]">{p.name}</span>
                    <span>{p.cpu}% CPU</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
