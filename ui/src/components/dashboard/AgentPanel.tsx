import React, { useEffect, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import {
  AlertTriangle,
  AtSign,
  Bot,
  CheckCircle2,
  ChevronDown,
  History,
  ListChecks,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Play,
  Plus,
  ScrollText,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useHarnessStore } from '../../store/useHarnessStore';
import type { AttachmentMeta, ConfirmMode, TracePayload } from '../../types';

export const AgentPanel: React.FC = () => {
  const {
    runs,
    activeRunId,
    activeTabPath,
    cartella,
    modo,
    ruolo,
    bloccato,
    auditRows,
    sessions,
    platformData,
    composerDraft,
    setModo,
    setRuolo,
    setActiveRunId,
    setComposerDraft,
    refreshState,
    refreshWorkspace,
    notify,
  } = useHarnessStore();

  const [panelTab, setPanelTab] = useState<'thread' | 'agents' | 'trace' | 'audit'>('thread');
  const [trace, setTrace] = useState<TracePayload | null>(null);
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [auditFilter, setAuditFilter] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeRun = runs.find((r) => r.id === activeRunId) || null;
  const roles = platformData?.config?.ruoli || ['generico', 'sviluppatore', 'ricercatore', 'revisore'];

  useEffect(() => {
    if (panelTab === 'trace' && activeRunId) {
      api.trace(activeRunId).then(setTrace).catch(() => setTrace(null));
    }
  }, [panelTab, activeRunId, activeRun?.log.length]);

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    for (const f of Array.from(fileList)) {
      try {
        const meta = await api.uploadAllegato(f);
        setAttachments((prev) => [...prev, meta]);
        notify(`Attached ${meta.nome}`, 'ok');
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Upload failed', 'error');
      }
    }
  };

  const toggleVoice = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        try {
          const text = await api.transcribeVoice(blob);
          if (text) {
            setComposerDraft(composerDraft ? `${composerDraft} ${text}` : text);
            notify('Voice transcribed', 'ok');
          }
        } catch (e) {
          notify(e instanceof Error ? e.message : 'Voice transcription failed', 'error');
        }
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      notify('Microphone permission denied or unavailable', 'error');
    }
  };

  const submitPrompt = async (asNewRun = false) => {
    const text = composerDraft.trim();
    if (!text && attachments.length === 0) return;
    setSubmitting(true);
    try {
      const ids = attachments.map((a) => a.id);
      if (!asNewRun && activeRun && !activeRun.attivo) {
        await api.continuaRun({ id: activeRun.id, obiettivo: text, modo, allegati: ids });
      } else {
        const res = await api.nuovoRun({ obiettivo: text, ruolo, modo, cartella, allegati: ids });
        setActiveRunId(res.id);
      }
      setComposerDraft('');
      setAttachments([]);
      setPanelTab('thread');
      await refreshState();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to start agent', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const resumeSession = async (sid: string) => {
    try {
      const res = await api.nuovoRun({
        obiettivo: 'Riassumi dove eravamo rimasti e chiedimi come procedere.',
        ruolo,
        modo,
        cartella,
        sid,
      });
      setActiveRunId(res.id);
      setShowHistory(false);
      await refreshState();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Resume failed', 'error');
    }
  };

  const speak = (text: string) => {
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(text.slice(0, 1200)));
  };

  const filteredAudit = auditRows.filter(
    (r) => !auditFilter || `${r.chi} ${r.strumento} ${r.args} ${r.esito}`.toLowerCase().includes(auditFilter.toLowerCase())
  );

  return (
    <aside
      className="w-[380px] lg:w-[420px] shrink-0 flex flex-col border-l min-h-0"
      style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
    >
      <Tabs.Root
        value={panelTab}
        onValueChange={(v) => setPanelTab(v as 'thread' | 'agents' | 'trace' | 'audit')}
        className="flex flex-col flex-1 min-h-0"
      >
        <div className="flex items-center justify-between border-b pr-2 shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
          <Tabs.List className="flex items-center text-[11px]">
            {[
              ['thread', 'Thread', Bot],
              ['agents', `Agents (${runs.filter((r) => r.attivo).length}/${runs.length})`, ListChecks],
              ['trace', 'Trace', Wrench],
              ['audit', 'Audit', ScrollText],
            ].map(([val, lbl, Icon]) => (
              <Tabs.Trigger
                key={val as string}
                value={val as string}
                className="px-3 py-2 flex items-center gap-1.5 border-b-2 border-transparent data-[state=active]:border-[var(--accent)] data-[state=active]:text-[var(--text-primary)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{lbl as string}</span>
              </Tabs.Trigger>
            ))}
          </Tabs.List>

          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="os-btn-ghost p-1"
            title="Saved session history"
          >
            <History className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Session History Drawer */}
        {showHistory && (
          <div className="p-2.5 border-b max-h-48 overflow-y-auto space-y-1.5" style={{ background: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span>Saved Sessions ({sessions.length})</span>
              <button type="button" onClick={() => setShowHistory(false)}><X className="w-3.5 h-3.5" /></button>
            </div>
            {sessions.map((s) => (
              <div key={s.sid} className="flex items-center justify-between gap-2 text-xs p-1.5 rounded" style={{ background: 'var(--bg-input)' }}>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{s.titolo}</div>
                  <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>{s.sid}</div>
                </div>
                <button type="button" onClick={() => void resumeSession(s.sid)} className="os-btn-ghost px-2 py-0.5 text-[10px]">
                  Resume
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.eliminaSessione(s.sid);
                    await refreshState();
                  }}
                  className="p-1"
                >
                  <Trash2 className="w-3 h-3" style={{ color: 'var(--danger)' }} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* THREAD TAB */}
        <Tabs.Content value="thread" className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
          {!activeRun ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-4">
              <Bot className="w-8 h-8 mb-2 opacity-60" style={{ color: 'var(--accent)' }} />
              <div className="text-xs font-semibold">Ready for Coding Tasks</div>
              <p className="text-[11px] mt-1 max-w-[260px]" style={{ color: 'var(--text-secondary)' }}>
                Ask the agent to inspect files, refactor code, delegate parallel sub-agents, or run and fix tests.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-[11px] pb-1.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold">{activeRun.nome}</span>
                  <span
                    className="px-1.5 py-0.5 rounded capitalize"
                    style={{
                      background: activeRun.attivo
                        ? 'color-mix(in srgb, var(--accent) 18%, transparent)'
                        : activeRun.stato === 'finito'
                        ? 'color-mix(in srgb, var(--ok) 18%, transparent)'
                        : 'color-mix(in srgb, var(--warn) 18%, transparent)',
                      color: activeRun.attivo ? 'var(--accent)' : activeRun.stato === 'finito' ? 'var(--ok)' : 'var(--warn)',
                    }}
                  >
                    {activeRun.stato}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {activeRun.attivo && (
                    <button
                      type="button"
                      onClick={() => void api.stopRun(activeRun.id).then(() => refreshState())}
                      className="px-2 py-0.5 text-[10px] font-semibold flex items-center gap-1 border"
                      style={{ borderRadius: 'var(--radius-sm)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                    >
                      <Square className="w-2.5 h-2.5" /> Stop
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveRunId(null)}
                    className="os-btn-ghost px-2 py-0.5 text-[10px] flex items-center gap-1"
                    title="Start a brand-new conversation thread"
                  >
                    <Plus className="w-3 h-3" /> New Thread
                  </button>
                </div>
              </div>

              {activeRun.turni.map((turn, idx) => (
                <div key={idx} className="space-y-2">
                  {/* User bubble */}
                  <div
                    className="p-2.5 text-xs whitespace-pre-wrap"
                    style={{
                      background: 'color-mix(in srgb, var(--accent) 13%, var(--bg-elevated))',
                      border: '1px solid color-mix(in srgb, var(--accent) 28%, transparent)',
                      borderRadius: 'var(--radius-md)',
                    }}
                  >
                    {turn.q}
                    {turn.allegati && turn.allegati.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {turn.allegati.map((a) => (
                          <span key={a.id} className="text-[10px] px-1.5 py-0.5 rounded bg-black/20 font-mono">
                            📎 {a.nome}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Agent answer */}
                  {turn.a ? (
                    <div className="os-panel p-3 space-y-2 text-xs">
                      <div className="whitespace-pre-wrap leading-relaxed break-words">{turn.a}</div>

                      {/* Deterministic Anti-Hallucination Verification Badge */}
                      <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                        {turn.verifica ? (
                          turn.verifica.ok && turn.verifica.avvisi.length === 0 ? (
                            <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--ok)' }}>
                              <CheckCircle2 className="w-3.5 h-3.5" /> Verified deterministically
                            </span>
                          ) : turn.verifica.ok ? (
                            <span
                              className="inline-flex items-center gap-1 text-[11px]"
                              style={{ color: 'var(--warn)' }}
                              title={turn.verifica.avvisi.join('\n')}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" /> Verified ({turn.verifica.avvisi.length} warnings)
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 text-[11px]"
                              style={{ color: 'var(--danger)' }}
                              title={turn.verifica.errori.join('\n')}
                            >
                              <ShieldAlert className="w-3.5 h-3.5" /> Unverified ({turn.verifica.errori.length} issues)
                            </span>
                          )
                        ) : (
                          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Completed</span>
                        )}

                        <button
                          type="button"
                          onClick={() => speak(turn.a)}
                          className="os-btn-ghost px-1.5 py-0.5 text-[10px] flex items-center gap-1"
                          title="Read aloud"
                        >
                          <Volume2 className="w-3 h-3" /> Speak
                        </button>
                      </div>

                      {turn.verifica && (turn.verifica.errori.length > 0 || turn.verifica.avvisi.length > 0) && (
                        <ul className="text-[10.5px] space-y-0.5 pl-3 list-disc" style={{ color: 'var(--text-secondary)' }}>
                          {turn.verifica.errori.map((e, i) => (
                            <li key={`e-${i}`} style={{ color: 'var(--danger)' }}>{e}</li>
                          ))}
                          {turn.verifica.avvisi.map((w, i) => (
                            <li key={`w-${i}`} style={{ color: 'var(--warn)' }}>{w}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    activeRun.attivo && (
                      <div className="os-panel p-2.5 flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--accent)' }} />
                        Agent working...
                      </div>
                    )
                  )}
                </div>
              ))}

              {/* Live Step Execution Log */}
              {activeRun.log.length > 0 && (
                <details open={activeRun.attivo} className="os-panel p-2.5">
                  <summary className="text-[11px] font-medium cursor-pointer flex items-center gap-1.5">
                    <ChevronDown className="w-3 h-3" /> Execution Steps ({activeRun.log.length})
                  </summary>
                  <pre className="mt-2 text-[10.5px] font-mono whitespace-pre-wrap max-h-40 overflow-y-auto" style={{ color: 'var(--text-secondary)' }}>
                    {activeRun.log.join('\n')}
                  </pre>
                </details>
              )}
            </>
          )}
        </Tabs.Content>

        {/* PARALLEL AGENTS TAB */}
        <Tabs.Content value="agents" className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Up to 3 parallel agent runs &amp; delegated sub-agents share the global RPM limiter.
          </div>
          {runs.length === 0 ? (
            <div className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>No active or recent runs.</div>
          ) : (
            runs.map((r) => (
              <div
                key={r.id}
                onClick={() => {
                  setActiveRunId(r.id);
                  setPanelTab('thread');
                }}
                className="os-panel p-2.5 space-y-1.5 cursor-pointer hover:border-[var(--accent)]"
                style={{ borderColor: r.id === activeRunId ? 'var(--accent)' : undefined }}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold">{r.nome}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] px-1.5 py-0.5 rounded capitalize" style={{ background: 'var(--bg-input)' }}>
                      {r.ruolo}
                    </span>
                    <span className="text-[10px]" style={{ color: r.attivo ? 'var(--accent)' : 'var(--ok)' }}>
                      {r.stato}
                    </span>
                  </div>
                </div>
                <div className="text-xs truncate">{r.obiettivo}</div>
                <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  <span>{r.turni.length} turns · {r.log.length} log entries</span>
                  {r.attivo && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void api.stopRun(r.id).then(() => refreshState());
                      }}
                      style={{ color: 'var(--danger)' }}
                    >
                      Stop
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </Tabs.Content>

        {/* TOOL TRACE DEBUGGER TAB */}
        <Tabs.Content value="trace" className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
          {!trace || trace.steps.length === 0 ? (
            <div className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>
              Tool call traces for the selected run appear here.
            </div>
          ) : (
            trace.steps.map((s) => (
              <details key={s.index} className="os-panel p-2.5 text-xs">
                <summary className="cursor-pointer flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold">
                    #{s.index} {s.tool}
                  </span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded"
                    style={{
                      background: s.ok
                        ? 'color-mix(in srgb, var(--ok) 15%, transparent)'
                        : 'color-mix(in srgb, var(--danger) 15%, transparent)',
                      color: s.ok ? 'var(--ok)' : 'var(--danger)',
                    }}
                  >
                    {s.ok ? 'OK' : 'ERR'}
                  </span>
                </summary>
                <div className="mt-2 space-y-1.5">
                  <pre className="p-2 text-[10px] font-mono overflow-x-auto" style={{ background: 'var(--bg-input)', borderRadius: 'var(--radius-sm)' }}>
                    {JSON.stringify(s.args, null, 2)}
                  </pre>
                  <pre className="p-2 text-[10px] font-mono max-h-32 overflow-y-auto whitespace-pre-wrap" style={{ background: 'var(--bg-input)', borderRadius: 'var(--radius-sm)' }}>
                    {s.result}
                  </pre>
                </div>
              </details>
            ))
          )}
        </Tabs.Content>

        {/* IMMUTABLE AUDIT LOG TAB */}
        <Tabs.Content value="audit" className="flex-1 flex flex-col min-h-0 p-2.5 space-y-2">
          <input
            value={auditFilter}
            onChange={(e) => setAuditFilter(e.target.value)}
            placeholder="Filter audit log (tool, agent, outcome)..."
            className="os-input px-2.5 py-1 text-xs"
          />
          <div className="flex-1 overflow-y-auto space-y-1">
            {filteredAudit.map((row, idx) => (
              <div key={idx} className="p-2 text-[10.5px] font-mono" style={{ background: 'var(--bg-input)', borderRadius: 'var(--radius-sm)' }}>
                <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                  <span>{row.chi} · <strong style={{ color: 'var(--accent)' }}>{row.strumento}</strong></span>
                  <span>{new Date(row.t * 1000).toLocaleTimeString()}</span>
                </div>
                <div className="truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>{row.args}</div>
                <div className="truncate opacity-80">{row.esito}</div>
              </div>
            ))}
          </div>
        </Tabs.Content>
      </Tabs.Root>

      {/* MULTIMODAL PROMPT COMPOSER */}
      <div
        className="p-2.5 border-t space-y-2 shrink-0"
        style={{ background: 'var(--bg-chrome)', borderColor: 'var(--border-subtle)' }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void handleUploadFiles(e.dataTransfer.files);
        }}
      >
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {attachments.map((a) => (
              <span
                key={a.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-mono border"
                style={{ borderRadius: 'var(--radius-sm)', borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
              >
                📎 {a.nome}
                <button type="button" onClick={() => setAttachments((p) => p.filter((x) => x.id !== a.id))}>
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <textarea
          rows={3}
          value={composerDraft}
          onChange={(e) => setComposerDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void submitPrompt(false);
            }
          }}
          placeholder={
            bloccato
              ? 'Global Kill Switch active — unlock in top bar to run agents.'
              : 'Describe a coding goal, drop images/PDFs, or press Cmd/Ctrl+Enter to dispatch...'
          }
          disabled={bloccato}
          className="os-input w-full p-2.5 text-xs resize-none"
        />

        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center gap-1">
            <select
              value={ruolo}
              onChange={(e) => setRuolo(e.target.value)}
              className="os-input px-1.5 py-1 text-[11px]"
              title="Agent persona role"
            >
              {roles.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>

            <select
              value={modo}
              onChange={(e) => setModo(e.target.value as ConfirmMode)}
              className="os-input px-1.5 py-1 text-[11px]"
              title="Human-in-the-loop confirmation policy"
            >
              <option value="chiedi">Strict</option>
              <option value="comodo">Balanced</option>
              <option value="tutto">Autonomous</option>
            </select>

            {activeTabPath && (
              <button
                type="button"
                onClick={() => setComposerDraft(`${composerDraft ? composerDraft + ' ' : ''}@${activeTabPath} `)}
                className="os-btn-ghost p-1.5"
                title={`Mention active file @${activeTabPath}`}
              >
                <AtSign className="w-3.5 h-3.5" />
              </button>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => void handleUploadFiles(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="os-btn-ghost p-1.5"
              title="Attach images, PDFs, or text files"
            >
              <Paperclip className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => void toggleVoice()}
              className="os-btn-ghost p-1.5"
              style={{ color: recording ? 'var(--danger)' : undefined, borderColor: recording ? 'var(--danger)' : undefined }}
              title={recording ? 'Stop recording & transcribe' : 'Voice dictation'}
            >
              {recording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {activeRun && !activeRun.attivo && (
              <button
                type="button"
                onClick={() => void submitPrompt(true)}
                disabled={submitting || bloccato}
                className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
                title="Spawn parallel agent run"
              >
                <Play className="w-3 h-3" /> Parallel
              </button>
            )}
            <button
              type="button"
              onClick={() => void submitPrompt(false)}
              disabled={submitting || bloccato || (!composerDraft.trim() && attachments.length === 0)}
              className="os-btn-primary px-3 py-1 text-xs flex items-center gap-1.5"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {activeRun && !activeRun.attivo ? 'Continue' : 'Run'}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
