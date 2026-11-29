# gemini-agent

Agente AI locale **cross-platform (Linux, macOS, Windows)** costruito attorno alle API di **Gemini** (piano gratuito di Google AI Studio), con fallback automatico su altri modelli/provider (**Ollama** locale, **Groq**, **OpenRouter**), verifica deterministica anti-allucinazioni e controllo umano (*human-in-the-loop*).

Lavora su una cartella o progetto del tuo PC: legge/modifica file, mostra diff Git, esegue comandi (con la tua conferma), cerca sul web, delega 2-3 sotto-agenti in parallelo e si usa da **app desktop nativa (Tauri v2)**, **dashboard web** (browser o telefono via Tailscale) oppure **terminale CLI**.

Tutti i segreti restano **solo in memoria** nel **Keyring nativo del sistema** (macOS Keychain, Windows Credential Manager, Linux Secret Service) oppure in **Infisical** — mai salvati in chiaro nei file di configurazione.

---

## Anteprima dell'interfaccia

### Agent-Coding Dashboard (macOS Aqua Dark — Monaco DiffEditor, PTY Console & Verifica Deterministica)
![Agent-Coding Dashboard Dark](docs/screenshots/dashboard-dark.png)

### Adattamento automatico al sistema operativo (Windows 11 Fluent Light)
![Agent-Coding Dashboard Windows Light](docs/screenshots/dashboard-windows-light.png)

### Onboarding Wizard guidato (7 passi)
| Benvenuto & Tema adattivo OS | Modelli, Fallback Ollama & Secret Vault |
|---|---|
| ![Onboarding Wizard Welcome](docs/screenshots/onboarding-wizard.png) | ![Onboarding Wizard Models](docs/screenshots/onboarding-models.png) |

---

## Anteprima dell'interfaccia

### Agent-Coding Dashboard (macOS Aqua Dark — Monaco DiffEditor, PTY Console & Verifica Deterministica)
![Agent-Coding Dashboard Dark](docs/screenshots/dashboard-dark.png)

### Adattamento automatico al sistema operativo (Windows 11 Fluent Light)
![Agent-Coding Dashboard Windows Light](docs/screenshots/dashboard-windows-light.png)

### Onboarding Wizard guidato (7 passi)
| Benvenuto & Tema adattivo OS | Modelli, Fallback Ollama & Secret Vault |
|---|---|
| ![Onboarding Wizard Welcome](docs/screenshots/onboarding-wizard.png) | ![Onboarding Wizard Models](docs/screenshots/onboarding-models.png) |

---

## Architettura del progetto

| Percorso | Ruolo |
|---|---|
| `agent.py`, `llm.py`, `usage.py` | Loop dell'agente, sotto-agenti paralleli, limitatore RPM, fallback multi-provider e contatore quote (reset Pacifico) |
| `tools.py`, `mcp_client.py` | Strumenti file/shell/git/web/desktop/PDF e client MCP minimale via `stdio` (whitelist esplicita) |
| `verifica.py`, `audit.py` | Verifica deterministica anti-allucinazioni, registro immutabile (`audit.jsonl`) e kill-switch persistente **Blocca tutto** |
| `allegati.py`, `voce.py` | Gestione sicura immagini (senza EXIF/GPS), PDF, file di testo e trascrizione vocale (`ffmpeg` + Gemini) |
| `platform_layer.py` | **Platform Abstraction Layer (PAL)** cross-platform: OS/tema, Keyring + Infisical, PTY (`pty`/`winpty`), telemetria (`psutil`), screenshot, notifiche, launcher browser e daemon (`systemd`/`launchd`/Task Scheduler) |
| `web.py`, `harness_api.py` | Server Flask locale (`127.0.0.1:8765`), API v1 + API v2 REST/WebSocket (Onboarding Wizard, albero file, editor, Git, snippet, MCP, trace, PTY live) |
| `ui/` | UI adattiva **React + TypeScript + Tailwind + Radix UI + Monaco Editor + xterm.js** (Onboarding Wizard a 7 passi + Agent-Coding Dashboard) |
| `src-tauri/` | Shell desktop nativa **Tauri v2** (Rust) per `.app`/`.dmg` (macOS), `.msi` (Windows) e `.deb`/`.AppImage` (Linux) |
| `main.py` | Interfaccia a riga di comando (terminale) |
| `pagina.html` | UI web leggera originale (sempre disponibile su `/legacy`) |

