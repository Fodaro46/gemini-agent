"""Platform Abstraction Layer (PAL) for Linux, Windows, and macOS.

Isolates all OS-specific capabilities behind clean, common interfaces:
- PlatformInfo: OS detection, native theme/chrome defaults, standard data directories
- SecretVaultAdapter: OS Keyring (macOS Keychain / Windows Credential Manager / libsecret) + Infisical Vault
- PtyShellAdapter & ProcessKillAdapter: Cross-platform interactive PTY & process-tree termination
- ScreenCaptureAdapter: Cross-platform screen capture
- AppLaunchAdapter: Cross-platform URL & application launching
- SystemTelemetryAdapter: Cross-platform CPU, RAM, disk, battery, GPU, top processes
- DaemonServiceAdapter: systemd (Linux), launchd (macOS), Task Scheduler (Windows)
- NotificationAdapter: Native desktop notifications
- BrowserAppLauncher: Discovers Chromium-based browsers across all 3 OSes for app-window mode
"""
from __future__ import annotations

import json
import os
import platform
import plistlib
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import uuid
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import Path
from typing import Callable

APP_NAME = "gemini-agent"
APP_DISPLAY = "Gemini Agent"
KEYRING_SERVICE = "gemini-agent-harness"


# ---------------------------------------------------------------- PlatformInfo
@dataclass
class PlatformInfo:
    os_family: str          # "macos" | "windows" | "linux"
    os_name: str            # e.g. "macOS 15.x", "Windows 11", "Linux"
    arch: str               # e.g. "arm64", "x86_64"
    theme_pack: str         # "aqua" | "fluent" | "gtk"
    button_order: str       # "primary-right" | "primary-left"
    modifier_key: str       # "Cmd" | "Ctrl"
    window_controls: str    # "left" | "right"
    desktop_env: str        # e.g. "Aqua", "Fluent", "GNOME", "KDE"
    data_dir: str
    config_dir: str
    default_workspace: str
    home_dir: str
    system_color_scheme: str  # "dark" | "light" | "unknown"

    def to_dict(self) -> dict:
        return asdict(self)


def os_family() -> str:
    s = sys.platform.lower()
    if s == "darwin":
        return "macos"
    if s.startswith("win"):
        return "windows"
    return "linux"


def data_dir() -> Path:
    fam = os_family()
    if fam == "macos":
        return Path.home() / "Library" / "Application Support" / APP_NAME
    if fam == "windows":
        base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        return Path(base) / APP_NAME
    xdg = os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local" / "share")
    return Path(xdg) / APP_NAME


def config_dir() -> Path:
    fam = os_family()
    if fam == "macos":
        return Path.home() / "Library" / "Application Support" / APP_NAME
    if fam == "windows":
        base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
        return Path(base) / APP_NAME
    xdg = os.environ.get("XDG_CONFIG_HOME") or str(Path.home() / ".config")
    return Path(xdg) / APP_NAME


def _detect_color_scheme(fam: str) -> str:
    try:
        if fam == "macos":
            r = subprocess.run(
                ["defaults", "read", "-g", "AppleInterfaceStyle"],
                capture_output=True, text=True, timeout=2,
            )
            return "dark" if r.returncode == 0 and "dark" in r.stdout.lower() else "light"
        if fam == "linux" and shutil.which("gsettings"):
            r = subprocess.run(
                ["gsettings", "get", "org.gnome.desktop.interface", "color-scheme"],
                capture_output=True, text=True, timeout=2,
            )
            if "dark" in r.stdout.lower():
                return "dark"
            if "light" in r.stdout.lower() or "default" in r.stdout.lower():
                return "light"
        if fam == "windows":
            import winreg  # type: ignore
            key = winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
            )
            val, _ = winreg.QueryValueEx(key, "AppsUseLightTheme")
            return "light" if val == 1 else "dark"
    except Exception:
        pass
    return "unknown"


