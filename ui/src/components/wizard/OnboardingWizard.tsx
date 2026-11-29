import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FolderOpen,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
  Rocket,
  Shield,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api, isTauri, pickNativeFolder } from '../../lib/api';
import { useHarnessStore } from '../../store/useHarnessStore';
import type { ConfirmMode, OsOverride, ThemeChoice, VerifyLevel } from '../../types';

const STEPS = [
  { id: 1, title: 'Welcome', subtitle: 'OS appearance & language' },
  { id: 2, title: 'License', subtitle: 'Terms & data boundaries' },
  { id: 3, title: 'Workspace', subtitle: 'Folders & local daemon' },
  { id: 4, title: 'Models', subtitle: 'Providers & secret vault' },
  { id: 5, title: 'Guardrails', subtitle: 'Safety & verification' },
  { id: 6, title: 'Install', subtitle: 'Provision & verify env' },
  { id: 7, title: 'Complete', subtitle: 'Launch coding harness' },
];

const MIT_LICENSE = `MIT License — Gemini Agent Cross-Platform Coding Harness

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.`;

export const OnboardingWizard: React.FC = () => {
  const {
    platformData,
    themeChoice,
    osOverride,
    language,
    reducedMotion,
    effectiveOs,
    setThemeChoice,
    setOsOverride,
    setLanguage,
    setReducedMotion,
    setScreen,
    bootstrap,
    notify,
  } = useHarnessStore();

  const os = effectiveOs();
  const isWindows = os === 'windows';
  const isMac = os === 'macos';
  const pinfo = platformData?.platform;
  const cfg = platformData?.config;

  const [step, setStep] = useState(1);

  // Step 2: License
  const [licenseAccepted, setLicenseAccepted] = useState(Boolean(platformData?.onboarding_completed));

  // Step 3: Workspace
  const [workspacePath, setWorkspacePath] = useState(cfg?.workspace || pinfo?.default_workspace || '');
  const [wsCheck, setWsCheck] = useState<{
    ok: boolean;
    resolved?: string;
    free_gb?: number | null;
    warnings?: string[];
    error?: string | null;
  } | null>(null);
  const [extraFolders, setExtraFolders] = useState<{ label: string; path: string }[]>(() =>
    Object.entries(cfg?.cartelle || {}).map(([label, path]) => ({ label, path }))
  );
  const [newFolderLabel, setNewFolderLabel] = useState('');
  const [newFolderPath, setNewFolderPath] = useState('');
  const [installAutostart, setInstallAutostart] = useState(false);

  // Step 4: Providers & Vault
  const [vaultBackend, setVaultBackend] = useState<'keyring' | 'infisical'>(
    platformData?.vault?.preferred === 'infisical' ? 'infisical' : 'keyring'
  );
  const [geminiKey, setGeminiKey] = useState('');
  const [primaryModel, setPrimaryModel] = useState(cfg?.model || 'gemini-3.5-flash-lite');
  const [fallbackModel, setFallbackModel] = useState(cfg?.fallback_model || 'gemini-3.6-flash');
  const [ollamaInfo, setOllamaInfo] = useState<{
    reachable: boolean;
    url: string;
    models: { name: string; size_gb: number; params: string }[];
  } | null>(null);
  const [ollamaModel, setOllamaModel] = useState(
    cfg?.provider?.find((p) => p.nome === 'ollama')?.modello || 'qwen3.5:4b'
  );
  const [showOptionalKeys, setShowOptionalKeys] = useState(false);
  const [groqKey, setGroqKey] = useState('');
  const [openrouterKey, setOpenrouterKey] = useState('');
  const [braveKey, setBraveKey] = useState('');
  const [testState, setTestState] = useState<{ testing: boolean; ok?: boolean; msg?: string }>({ testing: false });

  // Step 5: Guardrails
  const [confirmMode, setConfirmMode] = useState<ConfirmMode>(cfg?.modo_conferme || 'comodo');
  const [verifyLevel, setVerifyLevel] = useState<VerifyLevel>(cfg?.verifica?.predefinito || 'rigida');
  const [voiceEnabled, setVoiceEnabled] = useState(cfg?.capabilities?.voice ?? true);
  const [desktopEnabled, setDesktopEnabled] = useState(cfg?.capabilities?.desktop ?? false);

  // Step 6: Provisioning Progress
  const [installing, setInstalling] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [verifySteps, setVerifySteps] = useState<
    { id: string; label: string; status: 'pending' | 'running' | 'ok' | 'warn' | 'error'; detail: string }[]
  >([]);
  const [installLogs, setInstallLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [installFailed, setInstallFailed] = useState(false);

  // Step 7: Completion
  const [showTailscaleGuide, setShowTailscaleGuide] = useState(false);

  useEffect(() => {
    if (!workspacePath && (cfg?.workspace || pinfo?.default_workspace)) {
      setWorkspacePath(cfg?.workspace || pinfo?.default_workspace || '');
    }
  }, [cfg?.workspace, pinfo?.default_workspace, workspacePath]);

  const validateWs = async (target?: string) => {
    const val = target ?? workspacePath;
    if (!val.trim()) return;
    try {
      const res = await api.validateWorkspace(val);
      setWsCheck(res);
    } catch (e) {
      setWsCheck({ ok: false, error: e instanceof Error ? e.message : 'Validation failed' });
    }
  };

  useEffect(() => {
    if (step === 3 && workspacePath) {
      void validateWs(workspacePath);
    }
    if (step === 4) {
      void probeOllama();
    }
    if (step === 6 && !installing && verifySteps.length === 0) {
      void runProvisioning();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const probeOllama = async () => {
    try {
      const r = await api.probeOllama();
      setOllamaInfo(r);
      if (r.reachable && r.models.length > 0 && !r.models.some((m) => m.name === ollamaModel)) {
        setOllamaModel(r.models[0].name);
      }
    } catch {
      setOllamaInfo({ reachable: false, url: 'http://127.0.0.1:11434', models: [] });
    }
  };

  const testGemini = async () => {
    setTestState({ testing: true });
    try {
      const res = await api.testProvider({
        kind: 'gemini',
        api_key: geminiKey.trim() || undefined,
        use_stored: !geminiKey.trim(),
        secret_name: 'GEMINI_API_KEY',
        model: primaryModel,
      });
      setTestState({ testing: false, ok: res.ok, msg: res.message });
    } catch (e) {
      setTestState({ testing: false, ok: false, msg: e instanceof Error ? e.message : 'Test failed' });
    }
  };

  const handleBrowseWorkspace = async () => {
    const picked = await pickNativeFolder();
    if (picked) {
      setWorkspacePath(picked);
      await validateWs(picked);
    } else {
      notify('Enter an absolute path below (native folder dialog is active inside the Tauri desktop app).', 'info');
    }
  };

  const handleBrowseExtraFolder = async () => {
    const picked = await pickNativeFolder();
    if (picked) {
      setNewFolderPath(picked);
      if (!newFolderLabel) {
        const parts = picked.split(/[\\/]/).filter(Boolean);
        setNewFolderLabel(parts[parts.length - 1] || 'project');
      }
    }
  };

  const addExtraFolder = () => {
    if (!newFolderLabel.trim() || !newFolderPath.trim()) return;
    setExtraFolders((prev) => [...prev, { label: newFolderLabel.trim(), path: newFolderPath.trim() }]);
    setNewFolderLabel('');
    setNewFolderPath('');
  };

  const runProvisioning = async () => {
    setInstalling(true);
    setInstallFailed(false);
    setProgressPct(15);
    setVerifySteps([
      { id: 'save', label: 'Saving configuration & storing secrets in vault', status: 'running', detail: vaultBackend },
      { id: 'workspace', label: 'Workspace & protected audit storage', status: 'pending', detail: '' },
      { id: 'vault', label: 'Secret Vault verification', status: 'pending', detail: '' },
      { id: 'providers', label: 'LLM Providers & Fallback Chain', status: 'pending', detail: '' },
      { id: 'tooling', label: 'Git & Cross-Platform PTY Console', status: 'pending', detail: '' },
      { id: 'extras', label: 'Multimodal Voice, Telemetry & MCP Bridge', status: 'pending', detail: '' },
    ]);
    setInstallLogs(['[init] Starting cross-platform harness provisioning...']);

    try {
      const cartelle: Record<string, string> = {};
      for (const f of extraFolders) {
        cartelle[f.label] = f.path;
      }
      const saveRes = await api.saveSetup({
        workspace: workspacePath,
        cartelle,
        theme: themeChoice,
        os_override: osOverride,
        language,
        reduced_motion: reducedMotion,
        license_accepted: licenseAccepted,
        complete_onboarding: true,
        vault_backend: vaultBackend,
        model: primaryModel,
        fallback_model: fallbackModel,
        ollama_model: ollamaModel,
        modo_conferme: confirmMode,
        verifica_mode: verifyLevel,
        capabilities: { voice: voiceEnabled, desktop: desktopEnabled },
        install_autostart: installAutostart,
        secrets: {
          gemini: geminiKey.trim(),
          groq: groqKey.trim(),
          openrouter: openrouterKey.trim(),
          brave: braveKey.trim(),
        },
      });

      const secretLogs = Object.entries(saveRes.secrets || {}).map(
        ([k, v]) => `[vault] ${k}: ${v.ok ? 'OK' : 'WARN'} — ${v.message}`
      );
      if (saveRes.autostart) {
        secretLogs.push(`[daemon] ${saveRes.autostart.ok ? 'OK' : 'WARN'} — ${saveRes.autostart.message}`);
      }
      setInstallLogs((l) => [...l, '[ok] Configuration written (0 secrets in config.json).', ...secretLogs]);
      setProgressPct(52);

      const envRes = await api.verifyEnv();
      setVerifySteps([
        {
          id: 'save',
          label: 'Configuration & Secret Vault updated',
          status: 'ok',
          detail: `${vaultBackend === 'infisical' ? 'Infisical' : platformData?.vault?.keyring_label || 'OS Keyring'} active`,
        },
        ...envRes.steps,
      ]);
      setInstallLogs((l) => [...l, ...envRes.logs]);
      setProgressPct(100);
      setInstallFailed(!envRes.ok);
      setInstalling(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Provisioning failed';
      setVerifySteps((prev) =>
        prev.map((s) => (s.status === 'running' ? { ...s, status: 'error', detail: msg } : s))
      );
      setInstallLogs((l) => [...l, `[error] ${msg}`]);
      setInstallFailed(true);
      setInstalling(false);
    }
  };

  const finishWizard = async () => {
    await bootstrap();
    setScreen('dashboard');
  };

  const canProceed = () => {
    if (step === 2) return licenseAccepted;
    if (step === 3) return Boolean(workspacePath.trim()) && (wsCheck === null || wsCheck.ok);
    if (step === 6) return !installing && !installFailed;
    return true;
  };

  const handleNext = () => {
    if (step === 7) {
      void finishWizard();
      return;
    }
    if (step === 5) {
      setVerifySteps([]);
      setProgressPct(0);
    }
    setStep((s) => Math.min(7, s + 1));
  };

  const handleCancel = () => {
    if (platformData?.onboarding_completed) {
      setScreen('dashboard');
    } else {
      notify('Complete onboarding or click "Skip to Dashboard" once configured.', 'info');
    }
  };

  // OS-adaptive footer button order: Windows = [Back][Next][Cancel], macOS/Linux = [Cancel] ... [Back][Next]
  const backBtn = (
    <button
      type="button"
      onClick={() => {
        if (step === 6) setVerifySteps([]);
        setStep((s) => Math.max(1, s - 1));
      }}
      disabled={step === 1 || installing}
      className="os-btn-ghost px-3.5 py-1.5 flex items-center gap-1.5 text-xs disabled:opacity-40"
    >
      <ChevronLeft className="w-3.5 h-3.5" />
      Back
    </button>
  );

  const nextBtn = (
    <button
      type="button"
      onClick={handleNext}
      disabled={!canProceed()}
      className="os-btn-primary px-4 py-1.5 flex items-center gap-1.5 text-xs"
    >
      {step === 7 ? (
        <>
          <Rocket className="w-3.5 h-3.5" />
          Finish &amp; Launch
        </>
      ) : step === 5 ? (
        <>
          Install &amp; Verify
          <ChevronRight className="w-3.5 h-3.5" />
        </>
      ) : (
        <>
          {isMac ? 'Continue' : 'Next'}
          <ChevronRight className="w-3.5 h-3.5" />
        </>
      )}
    </button>
  );

  const cancelBtn = (
    <button type="button" onClick={handleCancel} className="os-btn-ghost px-3.5 py-1.5 text-xs">
      {platformData?.onboarding_completed ? 'Close' : 'Cancel'}
    </button>
  );

  return (
    <div
      className="h-full w-full flex items-center justify-center p-4 md:p-6 overflow-auto"
      style={{
        background:
          'radial-gradient(circle at 18% 12%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 45%), var(--bg-canvas)',
      }}
    >
      <div
        className="w-full max-w-[940px] h-[640px] max-h-[94vh] flex flex-col overflow-hidden shadow-2xl"
        style={{
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-lg)',
        }}
      >
        {/* OS-Adaptive Titlebar */}
        <div
          className="h-11 px-4 flex items-center justify-between shrink-0 select-none"
          style={{ background: 'var(--bg-chrome)', borderBottom: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3">
            {isMac && (
              <div className="flex items-center gap-2 mr-1" aria-hidden="true">
                <span className="w-3 h-3 rounded-full bg-[#ff5f57] inline-block" />
                <span className="w-3 h-3 rounded-full bg-[#febc2e] inline-block" />
                <span className="w-3 h-3 rounded-full bg-[#28c840] inline-block" />
              </div>
            )}
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span className="font-semibold text-xs tracking-tight">Gemini Agent Harness — Setup Wizard</span>
          </div>

          <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <span
              className="px-2 py-0.5 rounded-full border"
              style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
            >
              {pinfo?.os_name || os.toUpperCase()} · {os === 'macos' ? 'Aqua' : os === 'windows' ? 'Fluent' : 'GTK/Adwaita'}
            </span>
            {!isMac && (
              <div className="flex items-center gap-1 ml-2 opacity-70" aria-hidden="true">
                <span className="w-6 h-5 flex items-center justify-center rounded hover:bg-white/10">─</span>
                <span className="w-6 h-5 flex items-center justify-center rounded hover:bg-white/10">☐</span>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="w-6 h-5 flex items-center justify-center rounded hover:bg-red-500/80 hover:text-white"
                  title="Close wizard"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Main Body: Left Setup Progress Rail + Right Step Canvas */}
        <div className="flex-1 flex min-h-0">
          {/* Left Progress Rail */}
          <aside
            className="w-56 shrink-0 p-4 flex flex-col justify-between os-sidebar border-r"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-muted)' }}>
                Setup Progress
              </div>
              <ol className="space-y-1.5">
                {STEPS.map((s) => {
                  const done = s.id < step;
                  const active = s.id === step;
                  return (
                    <li
                      key={s.id}
                      onClick={() => {
                        if (s.id < step && !installing) setStep(s.id);
                      }}
                      className={`flex items-start gap-2.5 px-2.5 py-2 transition-colors ${
                        s.id < step && !installing ? 'cursor-pointer hover:bg-white/5' : ''
                      }`}
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        background: active ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'transparent',
                        border: active ? '1px solid color-mix(in srgb, var(--accent) 40%, transparent)' : '1px solid transparent',
                      }}
                    >
                      <span
                        className="w-5 h-5 mt-0.5 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0"
                        style={{
                          background: done ? 'var(--ok)' : active ? 'var(--accent)' : 'var(--bg-input)',
                          color: done || active ? '#fff' : 'var(--text-muted)',
                          border: done || active ? 'none' : '1px solid var(--border-subtle)',
                        }}
                      >
                        {done ? <Check className="w-3 h-3" /> : s.id}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-medium leading-tight">{s.title}</div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {s.subtitle}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="pt-3 border-t text-[11px] space-y-1" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
              <div className="flex justify-between">
                <span>Runtime:</span>
                <span style={{ color: 'var(--text-secondary)' }}>{isTauri() ? 'Tauri Desktop' : 'Web / PWA'}</span>
              </div>
              <div className="flex justify-between">
                <span>Arch:</span>
                <span style={{ color: 'var(--text-secondary)' }}>{pinfo?.arch || 'auto'}</span>
              </div>
              <div className="flex justify-between">
                <span>Shortcut Key:</span>
                <span style={{ color: 'var(--text-secondary)' }}>{os === 'macos' ? '⌘ Cmd' : 'Ctrl'}</span>
              </div>
            </div>
          </aside>

          {/* Right Step Content */}
          <main className="flex-1 p-6 overflow-y-auto flex flex-col">
            {/* STEP 1: WELCOME */}
            {step === 1 && (
              <div className="space-y-5">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight">Welcome to Gemini Agent Harness</h1>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    This wizard guides you through workspace boundaries, zero-plaintext secret storage, multi-provider AI setup, and safety guardrails.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {[
                    { icon: Layers, title: 'True Coding Harness', desc: 'Monaco editor, hunk diff review, interactive PTY console, and parallel sub-agents.' },
                    { icon: Cpu, title: 'Quota Resilient', desc: 'Google AI Studio primary with seamless fallback to local Ollama, Groq, or OpenRouter.' },
                    { icon: Shield, title: 'Verified & Guarded', desc: 'Deterministic anti-hallucination checks, HITL approvals, and global kill switch.' },
                  ].map((card) => (
                    <div key={card.title} className="os-panel p-3.5 space-y-1.5">
                      <card.icon className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                      <div className="font-medium text-xs">{card.title}</div>
                      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {card.desc}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="os-panel p-4 space-y-4">
                  <div className="flex items-center gap-2 font-medium text-xs">
                    <Monitor className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    Adaptive OS Theme &amp; Look-and-Feel
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[11px] mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        Color Theme
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['system', 'dark', 'light', 'high-contrast'] as ThemeChoice[]).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setThemeChoice(t)}
                            className="px-2.5 py-1.5 text-xs capitalize text-left border transition-colors"
                            style={{
                              borderRadius: 'var(--radius-sm)',
                              borderColor: themeChoice === t ? 'var(--accent)' : 'var(--border-subtle)',
                              background: themeChoice === t ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'var(--bg-input)',
                            }}
                          >
                            {t === 'high-contrast' ? 'High Contrast' : t}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        OS Chrome Adaptation (live preview)
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['auto', `Auto (${pinfo?.os_family || os})`],
                            ['macos', 'macOS Aqua'],
                            ['windows', 'Windows 11'],
                            ['linux', 'Linux GTK'],
                          ] as [OsOverride, string][]
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setOsOverride(val)}
                            className="px-2.5 py-1.5 text-xs text-left border transition-colors"
                            style={{
                              borderRadius: 'var(--radius-sm)',
                              borderColor: osOverride === val ? 'var(--accent)' : 'var(--border-subtle)',
                              background: osOverride === val ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'var(--bg-input)',
                            }}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>Language:</span>
                      {(['en', 'it'] as const).map((lng) => (
                        <button
                          key={lng}
                          type="button"
                          onClick={() => setLanguage(lng)}
                          className="px-2 py-0.5 text-[11px] uppercase border"
                          style={{
                            borderRadius: 'var(--radius-sm)',
                            borderColor: language === lng ? 'var(--accent)' : 'var(--border-subtle)',
                            background: language === lng ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'transparent',
                          }}
                        >
                          {lng === 'en' ? 'English' : 'Italiano'}
                        </button>
                      ))}
                    </div>
                    <label className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={reducedMotion}
                        onChange={(e) => setReducedMotion(e.target.checked)}
                      />
                      Reduced motion
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: LICENSE & PRIVACY */}
            {step === 2 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">License &amp; Data-Boundary Agreement</h2>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                    Review the open-source license and understand exactly what stays local versus what is sent to cloud AI providers.
                  </p>
                </div>

                <pre
                  className="p-3.5 text-[11px] font-mono leading-relaxed h-36 overflow-y-auto whitespace-pre-wrap"
                  style={{ background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)' }}
                >
                  {MIT_LICENSE}
                </pre>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="os-panel p-3.5 space-y-1.5">
                    <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--ok)' }}>
                      <CheckCircle2 className="w-4 h-4" /> Always Local
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      <li>API keys &amp; tokens (OS Keyring / Infisical only, in-memory)</li>
                      <li>Immutable audit log &amp; global kill switch</li>
                      <li>Credential folders (<code>.ssh</code>, <code>.env</code>, <code>.git</code>) stay blocked</li>
                      <li>Local Ollama inference never leaves your machine</li>
                    </ul>
                  </div>
                  <div className="os-panel p-3.5 space-y-1.5">
                    <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--warn)' }}>
                      <AlertTriangle className="w-4 h-4" /> Sent to Selected Cloud Provider
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      <li>Prompts, tool outputs, and files the agent reads</li>
                      <li>Optional image/PDF attachments (EXIF/GPS stripped first)</li>
                      <li>Optional voice audio &amp; screenshots when enabled</li>
                      <li>Google AI Studio free tier may use prompts to improve Google products</li>
                    </ul>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 p-3 os-panel cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={licenseAccepted}
                    onChange={(e) => setLicenseAccepted(e.target.checked)}
                  />
                  <span className="text-xs">
                    I accept the MIT License terms and understand how data is routed between my local machine and configured AI providers.
                  </span>
                </label>
              </div>
            )}

            {/* STEP 3: WORKSPACE & RUNTIME */}
            {step === 3 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">Workspace &amp; Local Runtime</h2>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                    Agents can only read and modify files inside your workspace and explicitly allowlisted project folders.
                  </p>
                </div>

                <div className="os-panel p-4 space-y-3">
                  <label className="block text-xs font-medium">Default Workspace Directory</label>
                  <div className="flex gap-2">
                    <input
                      value={workspacePath}
                      onChange={(e) => setWorkspacePath(e.target.value)}
                      onBlur={() => void validateWs()}
                      className="os-input flex-1 px-3 py-1.5 text-xs font-mono"
                      placeholder="/path/to/workspace"
                    />
                    <button type="button" onClick={() => void handleBrowseWorkspace()} className="os-btn-ghost px-3 py-1.5 text-xs flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5" /> Browse
                    </button>
                    <button type="button" onClick={() => void validateWs()} className="os-btn-ghost px-3 py-1.5 text-xs">
                      Verify
                    </button>
                  </div>

                  {wsCheck && (
                    <div
                      className="text-[11px] px-3 py-2 flex items-start gap-2"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        background: wsCheck.ok
                          ? 'color-mix(in srgb, var(--ok) 12%, transparent)'
                          : 'color-mix(in srgb, var(--danger) 14%, transparent)',
                        color: wsCheck.ok ? 'var(--ok)' : 'var(--danger)',
                      }}
                    >
                      {wsCheck.ok ? <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
                      <div>
                        {wsCheck.ok
                          ? `Valid workspace (${wsCheck.resolved})${wsCheck.free_gb != null ? ` · ${wsCheck.free_gb} GB free` : ''}`
                          : wsCheck.error}
                        {wsCheck.warnings?.map((w, i) => (
                          <div key={i} style={{ color: 'var(--warn)' }}>{w}</div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="text-[11px] flex items-center gap-2 pt-1" style={{ color: 'var(--text-muted)' }}>
                    <HardDrive className="w-3.5 h-3.5" />
                    App data &amp; audit storage: <code className="font-mono">{pinfo?.data_dir}</code>
                  </div>
                </div>

                <div className="os-panel p-4 space-y-2.5">
                  <div className="text-xs font-medium">Additional Allowlisted Project Folders (Optional)</div>
                  <div className="flex gap-2">
                    <input
                      value={newFolderLabel}
                      onChange={(e) => setNewFolderLabel(e.target.value)}
                      placeholder="Label (e.g. backend-api)"
                      className="os-input w-40 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      value={newFolderPath}
                      onChange={(e) => setNewFolderPath(e.target.value)}
                      placeholder="Absolute directory path"
                      className="os-input flex-1 px-2.5 py-1.5 text-xs font-mono"
                    />
                    {isTauri() && (
                      <button type="button" onClick={() => void handleBrowseExtraFolder()} className="os-btn-ghost px-2.5 py-1.5 text-xs">
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button type="button" onClick={addExtraFolder} className="os-btn-primary px-3 py-1.5 text-xs flex items-center gap-1">
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>

                  {extraFolders.length > 0 && (
                    <div className="space-y-1 max-h-24 overflow-y-auto pt-1">
                      {extraFolders.map((f, idx) => (
                        <div
                          key={`${f.label}-${idx}`}
                          className="flex items-center justify-between px-2.5 py-1.5 text-xs"
                          style={{ background: 'var(--bg-input)', borderRadius: 'var(--radius-sm)' }}
                        >
                          <div className="truncate">
                            <span className="font-medium">{f.label}</span>
                            <span className="ml-2 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{f.path}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExtraFolders((p) => p.filter((_, i) => i !== idx))}
                            className="p-1 opacity-70 hover:opacity-100"
                          >
                            <Trash2 className="w-3.5 h-3.5" style={{ color: 'var(--danger)' }} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2.5 p-3 os-panel cursor-pointer text-xs">
                  <input type="checkbox" checked={installAutostart} onChange={(e) => setInstallAutostart(e.target.checked)} />
                  <span>
                    Start local harness daemon automatically on login{' '}
                    <span style={{ color: 'var(--text-muted)' }}>
                      ({os === 'macos' ? 'macOS LaunchAgent' : os === 'windows' ? 'Windows Task Scheduler' : 'systemd --user'})
                    </span>
                  </span>
                </label>
              </div>
            )}

            {/* STEP 4: MODELS & SECRET VAULT */}
            {step === 4 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">Model Providers &amp; Secure Vault</h2>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                    API keys are never saved in config files. They live exclusively in your OS Keyring or Infisical Vault.
                  </p>
                </div>

                {/* Secret Vault Selector */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setVaultBackend('keyring')}
                    className="p-3 text-left border transition-colors"
                    style={{
                      borderRadius: 'var(--radius-md)',
                      borderColor: vaultBackend === 'keyring' ? 'var(--accent)' : 'var(--border-subtle)',
                      background: vaultBackend === 'keyring' ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'var(--bg-input)',
                    }}
                  >
                    <div className="flex items-center gap-2 font-medium text-xs">
                      <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      {platformData?.vault?.keyring_label || 'OS Native Keyring'}
                    </div>
                    <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                      Zero-setup local encrypted credential store (recommended for quick start).
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVaultBackend('infisical')}
                    className="p-3 text-left border transition-colors"
                    style={{
                      borderRadius: 'var(--radius-md)',
                      borderColor: vaultBackend === 'infisical' ? 'var(--accent)' : 'var(--border-subtle)',
                      background: vaultBackend === 'infisical' ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'var(--bg-input)',
                    }}
                  >
                    <div className="flex items-center justify-between font-medium text-xs">
                      <span className="flex items-center gap-2">
                        <Shield className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                        Infisical Vault
                      </span>
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded"
                        style={{
                          background: platformData?.vault?.infisical_available
                            ? 'color-mix(in srgb, var(--ok) 16%, transparent)'
                            : 'var(--bg-elevated)',
                          color: platformData?.vault?.infisical_available ? 'var(--ok)' : 'var(--text-muted)',
                        }}
                      >
                        {platformData?.vault?.infisical_available ? 'CLI Found' : 'CLI Not Found'}
                      </span>
                    </div>
                    <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                      Cloud-synced zero-disk secret injection via Infisical CLI.
                    </div>
                  </button>
                </div>

                {/* Primary Google AI Studio */}
                <div className="os-panel p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-xs">Primary Provider: Google AI Studio (Gemini)</span>
                    {platformData?.secrets_configured?.gemini && (
                      <span className="text-[11px]" style={{ color: 'var(--ok)' }}>✓ Key already in vault</span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={geminiKey}
                      onChange={(e) => setGeminiKey(e.target.value)}
                      placeholder={
                        platformData?.secrets_configured?.gemini
                          ? 'Leave blank to keep existing vault key, or paste new key'
                          : 'Paste GEMINI_API_KEY (from aistudio.google.com)'
                      }
                      className="os-input flex-1 px-3 py-1.5 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void testGemini()}
                      disabled={testState.testing}
                      className="os-btn-ghost px-3 py-1.5 text-xs flex items-center gap-1.5"
                    >
                      {testState.testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                      Test Key
                    </button>
                  </div>
                  {testState.msg && (
                    <div className="text-[11px]" style={{ color: testState.ok ? 'var(--ok)' : 'var(--danger)' }}>
                      {testState.msg}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Primary Model</label>
                      <input value={primaryModel} onChange={(e) => setPrimaryModel(e.target.value)} className="os-input w-full px-2.5 py-1 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>Daily-Quota Fallback Model</label>
                      <input value={fallbackModel} onChange={(e) => setFallbackModel(e.target.value)} className="os-input w-full px-2.5 py-1 text-xs font-mono" />
                    </div>
                  </div>
                </div>

                {/* Local Ollama Discovery */}
                <div className="os-panel p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="font-medium text-xs flex items-center gap-2">
                      Local Fallback: Ollama (100% Private, Zero Quota)
                      <span
                        className="text-[10px] px-2 py-0.5 rounded-full"
                        style={{
                          background: ollamaInfo?.reachable
                            ? 'color-mix(in srgb, var(--ok) 15%, transparent)'
                            : 'var(--bg-input)',
                          color: ollamaInfo?.reachable ? 'var(--ok)' : 'var(--text-muted)',
                        }}
                      >
                        {ollamaInfo?.reachable ? `Online (${ollamaInfo.models.length} models)` : 'Offline'}
                      </span>
                    </div>
                    <button type="button" onClick={() => void probeOllama()} className="os-btn-ghost px-2.5 py-1 text-[11px] flex items-center gap-1">
                      <RefreshCw className="w-3 h-3" /> Re-Probe
                    </button>
                  </div>
                  {ollamaInfo?.reachable && ollamaInfo.models.length > 0 ? (
                    <select
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      className="os-input w-full px-2.5 py-1.5 text-xs font-mono"
                    >
                      {ollamaInfo.models.map((m) => (
                        <option key={m.name} value={m.name}>
                          {m.name} ({m.size_gb} GB {m.params ? `· ${m.params}` : ''})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Ollama not detected on <code>127.0.0.1:11434</code>. Start Ollama anytime to automatically enable local fallback.
                    </div>
                  )}
                </div>

                {/* Optional Cloud Fallbacks */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowOptionalKeys((v) => !v)}
                    className="text-xs flex items-center gap-1.5"
                    style={{ color: 'var(--accent)' }}
                  >
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showOptionalKeys ? 'rotate-180' : ''}`} />
                    Optional Cloud Fallbacks &amp; Search Keys (Groq, OpenRouter, Brave Search)
                  </button>
                  {showOptionalKeys && (
                    <div className="grid grid-cols-3 gap-2.5 mt-2.5">
                      <input type="password" value={groqKey} onChange={(e) => setGroqKey(e.target.value)} placeholder="GROQ_API_KEY" className="os-input px-2.5 py-1.5 text-xs font-mono" />
                      <input type="password" value={openrouterKey} onChange={(e) => setOpenrouterKey(e.target.value)} placeholder="OPENROUTER_API_KEY" className="os-input px-2.5 py-1.5 text-xs font-mono" />
                      <input type="password" value={braveKey} onChange={(e) => setBraveKey(e.target.value)} placeholder="BRAVE_API_KEY" className="os-input px-2.5 py-1.5 text-xs font-mono" />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 5: SAFETY GUARDRAILS */}
            {step === 5 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">Safety Guardrails &amp; Verification</h2>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                    Set how aggressively the harness asks for Human-in-the-Loop approval. Hardcoded protections (<code>sudo</code>, <code>.ssh</code>, <code>.env</code>, <code>.git</code>, <code>git push</code>) always stay active.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {(
                    [
                      ['chiedi', 'Strict (Ask Always)', 'Confirm every shell command, overwrite, edit, delete, and MCP tool call.'],
                      ['comodo', 'Balanced (Recommended)', 'Auto-run safe read-only workspace commands; ask before edits, deletions & risky shell ops.'],
                      ['tutto', 'Autonomous', 'Auto-run workspace tasks while keeping hardcoded blocks and mandatory git push confirmation.'],
                    ] as [ConfirmMode, string, string][]
                  ).map(([val, title, desc]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setConfirmMode(val)}
                      className="p-3.5 text-left border transition-colors flex flex-col justify-between"
                      style={{
                        borderRadius: 'var(--radius-md)',
                        borderColor: confirmMode === val ? 'var(--accent)' : 'var(--border-subtle)',
                        background: confirmMode === val ? 'color-mix(in srgb, var(--accent) 13%, transparent)' : 'var(--bg-input)',
                      }}
                    >
                      <div className="font-semibold text-xs">{title}</div>
                      <p className="text-[11px] mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {desc}
                      </p>
                    </button>
                  ))}
                </div>

                <div className="os-panel p-4 space-y-2.5">
                  <div className="font-medium text-xs">Deterministic Anti-Hallucination Verifier</div>
                  <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Cross-checks every model claim against real tool executions and filesystem state (no extra LLM calls).
                  </p>
                  <div className="flex gap-2">
                    {(
                      [
                        ['rigida', 'Strict (Recommended for Flash-Lite & Local Models)'],
                        ['base', 'Basic (Files & Actions only)'],
                        ['nessuna', 'Off (Strongest frontier models)'],
                      ] as [VerifyLevel, string][]
                    ).map(([v, lbl]) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setVerifyLevel(v)}
                        className="px-3 py-1.5 text-xs border flex-1"
                        style={{
                          borderRadius: 'var(--radius-sm)',
                          borderColor: verifyLevel === v ? 'var(--accent)' : 'var(--border-subtle)',
                          background: verifyLevel === v ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'var(--bg-input)',
                        }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="os-panel p-4 space-y-2.5">
                  <div className="font-medium text-xs">Optional Capabilities</div>
                  <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                    <input type="checkbox" className="mt-0.5" checked={voiceEnabled} onChange={(e) => setVoiceEnabled(e.target.checked)} />
                    <span>
                      <strong>Voice Dictation &amp; Speech Read-Aloud</strong> — requires <code>ffmpeg</code> for microphone transcription.
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                    <input type="checkbox" className="mt-0.5" checked={desktopEnabled} onChange={(e) => setDesktopEnabled(e.target.checked)} />
                    <span>
                      <strong>Desktop Inspection &amp; UI Automation</strong> — uses {os === 'macos' ? 'macOS Screen Recording & Accessibility' : os === 'windows' ? 'Windows UI Automation' : 'Linux AT-SPI2 & X11/Portal'} (off by default).
                    </span>
                  </label>
                </div>
              </div>
            )}

            {/* STEP 6: PROVISIONING & PROGRESS */}
            {step === 6 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">
                    {installing ? 'Provisioning & Verifying Environment...' : installFailed ? 'Verification Needs Attention' : 'Environment Verified'}
                  </h2>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                    Writing zero-secret config, testing vault storage, and verifying Git and cross-platform PTY execution.
                  </p>
                </div>

                {/* Windows-Style Progress Bar */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-medium">
                    <span>{installing ? 'Running health checks...' : installFailed ? 'Paused on error' : 'All core checks complete'}</span>
                    <span>{progressPct}%</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-subtle)' }}>
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${progressPct}%`,
                        background: installFailed ? 'var(--danger)' : progressPct === 100 ? 'var(--ok)' : 'var(--accent)',
                      }}
                    />
                  </div>
                </div>

                {/* Check List */}
                <div className="os-panel p-3.5 space-y-2">
                  {verifySteps.map((s) => (
                    <div key={s.id} className="flex items-start gap-2.5 text-xs">
                      <span className="mt-0.5 shrink-0">
                        {s.status === 'running' && <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent)' }} />}
                        {s.status === 'ok' && <CheckCircle2 className="w-4 h-4" style={{ color: 'var(--ok)' }} />}
                        {s.status === 'warn' && <AlertTriangle className="w-4 h-4" style={{ color: 'var(--warn)' }} />}
                        {s.status === 'error' && <AlertTriangle className="w-4 h-4" style={{ color: 'var(--danger)' }} />}
                        {s.status === 'pending' && <span className="w-4 h-4 rounded-full border inline-block" style={{ borderColor: 'var(--border-strong)' }} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{s.label}</div>
                        {s.detail && (
                          <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                            {s.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setShowLogs((v) => !v)}
                    className="text-xs flex items-center gap-1"
                    style={{ color: 'var(--accent)' }}
                  >
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showLogs ? 'rotate-180' : ''}`} />
                    {showLogs ? 'Hide Detailed Log' : 'Show Detailed Log'}
                  </button>
                  {installFailed && (
                    <button type="button" onClick={() => void runProvisioning()} className="os-btn-ghost px-3 py-1 text-xs flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5" /> Retry Verification
                    </button>
                  )}
                </div>

                {showLogs && (
                  <pre
                    className="p-3 text-[11px] font-mono max-h-32 overflow-y-auto whitespace-pre-wrap"
                    style={{ background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)' }}
                  >
                    {installLogs.join('\n')}
                  </pre>
                )}
              </div>
            )}

            {/* STEP 7: COMPLETION */}
            {step === 7 && (
              <div className="space-y-5 my-auto">
                <div className="flex items-center gap-3">
                  <div
                    className="w-11 h-11 rounded-full flex items-center justify-center"
                    style={{ background: 'color-mix(in srgb, var(--ok) 18%, transparent)', color: 'var(--ok)' }}
                  >
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-xl font-semibold">Setup Complete</h2>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Your cross-platform agent-coding harness is configured and ready to launch.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="os-panel p-3.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Workspace</div>
                    <div className="font-mono text-xs mt-1 truncate">{workspacePath}</div>
                  </div>
                  <div className="os-panel p-3.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Primary Model / Vault</div>
                    <div className="font-mono text-xs mt-1 truncate">{primaryModel} · {vaultBackend}</div>
                  </div>
                  <div className="os-panel p-3.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Safety Policy</div>
                    <div className="text-xs mt-1 capitalize">{confirmMode} · Verifier: {verifyLevel}</div>
                  </div>
                  <div className="os-panel p-3.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Adaptive Theme</div>
                    <div className="text-xs mt-1 capitalize">{os} chrome · {themeChoice}</div>
                  </div>
                </div>

                <div className="os-panel p-3.5 space-y-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowTailscaleGuide((v) => !v)}
                    className="font-medium flex items-center gap-1.5"
                    style={{ color: 'var(--accent)' }}
                  >
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showTailscaleGuide ? 'rotate-180' : ''}`} />
                    Optional: Mobile Companion Access via Tailscale
                  </button>
                  {showTailscaleGuide && (
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      Keep the server bound strictly to <code>127.0.0.1:8765</code> and run{' '}
                      <code>tailscale serve --bg 8765</code> to approve commands and monitor runs from your phone over private HTTPS.
                    </p>
                  )}
                </div>
              </div>
            )}
          </main>
        </div>

        {/* OS-Adaptive Footer Bar */}
        <footer
          className="h-14 px-5 flex items-center justify-between shrink-0"
          style={{ background: 'var(--bg-chrome)', borderTop: '1px solid var(--border-subtle)' }}
        >
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Step {step} of {STEPS.length} · You can re-run this wizard anytime from the Dashboard.
          </div>

          <div className="flex items-center gap-2">
            {isWindows ? (
              <>
                {backBtn}
                {nextBtn}
                {cancelBtn}
              </>
            ) : (
              <>
                {cancelBtn}
                {backBtn}
                {nextBtn}
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
};