---

## Installazione rapida (macOS, Windows, Linux)

### 1. Backend Python
Tutti i segreti restano **solo in memoria** nel **Keyring nativo del sistema** (macOS Keychain, Windows Credential Manager, Linux Secret Service) oppure in **Infisical** — mai salvati in chiaro nei file di configurazione.

---

## Architettura del progetto

| Percorso | Ruolo |
|---|---|
| `agent.py`, `llm.py`, `usage.py` | Loop dell'agente, sotto-agenti paralleli, limitatore RPM, fallback multi-provider e contatore quote (reset Pacifico) |
| `tools.py`, `mcp_client.py` | Strumenti file/shell/git/web/desktop/PDF e client MCP minimale via `stdio` (whitelist esplicita) |
| `verifica.py`, `audit.py` | Verifica deterministica anti-allucinazioni, registro immutabile (`audit.jsonl`) e kill-switch persistente **Blocca tutto** |
| `allegati.py`, `voce.py` | Gestione sicura immagini (senza EXIF/GPS), PDF, file di testo e trascrizione vocale (`ffmpeg` + Gemini) |
| `platform_layer.py` | **Platform Abstraction Layer (PAL)** cross-platform: OS/tema, Keyring + Infisical, PTY (`pty`/`winpty`), telemetria (`psutil`), screenshot, notifiche, launcher browser e daemon (`systemd`/`launchd`/Task Scheduler) |
| `web.py`, `harness_api.py` | Server Flask locale (`127.0.0.1:8765`), API v1 + API v2 REST/WebSocket (Onboarding Wizard, albero file, editor, Git, snippet, MCP, trace, PTY live) |
| `ui/` | UI adattiva **React + TypeScript + Tailwind + Radix UI + Monaco Editor + xterm.js** (Onboarding Wizard a 7 passi + Agent-Coding Dashboard) |
| `src-tauri/` | Shell desktop nativa **Tauri v2** (Rust) per `.app`/`.dmg` (macOS), `.msi` (Windows) e `.deb`/`.AppImage` (Linux) |
| `main.py` | Interfaccia a riga di comando (terminale) |
| `pagina.html` | UI web leggera originale (sempre disponibile su `/legacy`) |

---

## Installazione rapida (macOS, Windows, Linux)

### 1. Backend Python
```bash
python3 -m venv .venv
# Linux / macOS:
.venv/bin/pip install -r requirements.txt
# Windows (PowerShell):
# .venv\Scripts\pip install -r requirements.txt
```

### 2. Interfaccia Cross-Platform (Onboarding Wizard & Coding Dashboard)
Richiede **Node.js 20+**:
```bash
cd ui
npm install
npm run build
cd ..
```

### 3. App Desktop nativa Tauri v2 *(facoltativo)*
Richiede **Rust / Cargo** (e su Linux le dipendenze WebKitGTK di Tauri):
```bash
cd src-tauri
cargo run          # avvio rapido in modalita' desktop nativa
# oppure per creare l'installer nativo (.dmg / .msi / .deb / .AppImage):
# npx @tauri-apps/cli build
```

---

## Avvio

```bash
# Interfaccia web / Onboarding Wizard (funziona anche al primo avvio senza segreti)
.venv/bin/python web.py                    # apri http://127.0.0.1:8765
.venv/bin/python web.py --finestra         # finestra dedicata (macOS, Windows, Linux)
.venv/bin/python web.py --servizio         # avvio automatico (launchd / Task Scheduler / systemd)

# Terminale CLI
.venv/bin/python main.py
.venv/bin/python main.py --ruolo ricercatore
.venv/bin/python main.py --resume <ID>
```

> Al **primo avvio** su `http://127.0.0.1:8765` si apre automaticamente l'**Onboarding Wizard** guidato a 7 passi. La vecchia UI leggera resta sempre accessibile su `http://127.0.0.1:8765/legacy`.