def detect_platform(base_dir: Path | None = None) -> PlatformInfo:
    fam = os_family()
    if fam == "macos":
        theme_pack, button_order, mod, win_ctrl, de = "aqua", "primary-right", "Cmd", "left", "Aqua"
        os_name = f"macOS {platform.mac_ver()[0] or platform.release()}"
    elif fam == "windows":
        theme_pack, button_order, mod, win_ctrl, de = "fluent", "primary-left", "Ctrl", "right", "Fluent"
        os_name = f"Windows {platform.release()}"
    else:
        theme_pack, button_order, mod, win_ctrl = "gtk", "primary-right", "Ctrl", "right"
        de = os.environ.get("XDG_CURRENT_DESKTOP") or os.environ.get("DESKTOP_SESSION") or "Linux"
        os_name = f"Linux ({platform.release()})"
    default_ws = str((base_dir / "workspace").resolve()) if base_dir else str((Path.home() / "agent-workspace").resolve())
    return PlatformInfo(
        os_family=fam,
        os_name=os_name,
        arch=platform.machine() or "unknown",
        theme_pack=theme_pack,
        button_order=button_order,
        modifier_key=mod,
        window_controls=win_ctrl,
        desktop_env=de,
        data_dir=str(data_dir()),
        config_dir=str(config_dir()),
        default_workspace=default_ws,
        home_dir=str(Path.home().resolve()),
        system_color_scheme=_detect_color_scheme(fam),
    )


# ---------------------------------------------------------------- SecretVaultAdapter
class SecretVaultAdapter:
    """Unified zero-plaintext secret vault backed by OS Keyring and/or Infisical."""

    def __init__(self, cfg: dict | None = None):
        self.cfg = cfg or {}

    @property
    def preferred_backend(self) -> str:
        return (self.cfg.get("vault") or {}).get("backend", "auto")

    def _keyring_module(self):
        try:
            import keyring
            return keyring
        except Exception:
            return None

    def _macos_keychain_get(self, name: str) -> str | None:
        if os_family() != "macos" or not shutil.which("security"):
            return None
        r = subprocess.run(
            ["security", "find-generic-password", "-s", KEYRING_SERVICE, "-a", name, "-w"],
            capture_output=True, text=True, timeout=5,
        )
        return r.stdout.strip() if r.returncode == 0 and r.stdout.strip() else None

    def _macos_keychain_set(self, name: str, value: str) -> bool:
        if os_family() != "macos" or not shutil.which("security"):
            return False
        r = subprocess.run(
            ["security", "add-generic-password", "-U", "-s", KEYRING_SERVICE, "-a", name, "-w", value],
            capture_output=True, text=True, timeout=5,
        )
        return r.returncode == 0

    def _macos_keychain_delete(self, name: str) -> bool:
        if os_family() != "macos" or not shutil.which("security"):
            return False
        r = subprocess.run(
            ["security", "delete-generic-password", "-s", KEYRING_SERVICE, "-a", name],
            capture_output=True, text=True, timeout=5,
        )
        return r.returncode == 0

    def keyring_available(self) -> bool:
        kr = self._keyring_module()
        if kr is not None:
            try:
                backend = kr.get_keyring()
                if backend is not None and "fail" not in type(backend).__name__.lower():
                    return True
            except Exception:
                pass
        return os_family() == "macos" and bool(shutil.which("security"))

    def infisical_available(self) -> bool:
        return bool(shutil.which("infisical"))

    def get_from_keyring(self, name: str) -> str | None:
        kr = self._keyring_module()
        if kr is not None:
            try:
                val = kr.get_password(KEYRING_SERVICE, name)
                if val:
                    return val.strip()
            except Exception:
                pass
        return self._macos_keychain_get(name)

    def set_in_keyring(self, name: str, value: str) -> bool:
        if not name or not value:
            return False
        kr = self._keyring_module()
        if kr is not None:
            try:
                kr.set_password(KEYRING_SERVICE, name, value)
                return True
            except Exception:
                pass
        return self._macos_keychain_set(name, value)

    def delete_from_keyring(self, name: str) -> bool:
        ok = False
        kr = self._keyring_module()
        if kr is not None:
            try:
                kr.delete_password(KEYRING_SERVICE, name)
                ok = True
            except Exception:
                pass
        if not ok:
            ok = self._macos_keychain_delete(name)
        return ok

    def get(self, name: str, cfg: dict | None = None) -> str | None:
        """Read secret respecting configured backend ('keyring', 'infisical', or 'auto')."""
        c = cfg or self.cfg
        pref = (c.get("vault") or {}).get("backend", "auto")
        if pref == "keyring":
            return self.get_from_keyring(name)
        if pref == "infisical":
            return self._get_infisical(name, c)
        # auto: try OS keyring first (fast, local), then Infisical
        val = self.get_from_keyring(name)
        if val:
            return val
        return self._get_infisical(name, c)

    def _get_infisical(self, name: str, cfg: dict) -> str | None:
        if not self.infisical_available() or not cfg.get("infisical"):
            return None
        try:
            from secrets_infisical import get_secret
            return get_secret(name, cfg)
        except Exception:
            return None

    def set(self, name: str, value: str, backend: str = "keyring") -> tuple[bool, str]:
        if backend == "infisical":
            if not self.infisical_available():
                return False, "Infisical CLI not found in PATH."
            inf = self.cfg.get("infisical") or {}
            cmd = [
                "infisical", "secrets", "set", f"{name}={value}",
                "--domain", inf.get("domain", "https://eu.infisical.com"),
                "--env", inf.get("env", "dev"),
                "--path", inf.get("path", "/"),
            ]
            try:
                r = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
                if r.returncode == 0:
                    return True, "Stored in Infisical Vault."
                return False, (r.stderr or r.stdout or "Infisical error")[:200]
            except Exception as e:
                return False, str(e)[:200]
        if self.set_in_keyring(name, value):
            return True, f"Stored securely in {self.keyring_label()}."
        return False, "OS Keyring is unavailable on this environment."

    def exists(self, name: str, cfg: dict | None = None) -> bool:
        return bool(self.get(name, cfg))

    def keyring_label(self) -> str:
        fam = os_family()
        if fam == "macos":
            return "macOS Keychain"
        if fam == "windows":
            return "Windows Credential Manager"
        return "Linux Secret Service (libsecret)"

    def status(self) -> dict:
        return {
            "preferred": self.preferred_backend,
            "keyring_available": self.keyring_available(),
            "keyring_label": self.keyring_label(),
            "infisical_available": self.infisical_available(),
        }


