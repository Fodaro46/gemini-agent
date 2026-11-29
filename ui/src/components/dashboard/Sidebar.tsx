import React, { useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  Folder,
  GitBranch,
  GitCommitHorizontal,
  Lock,
  Plug,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useHarnessStore } from '../../store/useHarnessStore';
import type { FileTreeNode } from '../../types';

const TreeRow: React.FC<{ node: FileTreeNode; depth: number; filter: string }> = ({ node, depth, filter }) => {
  const { openFile, activeTabPath } = useHarnessStore();
  const [open, setOpen] = useState(depth < 1);

  if (filter) {
    const matchesSelf = node.path.toLowerCase().includes(filter);
    const hasMatchingChild =
      node.type === 'dir' && JSON.stringify(node.children || []).toLowerCase().includes(filter);
    if (!matchesSelf && !hasMatchingChild) return null;
  }

  const isSelected = activeTabPath === node.path;

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          if (node.type === 'dir') {
            if (!node.protected) setOpen((v) => !v);
          } else if (!node.protected) {
            void openFile(node.path);
          }
        }}
        className="w-full flex items-center gap-1.5 py-1 pr-2 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
        style={{
          paddingLeft: `${8 + depth * 12}px`,
          background: isSelected ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : undefined,
          color: node.protected ? 'var(--text-muted)' : 'var(--text-primary)',
          opacity: node.protected ? 0.65 : 1,
        }}
        title={node.protected ? 'Protected credential/system path (blocked from agent)' : node.path}
      >
        {node.type === 'dir' ? (
          <>
            {open ? <ChevronDown className="w-3 h-3 shrink-0" /> : <ChevronRight className="w-3 h-3 shrink-0" />}
            <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
          </>
        ) : (
          <>
            <span className="w-3 shrink-0" />
            <FileCode2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
          </>
        )}
        <span className="truncate flex-1 font-mono text-[11.5px]">{node.name}</span>
        {node.protected && <Lock className="w-3 h-3 shrink-0" style={{ color: 'var(--warn)' }} />}
        {node.git && (
          <span
            className="text-[10px] font-mono font-semibold px-1 rounded"
            style={{
              color: node.git.includes('?') ? 'var(--ok)' : node.git.includes('D') ? 'var(--danger)' : 'var(--warn)',
            }}
          >
            {node.git}
          </span>
        )}
      </button>

      {node.type === 'dir' && (open || Boolean(filter)) && node.children?.map((child) => (
        <TreeRow key={child.path} node={child} depth={depth + 1} filter={filter} />
      ))}
    </div>
  );
};

