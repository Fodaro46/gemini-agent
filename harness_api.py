"""Harness v2 REST & WebSocket API for the Cross-Platform Onboarding Wizard & Coding Dashboard.

Mounts cleanly onto the existing Flask app in web.py while keeping 100% compatibility
with all v1 endpoints (/api/stato, /api/nuovo, /api/continua, /api/conferma, etc.).
"""
from __future__ import annotations

import difflib
import json
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

from flask import Blueprint, jsonify, request

import audit
import llm
import mcp_client
import platform_layer as pal
import tools
from usage import USO

SNIPPETS_FILE = "snippets.json"
MAX_EDITOR_BYTES = 500_000


def _is_direct_local() -> bool:
    """True only for direct loopback requests (not proxied through Tailscale or a reverse proxy)."""
    if request.headers.get("X-Forwarded-For") or request.headers.get("Tailscale-User-Login"):
        return False
    return request.remote_addr in ("127.0.0.1", "::1", None)


def _snippets_path() -> Path:
    d = audit.DATI
    d.mkdir(parents=True, exist_ok=True)
    return d / SNIPPETS_FILE


def _load_snippets() -> list[dict]:
    p = _snippets_path()
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def _save_snippets(items: list[dict]) -> None:
    p = _snippets_path()
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, p)