# ---------------------------------------------------------------- ProcessKillAdapter
def terminate_process_tree(proc: subprocess.Popen) -> None:
    """Terminate a process and all its child processes cross-platform."""
    if proc.poll() is not None:
        return
    if os_family() == "windows":
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                capture_output=True, timeout=10,
            )
        except Exception:
            try:
                proc.kill()
            except OSError:
                pass
        return
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    except PermissionError:
        try:
            proc.kill()
        except OSError:
            pass


# ---------------------------------------------------------------- PtyShellAdapter
class PtySession:
    """Interactive cross-platform shell session backing the xterm.js execution console."""

    def __init__(self, cwd: Path, cols: int = 100, rows: int = 28):
        self.id = uuid.uuid4().hex[:10]
        self.cwd = cwd.resolve()
        self.cols = cols
        self.rows = rows
        self.closed = False
        self._lock = threading.Lock()
        self._fd: int | None = None
        self._proc: subprocess.Popen | None = None
        self._winpty = None
        self._start()

    def _default_shell(self) -> list[str]:
        if os_family() == "windows":
            pwsh = shutil.which("pwsh") or shutil.which("powershell") or "cmd.exe"
            return [pwsh]
        sh = os.environ.get("SHELL")
        if sh and Path(sh).exists():
            return [sh, "-l"]
        for cand in ("/bin/zsh", "/bin/bash", "/bin/sh"):
            if Path(cand).exists():
                return [cand]
        return ["/bin/sh"]

    def _safe_env(self) -> dict[str, str]:
        keep = ("PATH", "HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "TERM", "SYSTEMROOT", "COMSPEC", "USERPROFILE", "TEMP", "TMP")
        env = {k: os.environ[k] for k in keep if k in os.environ}
        env.setdefault("TERM", "xterm-256color")
        env.setdefault("LANG", "C.UTF-8")
        return env

    def _start(self):
        cmd = self._default_shell()
        env = self._safe_env()
        if os_family() != "windows":
            import fcntl
            import pty
            import struct
            import termios

            master_fd, slave_fd = pty.openpty()
            try:
                winsize = struct.pack("HHHH", self.rows, self.cols, 0, 0)
                fcntl.ioctl(slave_fd, termios.TIOCSWINSZ, winsize)
            except OSError:
                pass
            self._proc = subprocess.Popen(
                cmd,
                cwd=str(self.cwd),
                env=env,
                stdin=slave_fd,
                stdout=slave_fd,
                stderr=slave_fd,
                start_new_session=True,
                close_fds=True,
            )
            os.close(slave_fd)
            self._fd = master_fd
        else:
            try:
                from winpty import PtyProcess  # type: ignore
                self._winpty = PtyProcess.spawn(cmd, cwd=str(self.cwd), env=env, dimensions=(self.rows, self.cols))
            except Exception:
                self._proc = subprocess.Popen(
                    cmd,
                    cwd=str(self.cwd),
                    env=env,
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                )

    def read_chunk(self, size: int = 4096) -> bytes:
        if self.closed:
            return b""
        if self._fd is not None:
            try:
                return os.read(self._fd, size)
            except OSError:
                return b""
        if self._winpty is not None:
            try:
                data = self._winpty.read(size)
                return data.encode("utf-8", errors="replace") if isinstance(data, str) else data
            except Exception:
                return b""
        if self._proc and self._proc.stdout:
            try:
                return self._proc.stdout.read(size)
            except Exception:
                return b""
        return b""

    def write(self, data: str | bytes) -> None:
        if self.closed:
            return
        raw = data.encode("utf-8") if isinstance(data, str) else data
        with self._lock:
            if self._fd is not None:
                try:
                    os.write(self._fd, raw)
                except OSError:
                    pass
            elif self._winpty is not None:
                try:
                    self._winpty.write(raw.decode("utf-8", errors="replace"))
                except Exception:
                    pass
            elif self._proc and self._proc.stdin:
                try:
                    self._proc.stdin.write(raw)
                    self._proc.stdin.flush()
                except OSError:
                    pass

    def resize(self, cols: int, rows: int) -> None:
        self.cols = max(20, min(int(cols), 400))
        self.rows = max(5, min(int(rows), 200))
        if self._fd is not None and os_family() != "windows":
            try:
                import fcntl
                import struct
                import termios
                fcntl.ioctl(self._fd, termios.TIOCSWINSZ, struct.pack("HHHH", self.rows, self.cols, 0, 0))
            except OSError:
                pass
        elif self._winpty is not None:
            try:
                self._winpty.setwinsize(self.rows, self.cols)
            except Exception:
                pass

    def is_alive(self) -> bool:
        if self.closed:
            return False
        if self._winpty is not None:
            return bool(self._winpty.isalive())
        return self._proc is not None and self._proc.poll() is None

    def close(self) -> None:
        if self.closed:
            return
        self.closed = True
        if self._fd is not None:
            try:
                os.close(self._fd)
            except OSError:
                pass
            self._fd = None
        if self._winpty is not None:
            try:
                self._winpty.terminate()
            except Exception:
                pass
            self._winpty = None
        if self._proc is not None:
            terminate_process_tree(self._proc)
            try:
                self._proc.wait(timeout=2)
            except Exception:
                pass
            self._proc = None


# ---------------------------------------------------------------- SystemTelemetryAdapter
def collect_system_telemetry() -> dict:
    """Cross-platform CPU, memory, disk, battery, GPU, and top processes."""
    info: dict = {
        "os": detect_platform().os_name,
        "arch": platform.machine(),
        "uptime_s": None,
        "cpu_percent": None,
        "cpu_count": os.cpu_count() or 1,
        "load_avg": None,
        "memory": None,
        "disks": [],
        "battery": None,
        "top_processes": [],
        "gpu": None,
    }
    try:
        import psutil
        info["uptime_s"] = max(0, int(time.time() - psutil.boot_time()))
        info["cpu_percent"] = psutil.cpu_percent(interval=0.1)
        try:
            info["load_avg"] = [round(x, 2) for x in os.getloadavg()]
        except (OSError, AttributeError):
            info["load_avg"] = None
        vm = psutil.virtual_memory()
        info["memory"] = {
            "total_gb": round(vm.total / (1024 ** 3), 2),
            "used_gb": round(vm.used / (1024 ** 3), 2),
            "available_gb": round(vm.available / (1024 ** 3), 2),
            "percent": vm.percent,
        }
        seen_mounts = set()
        for part in psutil.disk_partitions(all=False):
            if part.mountpoint in seen_mounts:
                continue
            seen_mounts.add(part.mountpoint)
            try:
                du = psutil.disk_usage(part.mountpoint)
                info["disks"].append({
                    "mount": part.mountpoint,
                    "total_gb": round(du.total / (1024 ** 3), 1),
                    "used_gb": round(du.used / (1024 ** 3), 1),
                    "free_gb": round(du.free / (1024 ** 3), 1),
                    "percent": du.percent,
                })
            except OSError:
                continue
        info["disks"] = info["disks"][:6]
        try:
            batt = psutil.sensors_battery()
            if batt is not None:
                info["battery"] = {
                    "percent": round(batt.percent, 1),
                    "plugged": bool(batt.power_plugged),
                }
        except Exception:
            pass
        procs = []
        for p in psutil.process_iter(["pid", "name", "cpu_percent", "memory_percent"]):
            try:
                pi = p.info
                procs.append({
                    "pid": pi["pid"],
                    "name": pi["name"] or "",
                    "cpu": round(pi.get("cpu_percent") or 0.0, 1),
                    "mem": round(pi.get("memory_percent") or 0.0, 1),
                })
            except Exception:
                continue
        procs.sort(key=lambda x: (x["cpu"], x["mem"]), reverse=True)
        info["top_processes"] = procs[:8]
    except Exception:
        # Minimal fallback without psutil
        try:
            du = shutil.disk_usage(Path.home())
            info["disks"] = [{
                "mount": str(Path.home()),
                "total_gb": round(du.total / (1024 ** 3), 1),
                "used_gb": round(du.used / (1024 ** 3), 1),
                "free_gb": round(du.free / (1024 ** 3), 1),
                "percent": round(du.used / max(du.total, 1) * 100, 1),
            }]
        except OSError:
            pass

    if shutil.which("nvidia-smi"):
        try:
            out = subprocess.run(
                ["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader"],
                capture_output=True, text=True, timeout=5,
            ).stdout.strip()
            if out:
                info["gpu"] = out
        except Exception:
            pass
    return info


def format_telemetry_text(t: dict | None = None) -> str:
    t = t or collect_system_telemetry()
    lines = [f"OS: {t['os']} ({t['arch']})"]
    if t.get("uptime_s") is not None:
        h, rem = divmod(t["uptime_s"], 3600)
        m = rem // 60
        lines.append(f"Uptime: {h}h {m}m")
    if t.get("cpu_percent") is not None:
        lines.append(f"CPU: {t['cpu_percent']}% ({t['cpu_count']} core)")
    if t.get("load_avg"):
        lines.append("Carico (1/5/15 min): " + " ".join(str(x) for x in t["load_avg"]))
    if t.get("memory"):
        m = t["memory"]
        lines.append(f"Memoria: {m['used_gb']}/{m['total_gb']} GB ({m['percent']}%, disp. {m['available_gb']} GB)")
    if t.get("disks"):
        lines.append("Dischi:")
        for d in t["disks"]:
            lines.append(f"  {d['mount']}: {d['used_gb']}/{d['total_gb']} GB ({d['percent']}%)")
    if t.get("battery"):
        b = t["battery"]
        lines.append(f"Batteria: {b['percent']}% ({'in carica' if b['plugged'] else 'a batteria'})")
    if t.get("gpu"):
        lines.append(f"GPU: {t['gpu']}")
    if t.get("top_processes"):
        lines.append("Processi principali:")
        for p in t["top_processes"][:6]:
            lines.append(f"  PID {p['pid']} {p['name']} CPU={p['cpu']}% MEM={p['mem']}%")
    return "\n".join(lines)


# ---------------------------------------------------------------- AppLaunchAdapter
def launch_target(dest: str) -> tuple[bool, str]:
    """Open an HTTP(S) URL or desktop app cross-platform."""
    d = dest.strip()
    is_url = bool(re.match(r"^https?://\S+$", d))
    is_app = bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._ -]{1,60}", d))
    if not is_url and not is_app:
        return False, "Destinazione non valida: serve un URL http(s) oppure il nome di un'app."
    fam = os_family()
    try:
        if fam == "macos":
            cmd = ["open", d] if is_url else ["open", "-a", d]
            subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            return True, "Aperto."
        if fam == "windows":
            if is_url:
                os.startfile(d)  # type: ignore[attr-defined]
            else:
                subprocess.Popen(["cmd", "/c", "start", "", d], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True, "Aperto."
        cmd = ["xdg-open", d] if is_url else ["gtk-launch", d]
        subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        return True, "Aperto."
    except Exception as e:
        return False, f"Errore apertura: {e}"


# ---------------------------------------------------------------- ScreenCaptureAdapter
def capture_screen_file(dest_jpeg: Path) -> tuple[bool, str, tuple[int, int]]:
    """Capture screen to JPEG cross-platform. Returns (ok, error_msg, (width, height))."""
    from PIL import Image

    dest_jpeg.parent.mkdir(parents=True, exist_ok=True)
    fam = os_family()
    tmp_png = dest_jpeg.with_suffix(".png")
    try:
        if fam == "macos" and shutil.which("screencapture"):
            r = subprocess.run(["screencapture", "-x", str(tmp_png)], capture_output=True, text=True, timeout=20)
            if r.returncode != 0 or not tmp_png.exists():
                return False, "Cattura fallita (controlla permesso Registrazione schermo su macOS): " + (r.stderr or "")[:160], (0, 0)
            im = Image.open(tmp_png).convert("RGB")
            tmp_png.unlink(missing_ok=True)
        else:
            # Try open-source `mss` (works on Windows, macOS, X11 Linux)
            try:
                import mss  # type: ignore
                with mss.mss() as sct:
                    mon = sct.monitors[1] if len(sct.monitors) > 1 else sct.monitors[0]
                    raw = sct.grab(mon)
                    im = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
            except Exception as e:
                return False, f"Cattura schermo non disponibile su {fam}: {e}", (0, 0)
        if im.width > 4000:
            im.thumbnail((4000, 4000))
        im.save(dest_jpeg, "JPEG", quality=70)
        return True, "", (im.width, im.height)
    except Exception as e:
        tmp_png.unlink(missing_ok=True)
        return False, f"Cattura fallita: {e}", (0, 0)


# ---------------------------------------------------------------- NotificationAdapter
def send_notification(title: str, message: str) -> bool:
    fam = os_family()
    title = str(title)[:120]
    message = str(message)[:400]
    try:
        if fam == "macos" and shutil.which("osascript"):
            t = title.replace("\\", "\\\\").replace('"', '\\"')
            m = message.replace("\\", "\\\\").replace('"', '\\"')
            subprocess.run(["osascript", "-e", f'display notification "{m}" with title "{t}"'], capture_output=True, timeout=5)
            return True
        if fam == "linux" and shutil.which("notify-send"):
            subprocess.run(["notify-send", title, message], capture_output=True, timeout=5)
            return True
        if fam == "windows" and shutil.which("powershell"):
            ps = (
                "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null;"
                f"$t='{title.replace(chr(39), '')}';$m='{message.replace(chr(39), '')}';"
            )
            subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, timeout=5)
            return True
    except Exception:
        pass
    return False