Esempi di obiettivi utili: *"riassumi tutti i PDF/markdown nel workspace in un indice"*, *"scrivi i test per questo codice e fai passare la suite"*, *"confronta 3 librerie per X cercando sul web e scrivi report.md"* (usa `delega_agenti`: un sotto-agente per libreria).

---

## Onboarding Wizard & Coding Dashboard

L'interfaccia si adatta automaticamente a **macOS (Aqua)**, **Windows 11 (Fluent)** e **Linux (GTK/Adwaita)**, sincronizzando tema chiaro/scuro/alto contrasto, scorciatoie (`⌘` vs `Ctrl`), controlli finestra e ordine dei pulsanti.

### Onboarding Wizard (7 passi)
1. **Welcome**: rilevamento OS, scelta tema (`System` / `Dark` / `Light` / `High Contrast`), anteprima look-and-feel OS, lingua e *reduced motion*.
2. **License & Data Boundaries**: licenza MIT e riepilogo trasparente di ciò che resta locale rispetto a ciò che viene inviato al provider cloud.
3. **Workspace & Runtime**: scelta del workspace predefinito (con validazione e blocco cartelle di sistema), whitelist di cartelle progetto aggiuntive e opzione avvio automatico.
4. **Models & Secret Vault**: scelta tra **OS Keyring** (immediato) o **Infisical Vault**, inserimento e test chiave Google AI Studio, rilevamento automatico dei modelli **Ollama** locali e chiavi opzionali (Groq, OpenRouter, Brave).
5. **Safety Guardrails**: politica conferme (`Strict` / `Balanced` / `Autonomous`), livello di verifica anti-allucinazioni e toggle opzionali (voce, automazione desktop).
6. **Provisioning & Verification**: barra di avanzamento con controlli reali su workspace, vault, provider, Git e PTY shell, con log dettagliato e retry.
7. **Complete**: riepilogo e avvio immediato della dashboard (con guida opzionale Tailscale).

### Agent-Coding Dashboard
* **Barra superiore**: selettore cartelle consentite, branch Git attivo, **Command Palette** (`⌘K` / `Ctrl+K`), stato modello/fallback e quota giornaliera, selettore tema/OS, riapertura Wizard e **Global Kill Switch**.
* **Sidebar sinistra (4 tab)**:
  * **Files**: albero del workspace con stati Git e lucchetti sui percorsi protetti.
  * **Git**: elenco modifiche, stage/unstage, apertura diff, commit e cronologia recente.
  * **Snippets**: raccolta di snippet e artefatti riutilizzabili, copiabili o inviabili nel prompt.
  * **MCP**: gestione dei server MCP `stdio` consentiti e delle whitelist per singolo strumento.
* **Area centrale (Monaco Editor)**: editor a schede con salvataggio (`⌘S`/`Ctrl+S`), vista **Diff side-by-side** contro `HEAD` con *Revert*, anteprima live per Markdown/HTML e azioni rapide AI (*Explain*, *Refactor*, *Tests*, *Audit/Fix*, *Save Snippet*).
* **Dock inferiore**: terminale interattivo **xterm.js** collegato al PTY reale via WebSocket (`/api/v2/ws/terminal`), preset di test con loop di correzione automatica e telemetria di sistema live.
* **Pannello Agente a destra**:
  * **Thread**: conversazione, log dei passi, badge di **verifica deterministica**, sintesi vocale e cronologia sessioni.
  * **Agents**: monitoraggio degli agenti paralleli e sotto-agenti.
  * **Trace**: debugger strutturato delle chiamate agli strumenti (argomenti, esito, errori).
  * **Audit**: registro filtrabile di tutte le azioni eseguite.
  * **Composer multimodale**: ruolo, modalità di conferma, menzioni `@file`, drag-and-drop allegati e dettatura vocale.
* **Barra conferme fissa in basso**: mostra comando o diff esatto con scorciatoie `Alt+Y` (Approva) / `Alt+N` (Rifiuta) e notifiche native di sistema.

---

## Segreti: OS Keyring oppure Infisical (Cloud EU)

Puoi gestire le chiavi in due modi (senza mai scriverle in chiaro su disco):

