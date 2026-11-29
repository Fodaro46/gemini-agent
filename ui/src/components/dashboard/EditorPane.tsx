import React, { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';
import { DiffEditor, Editor, loader } from '@monaco-editor/react';
import {
  BookmarkPlus,
  Bug,
  Code2,
  Eye,
  FileDiff,
  FlaskConical,
  Lock,
  RotateCcw,
  Save,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useHarnessStore } from '../../store/useHarnessStore';

// Bundle Monaco locally (zero external CDN requests, strict CSP compliant)
loader.config({ monaco });

function languageFromPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    py: 'python',
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    json: 'json',
    md: 'markdown',
    html: 'html',
    css: 'css',
    rs: 'rust',
    sh: 'shell',
    yaml: 'yaml',
    yml: 'yaml',
    toml: 'ini',
    sql: 'sql',
    xml: 'xml',
    svg: 'xml',
  };
  return map[ext] || 'plaintext';
}

export const EditorPane: React.FC = () => {
  const {
    tabs,
    activeTabPath,
    themeChoice,
    platformData,
    openFile,
    updateTabContent,
    toggleTabDiff,
    toggleTabPreview,
    saveActiveTab,
    closeTab,
    appendComposerDraft,
    refreshSidebarExtras,
    notify,
  } = useHarnessStore();

  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const activeTab = tabs.find((t) => t.path === activeTabPath) || null;

  const isLight =
    themeChoice === 'light' ||
    (themeChoice === 'system' &&
      (platformData?.platform.system_color_scheme === 'light' ||
        (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches)));
  const monacoTheme = themeChoice === 'high-contrast' ? 'hc-black' : isLight ? 'vs' : 'vs-dark';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveActiveTab();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveActiveTab]);

  const getSelectedOrWhole = (): { label: string; text: string } => {
    if (!activeTab) return { label: '', text: '' };
    const ed = editorRef.current;
    if (ed) {
      const sel = ed.getSelection();
      if (sel && !sel.isEmpty()) {
        const chunk = ed.getModel()?.getValueInRange(sel) || '';
        if (chunk.trim()) {
          return {
            label: `${activeTab.path} (lines ${sel.startLineNumber}-${sel.endLineNumber})`,
            text: chunk,
          };
        }
      }
    }
    return { label: activeTab.path, text: activeTab.content.slice(0, 6000) };
  };

  const sendQuickAction = (verb: string, instruction: string) => {
    if (!activeTab) return;
    const { label, text } = getSelectedOrWhole();
    const lang = languageFromPath(activeTab.path);
    appendComposerDraft(
      `${instruction} in \`${label}\`:\n\`\`\`${lang}\n${text}\n\`\`\``
    );
    notify(`Loaded "${verb}" prompt into Agent Composer`, 'info');
  };

  const saveAsSnippet = async () => {
    if (!activeTab) return;
    const { label, text } = getSelectedOrWhole();
    try {
      await api.createSnippet({
        title: label,
        content: text,
        language: languageFromPath(activeTab.path),
        source: 'editor',
      });
      await refreshSidebarExtras();
      notify(`Saved "${label}" to Snippets`, 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to save snippet', 'error');
    }
  };

  if (!activeTab) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center" style={{ background: 'var(--bg-canvas)' }}>
        <div
          className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3"
          style={{ background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--accent)' }}
        >
          <Code2 className="w-6 h-6" />
        </div>
        <h2 className="text-sm font-semibold">Agent-Coding Workspace</h2>
        <p className="text-xs mt-1 max-w-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Open any file from the sidebar or press <kbd className="font-mono px-1.5 py-0.5 rounded bg-white/10">⌘/Ctrl+K</kbd> to inspect code, review Git diffs hunk-by-hunk, or dispatch multi-agent coding tasks.
        </p>
        <div className="flex flex-wrap gap-2 mt-4 justify-center">
          {['README.md', 'config.json', 'agent.py'].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => void openFile(sample)}
              className="os-btn-ghost px-3 py-1.5 text-xs font-mono"
            >
              Open {sample}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const isDirty = activeTab.content !== activeTab.savedContent;
  const hasGitDiff = activeTab.content !== activeTab.original;
  const lang = languageFromPath(activeTab.path);

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0" style={{ background: 'var(--bg-canvas)' }}>
      {/* File Tabs Bar */}
      <div
        className="flex items-center overflow-x-auto border-b shrink-0"
        style={{ background: 'var(--bg-chrome)', borderColor: 'var(--border-subtle)' }}
      >
        {tabs.map((tab) => {
          const active = tab.path === activeTab.path;
          const dirty = tab.content !== tab.savedContent;
          return (
            <div
              key={tab.path}
              onClick={() => void openFile(tab.path)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs border-r cursor-pointer shrink-0 select-none"
              style={{
                borderColor: 'var(--border-subtle)',
                background: active ? 'var(--bg-canvas)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                borderTop: active ? '2px solid var(--accent)' : '2px solid transparent',
              }}
            >
              {tab.readonly && <Lock className="w-3 h-3" style={{ color: 'var(--warn)' }} />}
              <span className="font-mono text-[11.5px]">{tab.path.split('/').pop()}</span>
              {dirty && <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--accent)' }} />}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.path);
                }}
                className="p-0.5 rounded hover:bg-[var(--bg-hover)]"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Contextual AI Coding & Diff Toolbar */}
      <div
        className="px-3 py-1.5 flex items-center justify-between gap-2 border-b shrink-0 flex-wrap"
        style={{ background: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-1.5 text-[11px] min-w-0">
          <span className="font-mono truncate" style={{ color: 'var(--text-secondary)' }}>
            {activeTab.path}
          </span>
          {activeTab.readonly && (
            <span className="px-1.5 py-0.5 rounded text-[10px]" style={{ background: 'color-mix(in srgb, var(--warn) 18%, transparent)', color: 'var(--warn)' }}>
              Protected Read-Only
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* AI Quick Coding Actions */}
          <button
            type="button"
            onClick={() => sendQuickAction('Explain', 'Explain clearly how this code works and flag any subtle edge cases')}
            className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
            title="Send file/selection to Agent to explain"
          >
            <Sparkles className="w-3 h-3" style={{ color: 'var(--accent)' }} /> Explain
          </button>
          <button
            type="button"
            onClick={() => sendQuickAction('Refactor', 'Propose a minimal, clean refactor improving clarity and safety')}
            className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
          >
            <Wand2 className="w-3 h-3" /> Refactor
          </button>
          <button
            type="button"
            onClick={() => sendQuickAction('Tests', 'Write comprehensive deterministic unit tests covering this code and run them')}
            className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
          >
            <FlaskConical className="w-3 h-3" /> Tests
          </button>
          <button
            type="button"
            onClick={() => sendQuickAction('Fix', 'Audit for bugs, security risks, or cross-platform issues and fix them')}
            className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
          >
            <Bug className="w-3 h-3" /> Audit/Fix
          </button>
          <button
            type="button"
            onClick={() => void saveAsSnippet()}
            className="os-btn-ghost p-1"
            title="Save selection/file to Snippets sidebar"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px mx-0.5" style={{ background: 'var(--border-subtle)' }} />

          <button
            type="button"
            onClick={() => toggleTabDiff(activeTab.path)}
            className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
            style={{
              borderColor: activeTab.diffMode ? 'var(--accent)' : undefined,
              color: activeTab.diffMode ? 'var(--accent)' : undefined,
            }}
            title="Toggle side-by-side Git diff against HEAD"
          >
            <FileDiff className="w-3 h-3" /> Diff
          </button>

          {(lang === 'markdown' || lang === 'html') && (
            <button
              type="button"
              onClick={() => toggleTabPreview(activeTab.path)}
              className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
              style={{
                borderColor: activeTab.previewMode ? 'var(--accent)' : undefined,
                color: activeTab.previewMode ? 'var(--accent)' : undefined,
              }}
            >
              <Eye className="w-3 h-3" /> Preview
            </button>
          )}

          {hasGitDiff && !activeTab.readonly && (
            <button
              type="button"
              onClick={() => updateTabContent(activeTab.path, activeTab.original)}
              className="os-btn-ghost px-2 py-1 text-[11px] flex items-center gap-1"
              title="Revert buffer to Git HEAD"
            >
              <RotateCcw className="w-3 h-3" /> Revert
            </button>
          )}

          {!activeTab.readonly && (
            <button
              type="button"
              onClick={() => void saveActiveTab(activeTab.path)}
              disabled={!isDirty}
              className="os-btn-primary px-2.5 py-1 text-[11px] flex items-center gap-1"
            >
              <Save className="w-3 h-3" /> Save
            </button>
          )}
        </div>
      </div>

      {/* Main Editor / Diff / Live Preview Canvas */}
      <div className="flex-1 min-h-0 relative">
        {activeTab.previewMode ? (
          lang === 'html' ? (
            <iframe
              title={`Preview ${activeTab.path}`}
              sandbox=""
              srcDoc={activeTab.content}
              className="w-full h-full bg-white"
            />
          ) : (
            <div className="h-full overflow-y-auto p-6 max-w-3xl mx-auto whitespace-pre-wrap leading-relaxed text-xs font-sans">
              {activeTab.content}
            </div>
          )
        ) : activeTab.diffMode ? (
          <DiffEditor
            height="100%"
            theme={monacoTheme}
            language={lang}
            original={activeTab.original}
            modified={activeTab.content}
            options={{
              readOnly: activeTab.readonly,
              renderSideBySide: true,
              minimap: { enabled: false },
              fontSize: 12.5,
              fontFamily: 'var(--font-mono)',
              automaticLayout: true,
            }}
            onMount={(diffEd) => {
              const mod = diffEd.getModifiedEditor();
              mod.onDidChangeModelContent(() => {
                updateTabContent(activeTab.path, mod.getValue());
              });
            }}
          />
        ) : (
          <Editor
            height="100%"
            theme={monacoTheme}
            language={lang}
            path={activeTab.path}
            value={activeTab.content}
            onChange={(val) => {
              if (val !== undefined && !activeTab.readonly) {
                updateTabContent(activeTab.path, val);
              }
            }}
            onMount={(ed) => {
              editorRef.current = ed;
            }}
            options={{
              readOnly: activeTab.readonly,
              minimap: { enabled: false },
              fontSize: 12.5,
              fontFamily: 'var(--font-mono)',
              smoothScrolling: true,
              cursorBlinking: 'smooth',
              wordWrap: 'off',
              automaticLayout: true,
              padding: { top: 10 },
            }}
          />
        )}
      </div>
    </div>
  );
};