# ---------------------------------------------------------------- BrowserAppLauncher
def find_chromium_browser() -> str | None:
    """Locate a Chromium-based browser on macOS, Windows, or Linux."""
    fam = os_family()
    if fam == "macos":
        candidates = [
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Arc.app/Contents/MacOS/Arc",
        ]
        for c in candidates:
            if Path(c).is_file():
                return c
    elif fam == "windows":
        roots = [
            os.environ.get("PROGRAMFILES", r"C:\Program Files"),
            os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"),
            os.environ.get("LOCALAPPDATA", ""),
        ]
        rels = [
            r"BraveSoftware\Brave-Browser\Application\brave.exe",
            r"Google\Chrome\Application\chrome.exe",
            r"Microsoft\Edge\Application\msedge.exe",
            r"Chromium\Application\chrome.exe",
        ]
        for r in roots:
            if not r:
                continue
            for rel in rels:
                p = Path(r) / rel
                if p.is_file():
                    return str(p)
    for name in ("brave-browser", "google-chrome", "chromium", "chromium-browser", "microsoft-edge"):
        found = shutil.which(name)
        if found:
            return found
    return None


# ---------------------------------------------------------------- DaemonServiceAdapter
def install_autostart_service(base_dir: Path, python_exe: Path | None = None) -> tuple[bool, str]:
    """Install OS-native user background daemon (launchd / systemd / Task Scheduler)."""
    fam = os_family()
    py = str(python_exe or Path(sys.executable))
    script = str((base_dir / "web.py").resolve())
    try:
        if fam == "macos":
            agents_dir = Path.home() / "Library" / "LaunchAgents"
            agents_dir.mkdir(parents=True, exist_ok=True)
            plist_path = agents_dir / "com.gemini-agent.harness.plist"
            log_dir = data_dir() / "logs"
            log_dir.mkdir(parents=True, exist_ok=True)
            payload = {
                "Label": "com.gemini-agent.harness",
                "ProgramArguments": [py, script],
                "WorkingDirectory": str(base_dir.resolve()),
                "RunAtLoad": True,
                "KeepAlive": {"SuccessfulExit": False},
                "StandardOutPath": str(log_dir / "harness.out.log"),
                "StandardErrorPath": str(log_dir / "harness.err.log"),
                "EnvironmentVariables": {"PATH": os.environ.get("PATH", "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin")},
            }
            with plist_path.open("wb") as fh:
                plistlib.dump(payload, fh)
            return True, f"Created macOS LaunchAgent at {plist_path}"

        if fam == "windows":
            r = subprocess.run(
                [
                    "schtasks", "/Create", "/TN", "GeminiAgentHarness",
                    "/TR", f'"{py}" "{script}"',
                    "/SC", "ONLOGON", "/F",
                ],
                capture_output=True, text=True, timeout=15,
            )
            if r.returncode == 0:
                return True, "Registered Windows Task Scheduler logon task 'GeminiAgentHarness'."
            return False, (r.stderr or r.stdout or "schtasks failed")[:200]

        # Linux systemd --user
        unit_dir = Path.home() / ".config" / "systemd" / "user"
        unit_dir.mkdir(parents=True, exist_ok=True)
        unit_path = unit_dir / "gemini-agent.service"
        unit_path.write_text(
            f"[Unit]\nDescription=Gemini Agent (Cross-Platform Harness)\nAfter=network-online.target\n\n"
            f"[Service]\nWorkingDirectory={base_dir.resolve()}\nExecStart={py} {script}\n"
            f"Restart=on-failure\nRestartSec=5\n\n[Install]\nWantedBy=default.target\n",
            encoding="utf-8",
        )
        if shutil.which("systemctl"):
            subprocess.run(["systemctl", "--user", "daemon-reload"], capture_output=True, timeout=10)
            subprocess.run(["systemctl", "--user", "enable", "--now", "gemini-agent.service"], capture_output=True, timeout=10)
        return True, f"Installed systemd user unit at {unit_path}"
    except Exception as e:
        return False, f"Autostart setup error: {e}"