1. **OS Native Keyring (più rapido)**: configura le chiavi direttamente nello **Step 4 dell'Onboarding Wizard** — vengono salvate nel Portachiavi di macOS, Gestione Credenziali di Windows o Secret Service su Linux.
2. **Infisical Vault (sync multi-dispositivo)**:
   ```bash
   npm install -g @infisical/cli
   infisical login --domain=https://eu.infisical.com
   infisical init --project-id <ID> --domain https://eu.infisical.com
   ```
   Crea in Infisical (ambiente `dev`, vedi `config.json`) i segreti:

   | Nome | Cosa |
   |---|---|
   | `GEMINI_API_KEY` | Chiave di Google AI Studio |
   | `BRAVE_API_KEY` | *(facoltativo)* Brave Search API: se presente, `web_search` la usa per prima |
   | `AGENT_WEB_TOKEN` | *(facoltativo al primo avvio locale)* password >=16 caratteri per l'accesso remoto via web |
   | `GROQ_API_KEY` / `OPENROUTER_API_KEY` | *(facoltativi)* provider di riserva compatibili OpenAI |

> Da CLI (`main.py`), se Infisical non risponde o la chiave manca, il programma si ferma con un messaggio chiaro senza chiedere segreti in chiaro. I segreti non vengono mai iniettati come variabili d'ambiente nei comandi shell dell'agente.

---

## Verifica automatica (anti-allucinazioni) e test

Ogni risposta viene confrontata con ciò che gli strumenti hanno **davvero** eseguito (`verifica.py`, regole deterministiche fisse, nessun modello aggiuntivo): se il modello afferma *"ho creato il file X"* ma la scrittura non risulta riuscita o il file non esiste, riceve una contestazione e deve eseguire l'azione o correggersi (max 2 tentativi). Dopo ogni scrittura/modifica/cancellazione il file viene riletto e verificato.

I controlli sono tarabili per modello in `config.json`:

```json
"verifica": {
  "predefinito": "rigida",
  "modelli": {
    "gemini-3.6-flash": "base",
    "il-tuo-modello-forte": "nessuna"
  }
}
```