def _git_status_map(base: Path) -> dict[str, str]:
    """Return relative-path -> git porcelain status code (M, A, D, ??, etc.) if inside a git repo."""
    if not (base / ".git").exists():
        return {}
    try:
        r = subprocess.run(
            ["git", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-uall"],
            cwd=str(base), capture_output=True, text=True, timeout=10,
            env={"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": str(Path.home()), "LANG": "C.UTF-8"},
        )
        if r.returncode != 0:
            return {}
        out: dict[str, str] = {}
        for line in r.stdout.splitlines():
            if len(line) < 4:
                continue
            code = line[:2].strip() or "M"
            rel = line[3:].strip().strip('"')
            if " -> " in rel:
                rel = rel.split(" -> ", 1)[1]
            out[rel] = code
        return out
    except Exception:
        return {}


def _git_run(base: Path, args: list[str], timeout: int = 20) -> tuple[int, str, str]:
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": str(Path.home()), "LANG": "C.UTF-8"}
    r = subprocess.run(
        ["git", "-c", "core.fsmonitor=false", *args],
        cwd=str(base), capture_output=True, text=True, errors="replace", timeout=timeout, env=env,
    )
    return r.returncode, r.stdout, r.stderr


def _build_tree(base: Path, max_depth: int = 4, max_entries: int = 500) -> list[dict]:
    """Build a safe hierarchical file tree for the left sidebar."""
    skip_dirs = {"node_modules", ".venv", "venv", "__pycache__", ".git", "site-packages", "target", "dist", "build", ".next"}
    git_map = _git_status_map(base)
    count = [0]

    def walk(cur: Path, depth: int) -> list[dict]:
        if depth > max_depth or count[0] >= max_entries:
            return []
        try:
            entries = sorted(cur.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
        except OSError:
            return []
        nodes = []
        for item in entries:
            if count[0] >= max_entries:
                break
            name = item.name
            if name in skip_dirs:
                continue
            is_prot = tools.protetto(item)
            if name.startswith(".") and not is_prot and name not in (".gitignore", ".env.example"):
                continue
            rel = item.relative_to(base).as_posix()
            count[0] += 1
            if item.is_dir():
                children = [] if is_prot else walk(item, depth + 1)
                nodes.append({
                    "name": name,
                    "path": rel,
                    "type": "dir",
                    "protected": is_prot,
                    "readonly": is_prot or tools.scrittura_vietata(item) is not None,
                    "children": children,
                })
            else:
                try:
                    size = item.stat().st_size
                except OSError:
                    size = 0
                nodes.append({
                    "name": name,
                    "path": rel,
                    "type": "file",
                    "size": size,
                    "protected": is_prot,
                    "readonly": is_prot or tools.scrittura_vietata(item) is not None,
                    "git": git_map.get(rel),
                })
        return nodes

    return walk(base, 0)


def _probe_ollama(base_url: str = "http://127.0.0.1:11434") -> dict:
    url = base_url.rstrip("/")
    if url.endswith("/v1"):
        url = url[:-3]
    try:
        with urllib.request.urlopen(url + "/api/tags", timeout=2.5) as r:
            data = json.loads(r.read().decode("utf-8"))
        models = [
            {
                "name": m.get("name", ""),
                "size_gb": round((m.get("size") or 0) / (1024 ** 3), 2),
                "family": (m.get("details") or {}).get("family", ""),
                "params": (m.get("details") or {}).get("parameter_size", ""),
            }
            for m in data.get("models", [])
            if m.get("name")
        ]
        return {"reachable": True, "url": url, "models": models}
    except Exception as e:
        return {"reachable": False, "url": url, "models": [], "error": str(e)[:120]}


def _test_provider_connection(kind: str, api_key: str, base_url: str = "", model: str = "") -> dict:
    """Verify connectivity against Gemini, Ollama, or OpenAI-compatible provider without persisting secrets."""
    kind = (kind or "").lower()
    if kind == "ollama":
        res = _probe_ollama(base_url or "http://127.0.0.1:11434")
        if res["reachable"]:
            return {"ok": True, "message": f"Ollama reachable ({len(res['models'])} local models found).", "models": res["models"]}
        return {"ok": False, "message": "Ollama is not running on " + res["url"]}

    if not api_key:
        return {"ok": False, "message": "API key is required to test this provider."}

    if kind == "gemini":
        try:
            from google import genai
            client = genai.Client(api_key=api_key)
            # Lightweight model metadata lookup (zero generation tokens)
            target = model or "gemini-2.5-flash"
            try:
                client.models.get(model=target)
                return {"ok": True, "message": f"Google AI Studio key verified ({target})."}
            except Exception:
                # Fallback: list first page of models to verify key validity even if model name differs
                it = iter(client.models.list())
                first = next(it, None)
                if first is not None:
                    return {"ok": True, "message": "Google AI Studio API key verified."}
                return {"ok": False, "message": "Connected, but no models were returned."}
        except Exception as e:
            return {"ok": False, "message": f"Gemini verification failed: {str(e)[:180]}"}

    # OpenAI-compatible endpoint (Groq, OpenRouter, custom)
    if not base_url:
        return {"ok": False, "message": "Base URL is required for OpenAI-compatible providers."}
    try:
        req = urllib.request.Request(
            base_url.rstrip("/") + "/models",
            headers={"Authorization": f"Bearer {api_key}", "User-Agent": "gemini-agent/2.0"},
        )
        with urllib.request.urlopen(req, timeout=8) as r:
            if 200 <= r.status < 300:
                return {"ok": True, "message": f"Connected to {base_url} (HTTP {r.status})."}
        return {"ok": False, "message": "Unexpected response from provider."}
    except urllib.error.HTTPError as e:
        return {"ok": False, "message": f"Provider returned HTTP {e.code}."}
    except Exception as e:
        return {"ok": False, "message": f"Connection failed: {str(e)[:160]}"}


def register_harness_v2(app, state: dict):
    """Mount all v2 REST and WebSocket routes onto the Flask app.

    `state` is a mutable dict owned by web.py holding:
      - base_dir: Path
      - cfg: dict
      - ws: Path
      - client: genai.Client | None
      - limiter: RateLimiter
      - runs: dict[str, Run]
      - lock: threading.RLock
      - autenticato: Callable[[], bool]
      - protetto: decorator
      - cartella_ws: Callable[[str], Path | None]
      - descrivi: Callable[[Run, bool], dict]
      - reload_runtime: Callable[[dict, Path], None]
    """
    bp = Blueprint("harness_v2", __name__, url_prefix="/api/v2")
    protetto = state["protetto"]
    autenticato = state["autenticato"]

    def _setup_allowed() -> bool:
        """Allow onboarding setup if authenticated OR on direct loopback before onboarding finishes."""
        if autenticato():
            return True
        ui_cfg = state["cfg"].get("ui") or {}
        return _is_direct_local() and not bool(ui_cfg.get("onboarding_completed"))

    def setup_guard(fn):
        def wrapper(*a, **k):
            if not _setup_allowed():
                return jsonify(errore="non autenticato"), 401
            if request.method == "POST" and not request.is_json:
                return jsonify(errore="richiesta non valida"), 400
            return fn(*a, **k)
        wrapper.__name__ = fn.__name__
        return wrapper

    # ------------------------------------------------------------ Platform & Onboarding
    @bp.get("/platform")
    def platform_info():
        cfg = state["cfg"]
        pinfo = pal.detect_platform(state["base_dir"])
        vault = pal.SecretVaultAdapter(cfg)
        ui_cfg = cfg.get("ui") or {}
        authed = autenticato()
        can_setup = _setup_allowed()
        payload = {
            "platform": pinfo.to_dict(),
            "authenticated": authed,
            "onboarding_completed": bool(ui_cfg.get("onboarding_completed", False)),
            "can_setup": can_setup,
            "ui": {
                "theme": ui_cfg.get("theme", "system"),
                "os_override": ui_cfg.get("os_override", "auto"),
                "language": ui_cfg.get("language", "en"),
                "reduced_motion": bool(ui_cfg.get("reduced_motion", False)),
            },
        }
        if authed or can_setup:
            gemini_secret = (cfg.get("infisical") or {}).get("gemini_secret", "GEMINI_API_KEY")
            brave_secret = cfg.get("brave_secret", "BRAVE_API_KEY")
            payload["vault"] = vault.status()
            payload["secrets_configured"] = {
                "gemini": vault.exists(gemini_secret, cfg) or bool(state.get("has_gemini_key")),
                "brave": vault.exists(brave_secret, cfg) or bool(tools.brave_key()),
                "groq": vault.exists("GROQ_API_KEY", cfg),
                "openrouter": vault.exists("OPENROUTER_API_KEY", cfg),
            }
            payload["config"] = {
                "model": cfg.get("model"),
                "fallback_model": cfg.get("fallback_model"),
                "workspace": str(state["ws"]),
                "cartelle": cfg.get("cartelle", {}),
                "modo_conferme": cfg.get("modo_conferme", "comodo"),
                "verifica": cfg.get("verifica", {"predefinito": "rigida", "modelli": {}}),
                "ruoli": list((cfg.get("ruoli") or {}).keys()),
                "mcp": {
                    "attivo": bool((cfg.get("mcp") or {}).get("attivo", False)),
                    "server": (cfg.get("mcp") or {}).get("server", {}),
                },
                "provider": [
                    {
                        "nome": p.get("nome"),
                        "base_url": p.get("base_url"),
                        "modello": p.get("modello"),
                        "locale": bool(p.get("locale")),
                        "visione": bool(p.get("visione", False)),
                        "segreto": p.get("segreto"),
                        "attivo": any(x.get("nome") == p.get("nome") for x in llm.PROVIDER),
                    }
                    for p in cfg.get("provider", [])
                ],
                "capabilities": cfg.get("capabilities", {"voice": True, "desktop": False}),
            }
        return jsonify(payload)

    @bp.post("/setup/validate-workspace")
    @setup_guard
    def setup_validate_workspace():
        d = request.get_json(silent=True) or {}
        return jsonify(pal.validate_workspace_path(str(d.get("path", ""))))

    @bp.get("/setup/probe-ollama")
    @setup_guard
    def setup_probe_ollama():
        url = request.args.get("url", "http://127.0.0.1:11434")
        return jsonify(_probe_ollama(url))

    @bp.post("/setup/test-provider")
    @setup_guard
    def setup_test_provider():
        d = request.get_json(silent=True) or {}
        kind = str(d.get("kind", "gemini"))
        key = str(d.get("api_key", "")).strip()
        if not key and d.get("use_stored"):
            vault = pal.SecretVaultAdapter(state["cfg"])
            secret_name = str(d.get("secret_name") or "")
            if secret_name:
                key = vault.get(secret_name, state["cfg"]) or ""
        res = _test_provider_connection(
            kind=kind,
            api_key=key,
            base_url=str(d.get("base_url", "")),
            model=str(d.get("model", "")),
        )
        return jsonify(res)

    @bp.post("/setup/save")
    @setup_guard
    def setup_save():
        """Persist non-secret preferences to config.json and store secrets strictly in the vault."""
        d = request.get_json(silent=True) or {}
        cfg = state["cfg"]
        vault = pal.SecretVaultAdapter(cfg)
        vault_backend = str(d.get("vault_backend") or (cfg.get("vault") or {}).get("backend") or "keyring")
        if vault_backend not in ("keyring", "infisical", "auto"):
            vault_backend = "keyring"

        # 1. Validate workspace if supplied
        ws_path = state["ws"]
        if d.get("workspace"):
            v = pal.validate_workspace_path(str(d["workspace"]))
            if not v["ok"]:
                return jsonify(ok=False, error=v["error"]), 400
            ws_path = Path(v["resolved"])
            ws_path.mkdir(parents=True, exist_ok=True)
            cfg["workspace"] = str(ws_path)

        # 2. Additional allowlisted folders
        if isinstance(d.get("cartelle"), dict):
            clean_folders = {}
            for label, folder in d["cartelle"].items():
                lbl = str(label).strip()[:60]
                if not lbl:
                    continue
                val = pal.validate_workspace_path(str(folder))
                if val["ok"]:
                    clean_folders[lbl] = val["resolved"]
            cfg["cartelle"] = clean_folders

        # 3. UI & Guardrails preferences
        ui_cfg = dict(cfg.get("ui") or {})
        if d.get("theme") in ("system", "light", "dark", "high-contrast"):
            ui_cfg["theme"] = d["theme"]
        if d.get("os_override") in ("auto", "macos", "windows", "linux"):
            ui_cfg["os_override"] = d["os_override"]
        if d.get("language") in ("en", "it"):
            ui_cfg["language"] = d["language"]
        if "reduced_motion" in d:
            ui_cfg["reduced_motion"] = bool(d["reduced_motion"])
        if d.get("license_accepted"):
            ui_cfg["license_accepted"] = True
        if d.get("complete_onboarding"):
            ui_cfg["onboarding_completed"] = True
        cfg["ui"] = ui_cfg

        if d.get("model"):
            cfg["model"] = str(d["model"]).strip()
        if d.get("fallback_model"):
            cfg["fallback_model"] = str(d["fallback_model"]).strip()
        if d.get("modo_conferme") in tools.MODI:
            cfg["modo_conferme"] = d["modo_conferme"]
        if d.get("verifica_mode") in ("rigida", "base", "nessuna"):
            if not isinstance(cfg.get("verifica"), dict):
                cfg["verifica"] = {"predefinito": d["verifica_mode"], "modelli": {}}
            else:
                cfg["verifica"]["predefinito"] = d["verifica_mode"]
        if isinstance(d.get("capabilities"), dict):
            cfg["capabilities"] = {
                "voice": bool(d["capabilities"].get("voice", True)),
                "desktop": bool(d["capabilities"].get("desktop", False)),
            }

        cfg["vault"] = {"backend": vault_backend}

        # Optional Ollama model selection
        if d.get("ollama_model"):
            for p in cfg.get("provider", []):
                if p.get("nome") == "ollama":
                    p["modello"] = str(d["ollama_model"]).strip()

        # 4. Store provided secrets ONLY in the secure vault (never in config.json)
        secret_results = {}
        secrets_in = d.get("secrets") or {}
        secret_map = {
            "gemini": (cfg.get("infisical") or {}).get("gemini_secret", "GEMINI_API_KEY"),
            "brave": cfg.get("brave_secret", "BRAVE_API_KEY"),
            "groq": "GROQ_API_KEY",
            "openrouter": "OPENROUTER_API_KEY",
        }
        for key_id, secret_name in secret_map.items():
            val = str(secrets_in.get(key_id, "")).strip()
            if val:
                ok_s, msg_s = vault.set(secret_name, val, backend="infisical" if vault_backend == "infisical" else "keyring")
                secret_results[key_id] = {"ok": ok_s, "message": msg_s}

        # 5. Optional autostart daemon
        autostart_res = None
        if d.get("install_autostart"):
            ok_a, msg_a = pal.install_autostart_service(state["base_dir"])
            autostart_res = {"ok": ok_a, "message": msg_a}

        # 6. Atomically write config.json (zero secrets inside)
        cfg_file = state["base_dir"] / "config.json"
        if d.get("persist_config", True):
            tmp = cfg_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
            os.replace(tmp, cfg_file)

        # 7. Reload runtime clients in memory
        if state.get("reload_runtime"):
            state["reload_runtime"](cfg, ws_path)

        audit.registra("utente", "setup_save", {"workspace": str(ws_path), "vault": vault_backend}, "salvato")
        return jsonify(ok=True, secrets=secret_results, autostart=autostart_res, onboarding_completed=bool(ui_cfg.get("onboarding_completed")))

    @bp.post("/setup/verify-env")
    @setup_guard
    def setup_verify_env():
        """Execute Step 6 real environment health checks and return step-by-step status + log."""
        cfg = state["cfg"]
        ws = state["ws"]
        vault = pal.SecretVaultAdapter(cfg)
        steps = []
        logs = []

        # 1. Workspace & audit dir
        try:
            ws.mkdir(parents=True, exist_ok=True)
            audit.DATI.mkdir(parents=True, exist_ok=True)
            probe = ws / ".harness_probe.tmp"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink()
            steps.append({"id": "workspace", "label": "Workspace & protected audit storage", "status": "ok", "detail": str(ws)})
            logs.append(f"[ok] Workspace writable: {ws}")
        except Exception as e:
            steps.append({"id": "workspace", "label": "Workspace & protected audit storage", "status": "error", "detail": str(e)})
            logs.append(f"[error] Workspace check failed: {e}")

        # 2. Secret Vault
        vs = vault.status()
        gemini_name = (cfg.get("infisical") or {}).get("gemini_secret", "GEMINI_API_KEY")
        has_gemini = vault.exists(gemini_name, cfg) or bool(state.get("has_gemini_key"))
        if vs["keyring_available"] or vs["infisical_available"]:
            steps.append({
                "id": "vault",
                "label": f"Secret Vault ({vs['keyring_label'] if vs['keyring_available'] else 'Infisical'})",
                "status": "ok",
                "detail": "Zero plaintext keys on disk; Gemini key " + ("configured" if has_gemini else "not set yet"),
            })
            logs.append(f"[ok] Vault ready ({vs['keyring_label']}); gemini_key={'present' if has_gemini else 'missing'}")
        else:
            steps.append({"id": "vault", "label": "Secret Vault", "status": "warn", "detail": "No keyring or Infisical CLI detected."})
            logs.append("[warn] Neither OS Keyring nor Infisical CLI detected.")

        # 3. Providers (Gemini + Ollama + Cloud fallbacks)
        ollama = _probe_ollama()
        active_provs = [f"{p['nome']}:{p['modello']}" for p in llm.PROVIDER]
        if has_gemini or ollama["reachable"] or active_provs:
            detail_parts = []
            if has_gemini:
                detail_parts.append(f"Gemini ({cfg.get('model')})")
            if ollama["reachable"]:
                detail_parts.append(f"Ollama ({len(ollama['models'])} local models)")
            if active_provs:
                detail_parts.append("Fallbacks: " + ", ".join(active_provs))
            steps.append({"id": "providers", "label": "LLM Providers & Fallback Chain", "status": "ok", "detail": " | ".join(detail_parts)})
            logs.append("[ok] Active providers: " + " | ".join(detail_parts))
        else:
            steps.append({
                "id": "providers",
                "label": "LLM Providers & Fallback Chain",
                "status": "warn",
                "detail": "No provider verified yet — you can still enter the dashboard and configure keys in Settings.",
            })
            logs.append("[warn] No LLM provider ready yet.")

        # 4. Git & Interactive PTY shell
        git_bin = shutil.which("git")
        pty_ok = False
        try:
            sess = pal.PtySession(ws, cols=80, rows=24)
            pty_ok = sess.is_alive()
            sess.close()
        except Exception as e:
            logs.append(f"[warn] PTY test failed: {e}")
        if git_bin and pty_ok:
            steps.append({"id": "tooling", "label": "Git & Cross-Platform PTY Console", "status": "ok", "detail": f"git={git_bin}, PTY active"})
            logs.append(f"[ok] Git ({git_bin}) and PTY shell verified.")
        else:
            steps.append({
                "id": "tooling",
                "label": "Git & Cross-Platform PTY Console",
                "status": "warn",
                "detail": f"git={'ok' if git_bin else 'missing'}, pty={'ok' if pty_ok else 'fallback'}",
            })
            logs.append(f"[warn] Tooling check: git={bool(git_bin)}, pty={pty_ok}")

        # 5. Optional Voice / Desktop / MCP
        ffmpeg_ok = bool(shutil.which("ffmpeg"))
        mcp_count = len(mcp_client.REGISTRO.dichiarazioni)
        steps.append({
            "id": "extras",
            "label": "Multimodal Voice, Telemetry & MCP Bridge",
            "status": "ok",
            "detail": f"ffmpeg={'ready' if ffmpeg_ok else 'not installed'}, MCP tools={mcp_count}",
        })
        logs.append(f"[ok] Extras: ffmpeg={ffmpeg_ok}, mcp_tools={mcp_count}")

        all_ok = all(s["status"] != "error" for s in steps)
        return jsonify(ok=all_ok, steps=steps, logs=logs)

    # ------------------------------------------------------------ Workspace Tree & Editor
    @bp.get("/tree")
    @protetto
    def workspace_tree():
        base = state["cartella_ws"](request.args.get("cartella", ""))
        if base is None:
            return jsonify(errore="cartella non consentita"), 400
        return jsonify(
            root=str(base),
            name=base.name or str(base),
            tree=_build_tree(base),
        )

    @bp.get("/file")
    @protetto
    def read_workspace_file():
        base = state["cartella_ws"](request.args.get("cartella", ""))
        if base is None:
            return jsonify(errore="cartella non consentita"), 400
        if audit.bloccato():
            return jsonify(errore="Agenti bloccati"), 423
        rel_arg = request.args.get("path", "")
        p = (base / rel_arg).resolve()
        if p != base.resolve() and base.resolve() not in p.parents:
            return jsonify(errore="file fuori workspace"), 404
        if not p.is_file() or tools.protetto(p):
            return jsonify(errore="file non valido o protetto"), 404
        if p.stat().st_size > MAX_EDITOR_BYTES:
            return jsonify(errore="file troppo grande (>500 KB)"), 413
        try:
            content = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            return jsonify(errore="file binario"), 415

        rel = p.relative_to(base.resolve()).as_posix()
        original = content
        if (base / ".git").exists():
            rc, out, _ = _git_run(base, ["show", f"HEAD:{rel}"])
            if rc == 0:
                original = out
        return jsonify(
            path=rel,
            content=content,
            original=original,
            readonly=tools.scrittura_vietata(p) is not None,
            size=p.stat().st_size,
        )

    @bp.post("/file")
    @protetto
    def write_workspace_file():
        if audit.bloccato():
            return jsonify(errore="Agenti bloccati"), 423
        d = request.get_json(silent=True) or {}
        base = state["cartella_ws"](str(d.get("cartella", "")))
        if base is None:
            return jsonify(errore="cartella non consentita"), 400
        rel_arg = str(d.get("path", "")).strip()
        content = d.get("content")
        if not rel_arg or not isinstance(content, str):
            return jsonify(errore="path o content mancanti"), 400
        p = (base / rel_arg).resolve()
        if base.resolve() not in p.parents:
            return jsonify(errore="file fuori workspace"), 403
        if tools.protetto(p):
            return jsonify(errore="percorso protetto"), 403
        reason = tools.scrittura_vietata(p)
        if reason:
            return jsonify(errore=reason), 403
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
        rel = p.relative_to(base.resolve()).as_posix()
        audit.registra("utente", "editor_save", {"path": rel, "chars": len(content)}, "salvato")
        return jsonify(ok=True, path=rel, size=len(content.encode("utf-8")))

    # ------------------------------------------------------------ Git Integration
    @bp.get("/git/status")
    @protetto
    def git_status():
        base = state["cartella_ws"](request.args.get("cartella", ""))
        if base is None:
            return jsonify(errore="cartella non consentita"), 400
        if not (base / ".git").exists():
            return jsonify(is_repo=False, branch="", files=[], commits=[])
        _, branch_out, _ = _git_run(base, ["rev-parse", "--abbrev-ref", "HEAD"])
        _, st_out, _ = _git_run(base, ["status", "--porcelain=v1", "-uall"])
        files = []
        for line in st_out.splitlines():
            if len(line) < 4:
                continue
            x, y = line[0], line[1]
            rel = line[3:].strip().strip('"')
            if " -> " in rel:
                rel = rel.split(" -> ", 1)[1]
            files.append({
                "path": rel,
                "index": x.strip(),
                "worktree": y.strip(),
                "staged": x not in (" ", "?"),
                "untracked": x == "?" and y == "?",
            })
        _, log_out, _ = _git_run(base, ["log", "-n", "12", "--format=%h%x1f%s%x1f%an%x1f%ar"])
        commits = []
        for row in log_out.splitlines():
            parts = row.split("\x1f")
            if len(parts) == 4:
                commits.append({"hash": parts[0], "subject": parts[1], "author": parts[2], "when": parts[3]})
        return jsonify(is_repo=True, branch=branch_out.strip(), files=files, commits=commits)

    @bp.get("/git/diff")
    @protetto
    def git_diff():
        base = state["cartella_ws"](request.args.get("cartella", ""))
        if base is None:
            return jsonify(errore="cartella non consentita"), 400
        path = request.args.get("path", "").strip()
        staged = request.args.get("staged", "0") == "1"
        args = ["diff", "--cached"] if staged else ["diff"]
        if path:
            args += ["--", path]
        _, out, err = _git_run(base, args)
        return jsonify(diff=out or err)

    @bp.post("/git/stage")
    @protetto
    def git_stage():
        d = request.get_json(silent=True) or {}
        base = state["cartella_ws"](str(d.get("cartella", "")))
        if base is None:
            return jsonify(errore="cartella non consentita"), 400
        path = str(d.get("path", "")).strip()
        if not path:
            return jsonify(errore="path richiesto"), 400
        p = (base / path).resolve()
        if tools.protetto(p):
            return jsonify(errore="percorso protetto"), 403
        unstage = bool(d.get("unstage"))
        args = ["reset", "HEAD", "--", path] if unstage else ["add", "--", path]
        rc, out, err = _git_run(base, args)
        return jsonify(ok=rc == 0, output=(out + err).strip())

    @bp.post("/git/commit")
    @protetto
    def git_commit():
        d = request.get_json(silent=True) or {}
        base = state["cartella_ws"](str(d.get("cartella", "")))
        if base is None:
            return jsonify(errore="cartella non consentita"), 400
        msg = str(d.get("message", "")).strip()
        if not msg:
            return jsonify(errore="messaggio di commit richiesto"), 400
        rc, out, err = _git_run(base, ["commit", "-m", msg])
        audit.registra("utente", "git_commit", {"message": msg[:120]}, "ok" if rc == 0 else f"exit={rc}")
        return jsonify(ok=rc == 0, output=(out + "\n" + err).strip())

    # ------------------------------------------------------------ Snippets & Artifacts
    @bp.get("/snippets")
    @protetto
    def list_snippets():
        return jsonify(snippets=_load_snippets())

    @bp.post("/snippets")
    @protetto
    def create_snippet():
        d = request.get_json(silent=True) or {}
        title = str(d.get("title", "")).strip()[:120]
        content = str(d.get("content", ""))
        lang = str(d.get("language", "plaintext")).strip()[:40]
        source = str(d.get("source", "agent")).strip()[:40]
        if not title or not content:
            return jsonify(errore="title e content richiesti"), 400
        items = _load_snippets()
        item = {
            "id": uuid.uuid4().hex[:10],
            "title": title,
            "content": content[:50_000],
            "language": lang,
            "source": source,
            "created_at": time.time(),
        }
        items.insert(0, item)
        _save_snippets(items[:100])
        return jsonify(snippet=item)

    @bp.delete("/snippets/<sid>")
    @protetto
    def delete_snippet(sid):
        items = _load_snippets()
        after = [x for x in items if x.get("id") != sid]
        _save_snippets(after)
        return jsonify(ok=True, removed=len(items) - len(after))

    # ------------------------------------------------------------ MCP Management
    @bp.get("/mcp")
    @protetto
    def get_mcp():
        cfg_mcp = state["cfg"].get("mcp") or {"attivo": False, "server": {}}
        return jsonify(
            active=bool(cfg_mcp.get("attivo", False)),
            servers=cfg_mcp.get("server", {}),
            connected=list(mcp_client.REGISTRO.server.keys()),
            tools=[{"name": d["name"], "description": d.get("description", "")} for d in mcp_client.REGISTRO.dichiarazioni],
            errors=list(mcp_client.REGISTRO.errori),
        )

    @bp.post("/mcp")
    @protetto
    def update_mcp():
        d = request.get_json(silent=True) or {}
        active = bool(d.get("active", False))
        servers = d.get("servers")
        if not isinstance(servers, dict):
            return jsonify(errore="servers deve essere un oggetto"), 400
        clean = {}
        for name, spec in servers.items():
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", str(name)) or not isinstance(spec, dict):
                continue
            cmd = [str(x) for x in (spec.get("comando") or []) if str(x).strip()]
            allow = [str(x) for x in (spec.get("strumenti") or []) if str(x).strip()]
            if cmd:
                clean[str(name)] = {"comando": cmd, "strumenti": allow}
        state["cfg"]["mcp"] = {"attivo": active, "server": clean}
        mcp_client.REGISTRO.chiudi()
        mcp_client.REGISTRO.errori.clear()
        if active:
            mcp_client.REGISTRO.avvia(state["cfg"])
        cfg_file = state["base_dir"] / "config.json"
        tmp = cfg_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(state["cfg"], ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, cfg_file)
        audit.registra("utente", "mcp_config", {"active": active, "servers": list(clean.keys())}, "aggiornato")
        return jsonify(
            ok=True,
            active=active,
            connected=list(mcp_client.REGISTRO.server.keys()),
            tools=[{"name": t["name"], "description": t.get("description", "")} for t in mcp_client.REGISTRO.dichiarazioni],
            errors=list(mcp_client.REGISTRO.errori),
        )

    # ------------------------------------------------------------ Run Trace & Telemetry
    @bp.get("/runs/<rid>/trace")
    @protetto
    def run_trace(rid):
        run = state["runs"].get(rid)
        if not run or not run.sessione:
            return jsonify(errore="run non trovato"), 404
        steps = []
        pending: list[tuple[str, dict]] = []
        for idx, c in enumerate(run.sessione.contents):
            for p in c.parts or []:
                if p.function_call:
                    pending.append((p.function_call.name, dict(p.function_call.args or {})))
                elif p.function_response and pending:
                    name, args = pending.pop(0)
                    res_text = str((p.function_response.response or {}).get("result", ""))
                    is_err = bool(re.match(r"^(Errore|RIFIUTATO|Comando rifiutato|Comando bloccato|Agenti BLOCCATI|Timeout|exit=[1-9])", res_text.strip(), re.I))
                    steps.append({
                        "index": len(steps) + 1,
                        "turn": idx,
                        "tool": name,
                        "args": args,
                        "result": res_text[:2000],
                        "ok": not is_err,
                    })
        return jsonify(
            run_id=rid,
            sid=run.sessione.sid,
            stato=run.stato,
            verifica=run.ctx.verifica if run.ctx else None,
            steps=steps,
        )

    @bp.get("/telemetry")
    @protetto
    def telemetry():
        return jsonify(pal.collect_system_telemetry())

    @bp.post("/diff/preview")
    @protetto
    def diff_preview():
        d = request.get_json(silent=True) or {}
        before = str(d.get("before", "")).splitlines(keepends=True)
        after = str(d.get("after", "")).splitlines(keepends=True)
        name = str(d.get("path", "file"))
        diff = "".join(difflib.unified_diff(before, after, fromfile=f"a/{name}", tofile=f"b/{name}"))
        return jsonify(diff=diff)

    app.register_blueprint(bp)

    # ------------------------------------------------------------ WebSocket PTY & Live Events
    try:
        from flask_sock import Sock
        sock = Sock(app)

        @sock.route("/api/v2/ws/terminal")
        def ws_terminal(ws_conn):
            if not autenticato():
                ws_conn.close()
                return
            if audit.bloccato():
                ws_conn.send("\r\n\x1b[31m[Blocked: Global Kill Switch is active]\x1b[0m\r\n")
                ws_conn.close()
                return
            folder = request.args.get("cartella", "")
            base = state["cartella_ws"](folder) or state["ws"]
            try:
                pty_sess = pal.PtySession(base, cols=100, rows=26)
            except Exception as e:
                ws_conn.send(f"\r\n[Failed to start PTY shell: {e}]\r\n")
                ws_conn.close()
                return

            stop_ev = threading.Event()

            def pump_out():
                while not stop_ev.is_set() and pty_sess.is_alive():
                    chunk = pty_sess.read_chunk(4096)
                    if not chunk:
                        break
                    try:
                        ws_conn.send(chunk.decode("utf-8", errors="replace"))
                    except Exception:
                        break
                stop_ev.set()

            reader = threading.Thread(target=pump_out, daemon=True)
            reader.start()
            try:
                while not stop_ev.is_set():
                    msg = ws_conn.receive(timeout=1.0)
                    if msg is None:
                        if not pty_sess.is_alive():
                            break
                        continue
                    if isinstance(msg, str) and msg.startswith("\x00resize:"):
                        try:
                            _, dims = msg.split(":", 1)
                            c_str, r_str = dims.split("x", 1)
                            pty_sess.resize(int(c_str), int(r_str))
                        except ValueError:
                            pass
                    else:
                        pty_sess.write(msg)
            except Exception:
                pass
            finally:
                stop_ev.set()
                pty_sess.close()

        @sock.route("/api/v2/ws/events")
        def ws_events(ws_conn):
            if not autenticato():
                ws_conn.close()
                return
            last_sig = ""
            while True:
                try:
                    aperta = request.args.get("run")
                    with state["lock"]:
                        runs = [state["descrivi"](r, r.id == aperta) for r in reversed(list(state["runs"].values()))]
                    payload = {
                        "type": "state",
                        "bloccato": audit.bloccato(),
                        "richieste": state["limiter"].total,
                        "modello": state["cfg"].get("model"),
                        "modo": state["cfg"].get("modo_conferme", "comodo"),
                        "runs": runs,
                        "consumi": USO.riepilogo(state["cfg"], [f"{p['nome']}:{p['modello']}" for p in llm.PROVIDER]),
                    }
                    raw = json.dumps(payload, ensure_ascii=False)
                    if raw != last_sig:
                        ws_conn.send(raw)
                        last_sig = raw
                    time.sleep(0.75)
                except Exception:
                    break
    except ImportError:
        pass