export const Sidebar: React.FC = () => {
  const {
    tree,
    git,
    cartella,
    snippets,
    mcp,
    openFile,
    refreshWorkspace,
    refreshSidebarExtras,
    appendComposerDraft,
    notify,
  } = useHarnessStore();

  const [fileFilter, setFileFilter] = useState('');
  const [commitMsg, setCommitMsg] = useState('');
  const [newSnipTitle, setNewSnipTitle] = useState('');
  const [newSnipCode, setNewSnipCode] = useState('');
  const [showNewSnip, setShowNewSnip] = useState(false);

  // MCP form
  const [mcpName, setMcpName] = useState('');
  const [mcpCmd, setMcpCmd] = useState('');
  const [mcpTools, setMcpTools] = useState('');

  const handleStage = async (path: string, unstage: boolean) => {
    try {
      await api.gitStage(path, unstage, cartella);
      await refreshWorkspace();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Git stage failed', 'error');
    }
  };

  const handleCommit = async () => {
    if (!commitMsg.trim()) return;
    try {
      const res = await api.gitCommit(commitMsg.trim(), cartella);
      if (res.ok) {
        setCommitMsg('');
        notify('Committed successfully', 'ok');
        await refreshWorkspace();
      } else {
        notify(res.output || 'Commit failed', 'error');
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Commit failed', 'error');
    }
  };

  const handleAddSnippet = async () => {
    if (!newSnipTitle.trim() || !newSnipCode.trim()) return;
    try {
      await api.createSnippet({ title: newSnipTitle.trim(), content: newSnipCode, language: 'plaintext', source: 'user' });
      setNewSnipTitle('');
      setNewSnipCode('');
      setShowNewSnip(false);
      await refreshSidebarExtras();
      notify('Snippet saved', 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to save snippet', 'error');
    }
  };

  const handleSaveMcp = async (nextActive: boolean, nextServers: Record<string, { comando: string[]; strumenti: string[] }>) => {
    try {
      await api.updateMcp(nextActive, nextServers);
      await refreshSidebarExtras();
      notify('MCP configuration updated', 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'MCP update failed', 'error');
    }
  };

  const addMcpServer = async () => {
    if (!mcpName.trim() || !mcpCmd.trim()) return;
    const servers = {
      ...(mcp?.servers || {}),
      [mcpName.trim()]: {
        comando: mcpCmd.trim().split(/\s+/),
        strumenti: mcpTools.split(',').map((s) => s.trim()).filter(Boolean),
      },
    };
    await handleSaveMcp(true, servers);
    setMcpName('');
    setMcpCmd('');
    setMcpTools('');
  };

  return (
    <aside className="w-64 shrink-0 flex flex-col os-sidebar border-r min-h-0" style={{ borderColor: 'var(--border-subtle)' }}>
      <Tabs.Root defaultValue="files" className="flex flex-col flex-1 min-h-0">
        <Tabs.List className="grid grid-cols-4 border-b shrink-0 text-[11px]" style={{ borderColor: 'var(--border-subtle)' }}>
          {[
            ['files', 'Files', FileCode2],
            ['git', 'Git', GitBranch],
            ['snippets', 'Snippets', Bookmark],
            ['mcp', 'MCP', Plug],
          ].map(([val, lbl, Icon]) => (
            <Tabs.Trigger
              key={val as string}
              value={val as string}
              className="py-2 flex flex-col items-center gap-0.5 border-b-2 border-transparent data-[state=active]:border-[var(--accent)] data-[state=active]:text-[var(--text-primary)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{lbl as string}</span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {/* FILES TAB */}
        <Tabs.Content value="files" className="flex-1 flex flex-col min-h-0">
          <div className="p-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
            <input
              value={fileFilter}
              onChange={(e) => setFileFilter(e.target.value)}
              placeholder="Filter files..."
              className="os-input w-full px-2.5 py-1 text-xs"
            />
          </div>
          <div className="flex-1 overflow-y-auto py-1">
            {tree.length === 0 ? (
              <div className="p-4 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
                Workspace is empty.
              </div>
            ) : (
              tree.map((node) => <TreeRow key={node.path} node={node} depth={0} filter={fileFilter.trim().toLowerCase()} />)
            )}
          </div>
        </Tabs.Content>

        {/* GIT TAB */}
        <Tabs.Content value="git" className="flex-1 overflow-y-auto p-2.5 space-y-3 min-h-0">
          {!git?.is_repo ? (
            <div className="text-xs p-2" style={{ color: 'var(--text-muted)' }}>
              Active workspace is not a Git repository.
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold flex justify-between">
                  <span>Changes ({git.files.length})</span>
                  <button
                    type="button"
                    onClick={() =>
                      appendComposerDraft('Inspect the current `git diff` and propose a concise commit message.')
                    }
                    className="text-[10px]"
                    style={{ color: 'var(--accent)' }}
                  >
                    Draft msg w/ Agent
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  placeholder="Commit message..."
                  className="os-input w-full p-2 text-xs resize-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCommit()}
                  disabled={!commitMsg.trim()}
                  className="os-btn-primary w-full py-1.5 text-xs flex items-center justify-center gap-1.5"
                >
                  <GitCommitHorizontal className="w-3.5 h-3.5" /> Commit Staged
                </button>
              </div>

              <div className="space-y-1">
                {git.files.map((f) => (
                  <div
                    key={f.path}
                    className="flex items-center justify-between gap-1 px-2 py-1 text-xs"
                    style={{ background: 'var(--bg-input)', borderRadius: 'var(--radius-sm)' }}
                  >
                    <button
                      type="button"
                      onClick={() => void openFile(f.path, true)}
                      className="truncate font-mono text-[11px] text-left flex-1 hover:underline"
                      title="Open diff in editor"
                    >
                      {f.path}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStage(f.path, f.staged)}
                      className="text-[10px] px-1.5 py-0.5 border shrink-0"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        borderColor: f.staged ? 'var(--ok)' : 'var(--border-subtle)',
                        color: f.staged ? 'var(--ok)' : 'var(--text-secondary)',
                      }}
                    >
                      {f.staged ? 'Staged' : 'Stage'}
                    </button>
                  </div>
                ))}
              </div>

              {git.commits.length > 0 && (
                <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Recent Commits
                  </div>
                  {git.commits.slice(0, 6).map((c) => (
                    <div key={c.hash} className="text-[11px] leading-snug">
                      <span className="font-mono mr-1.5" style={{ color: 'var(--accent)' }}>{c.hash}</span>
                      <span>{c.subject}</span>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {c.author} · {c.when}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </Tabs.Content>

        {/* SNIPPETS & ARTIFACTS TAB */}
        <Tabs.Content value="snippets" className="flex-1 overflow-y-auto p-2.5 space-y-2.5 min-h-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold">Agent Snippets</span>
            <button type="button" onClick={() => setShowNewSnip((v) => !v)} className="os-btn-ghost px-2 py-0.5 text-[11px] flex items-center gap-1">
              <Plus className="w-3 h-3" /> New
            </button>
          </div>

          {showNewSnip && (
            <div className="os-panel p-2.5 space-y-2">
              <input
                value={newSnipTitle}
                onChange={(e) => setNewSnipTitle(e.target.value)}
                placeholder="Snippet title"
                className="os-input w-full px-2 py-1 text-xs"
              />
              <textarea
                rows={4}
                value={newSnipCode}
                onChange={(e) => setNewSnipCode(e.target.value)}
                placeholder="Code or prompt artifact..."
                className="os-input w-full p-2 text-xs font-mono"
              />
              <button type="button" onClick={() => void handleAddSnippet()} className="os-btn-primary w-full py-1 text-xs">
                Save Snippet
              </button>
            </div>
          )}

          {snippets.length === 0 ? (
            <div className="text-xs p-2" style={{ color: 'var(--text-muted)' }}>
              Save code selections from the editor or reusable agent instructions here.
            </div>
          ) : (
            snippets.map((s) => (
              <div key={s.id} className="os-panel p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-medium text-xs truncate">{s.title}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(s.content);
                        notify('Copied snippet', 'ok');
                      }}
                      className="p-1 hover:bg-[var(--bg-hover)] rounded"
                      title="Copy"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => appendComposerDraft(`Reference snippet "${s.title}":\n\`\`\`${s.language}\n${s.content}\n\`\`\``)}
                      className="p-1 hover:bg-[var(--bg-hover)] rounded"
                      title="Insert into Agent Prompt"
                    >
                      <Send className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteSnippet(s.id);
                        await refreshSidebarExtras();
                      }}
                      className="p-1 hover:bg-[var(--bg-hover)] rounded"
                      title="Delete"
                    >
                      <Trash2 className="w-3 h-3" style={{ color: 'var(--danger)' }} />
                    </button>
                  </div>
                </div>
                <pre className="text-[10.5px] font-mono max-h-20 overflow-hidden whitespace-pre-wrap opacity-80">
                  {s.content}
                </pre>
              </div>
            ))
          )}
        </Tabs.Content>

        {/* MCP TAB */}
        <Tabs.Content value="mcp" className="flex-1 overflow-y-auto p-2.5 space-y-3 min-h-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold">MCP Servers (Allowlisted)</span>
            <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(mcp?.active)}
                onChange={(e) => void handleSaveMcp(e.target.checked, mcp?.servers || {})}
              />
              Active
            </label>
          </div>

          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Servers spawn with zero secrets in env. Every tool call requires user confirmation and outputs are treated strictly as untrusted data.
          </p>

          {Object.entries(mcp?.servers || {}).map(([name, spec]) => (
            <div key={name} className="os-panel p-2.5 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold">{name}</span>
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...(mcp?.servers || {}) };
                    delete next[name];
                    void handleSaveMcp(Boolean(mcp?.active), next);
                  }}
                  className="p-1"
                >
                  <Trash2 className="w-3 h-3" style={{ color: 'var(--danger)' }} />
                </button>
              </div>
              <div className="font-mono text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                {spec.comando.join(' ')}
              </div>
              <div className="text-[10.5px]" style={{ color: 'var(--accent)' }}>
                Allowed: {spec.strumenti.join(', ') || 'none'}
              </div>
            </div>
          ))}

          <div className="os-panel p-2.5 space-y-1.5">
            <div className="text-[11px] font-medium">Add Stdio MCP Server</div>
            <input value={mcpName} onChange={(e) => setMcpName(e.target.value)} placeholder="Server name (e.g. docs)" className="os-input w-full px-2 py-1 text-xs" />
            <input value={mcpCmd} onChange={(e) => setMcpCmd(e.target.value)} placeholder="Command (e.g. python3 /path/srv.py)" className="os-input w-full px-2 py-1 text-xs font-mono" />
            <input value={mcpTools} onChange={(e) => setMcpTools(e.target.value)} placeholder="Allowed tools (comma-separated)" className="os-input w-full px-2 py-1 text-xs" />
            <button type="button" onClick={() => void addMcpServer()} className="os-btn-primary w-full py-1 text-xs">
              Register &amp; Connect
            </button>
          </div>
        </Tabs.Content>
      </Tabs.Root>
    </aside>
  );
};