- `rigida`: azioni dichiarate, file, azioni sullo schermo (richiede screenshot dopo l'ultimo click), testi digitati + regole extra nel prompt.
- `base`: solo azioni e file dichiarati.
- `nessuna`: nessun controllo e nessuna richiesta extra.

### Eseguire i test
```bash
# Suite completa (deterministica, offline)
.venv/bin/python -m unittest discover -s tests -v

# Solo test cross-platform PAL + API v2
.venv/bin/python -m unittest tests/test_platform_and_harness.py -v

# Typecheck & build frontend React
cd ui && npm run build

# Verifica compilazione shell desktop Tauri v2
cd src-tauri && cargo check

# Prove oggettive sul modello di riserva (Ollama)
.venv/bin/python evals/qwen_eval.py --rep 3
```

---

## Allegati e Voce

* **Allegati (`allegati.py`)**: fino a 5 file per messaggio (10 MB ciascuno, 20 MB totali). Il tipo è rilevato dai byte reali del file. Le immagini vengono ricodificate in JPEG (rimuovendo EXIF e GPS) e ridotte a 2048 px. Gemini legge immagini e PDF nativamente; i modelli locali come Qwen leggono immagini (visione) e PDF tramite `pdftotext`/`pypdf` (o prime pagine come JPEG se scansionati). Gli allegati scadono dopo 14 giorni. Lo strumento `estrai_testo` legge un PDF nel workspace.
* **Voce (`voce.py`)**: microfono nel composer → registrazione convertita con `ffmpeg` (WAV 16 kHz mono) e trascritta da Gemini (1 richiesta per messaggio). Sintesi vocale (*Speak*/*Ascolta*) tramite browser. Su mobile richiede HTTPS (es. Tailscale).

---

## Controllo del PC, Accessibilità e Pacchetti

* **Cross-platform (`platform_layer.py` + `tools.py`)**: `stato_pc`, `apri` e `screenshot` funzionano su macOS, Windows e Linux tramite il PAL.
* **Interfaccia per NOME su Linux (AT-SPI)**: `ui_elenca` e `ui_azione` (`scripts/atspi_helper.py`) leggono e cliccano elementi UI per nome senza indovinare coordinate (`controlla_input` via `xdotool` resta l'ultima risorsa). Per app Chromium/Electron su Linux: `gsettings set org.gnome.desktop.interface toolkit-accessibility true`. Non legge mai i campi password.
* **Installare pacchetti su Linux (`sudo` controllato)**: `sudo` nella shell resta sempre bloccato. Lo strumento `installa_pacchetto` (che chiede **sempre** conferma, anche in modalità `tutto`) si abilita una volta sola con:
  ```bash
  sudo bash scripts/abilita_installazione_pacchetti.sh
  # per rimuovere: sudo bash scripts/abilita_installazione_pacchetti.sh --rimuovi
  ```

---

## Modalità di conferma, Cartelle e Git

* **Modalità di conferma**: **Strict (`chiedi`)**, **Balanced (`comodo`)** (solo comandi di sola lettura innocui e sovrascritture nel workspace partono da soli), **Autonomous (`tutto`)**. In ogni modalità restano sempre bloccati `sudo`, `rm` su percorsi radice, `mkfs`, `dd`, `curl | sh`, ecc., e `git push` richiede **sempre** conferma esplicita.
* **Altre cartelle di lavoro (`config.json` → `cartelle`)**: elenco chiuso di percorsi consentiti (`{"mio-progetto": "/percorso/assoluto"}`). Il browser può scegliere solo tra le voci configurate.
* **Git**: `status`, `diff`, `log`, `add`, `commit`, `push` lavorano sul repository scelto senza esporre credenziali al modello e impedendo qualsiasi modifica diretta a `.git/`.

---

## Accesso da fuori (telefono) con Tailscale

Non aprire porte sul router e non usare `--host 0.0.0.0`. Il server resta in ascolto solo su `127.0.0.1:8765`.
1. Installa **Tailscale** sul PC e sul telefono con lo stesso account.
2. Con `web.py` avviato esegui:
   ```bash
   tailscale serve --bg 8765
   ```
   *(Non usare `funnel`, che esporrebbe la pagina a internet.)*
3. Dal telefono apri `https://<nome-pc>.<tuo-tailnet>.ts.net` ed entra con `AGENT_WEB_TOKEN`.

---

## Strumenti MCP (Model Context Protocol)

`mcp_client.py` è un client minimale (`stdio`, zero dipendenze esterne), **spento di default**. Si configura dalla tab **MCP** nella dashboard oppure in `config.json`:

```json
"mcp": {
  "attivo": true,
  "server": {
    "nome": {
      "comando": ["/percorso/server"],
      "strumenti": ["leggi_qualcosa"]
    }
  }
}
```

Ogni server parte con ambiente minimale (senza segreti), espone solo gli strumenti esplicitamente consentiti, richiede conferma per ogni chiamata e i suoi output sono marcati come dati non fidati.

---

## Sotto-agenti, Quote e Sicurezza

* **Quota e fallback**: limitatore globale `requests_per_minute`, retry con backoff su `429`/`5xx`, passaggio automatico a `fallback_model` e poi ai provider di riserva configurati (`ollama`, `groq`, `openrouter`). Limiti del piano gratuito verificati il 2026-11-26: `gemini-3.5-flash-lite` (default, 500 RPD), `gemini-3.6-flash` (riserva, 20 RPD). Controlla `config.json` e `aistudio.google.com/rate-limit`.
* **Sicurezza**:
  * Operazioni su file confinate al workspace; cartelle/file sensibili (`.ssh`, `.config`, `.env`, `.git`, chiavi, codice dell'agente) sono protetti.
  * `fetch_url` blocca indirizzi locali/privati/CGNAT (difesa SSRF).
  * Le sessioni salvate e i log di audit oscurano i segreti con `[SEGRETO]`.
  * **Limite onesto**: la shell non è una sandbox completa — leggi sempre i comandi prima di approvare.

### Aggiungere uno strumento nuovo
In `tools.py`: aggiungi `def nome(ctx, ...) -> str`, descrivi lo schema in `DECLARATIONS` e registrala in `TOOLS`. Se serve un segreto, leggilo in memoria tramite `platform_layer.SecretVaultAdapter` o `secrets_infisical.get_secret`.