# ---------------------------------------------------------------- Workspace Validation
UNSAFE_ROOTS = {
    "/", "/etc", "/usr", "/bin", "/sbin", "/System", "/Library", "/Windows",
    "C:\\", "C:\\Windows", "C:\\Program Files", "C:\\Program Files (x86)",
}


def validate_workspace_path(raw_path: str) -> dict:
    """Validate candidate workspace directory across Linux, Windows, and macOS."""
    raw = (raw_path or "").strip()
    if not raw:
        return {"ok": False, "error": "Workspace path cannot be empty."}
    try:
        p = Path(raw).expanduser().resolve()
    except Exception as e:
        return {"ok": False, "error": f"Invalid path: {e}"}

    norm = str(p)
    warnings = []
    if norm in UNSAFE_ROOTS or (len(p.parts) <= 1):
        return {"ok": False, "error": f"Refusing system root path '{norm}'. Choose a dedicated project or workspace directory."}
    if p == Path.home().resolve():
        warnings.append("Using your entire home directory exposes many files; credential folders remain protected, but a subfolder is recommended.")

    exists = p.exists()
    if exists and not p.is_dir():
        return {"ok": False, "error": "Path exists but is not a directory."}

    writable = False
    probe_dir = p if exists else p.parent
    try:
        writable = probe_dir.exists() and os.access(probe_dir, os.W_OK)
    except OSError:
        writable = False

    free_gb = None
    try:
        target = p if exists else (p.parent if p.parent.exists() else Path.home())
        free_gb = round(shutil.disk_usage(target).free / (1024 ** 3), 2)
        if free_gb < 0.5:
            warnings.append(f"Low disk space ({free_gb} GB available).")
    except OSError:
        pass

    return {
        "ok": writable or not exists,
        "resolved": norm,
        "exists": exists,
        "writable": writable,
        "free_gb": free_gb,
        "warnings": warnings,
        "error": None if (writable or not exists) else "Directory is not writable by the current user.",
    }
