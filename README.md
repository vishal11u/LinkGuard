# LinkGuard

**LinkGuard** is a real-time Manifest V3 Chrome Extension and interactive web workbench that protects users from phishing, Unicode homograph (lookalike) domains, piracy traps, clickjacking overlays, malvertising, and delayed browser attacks—paired with AI-assisted explanations, a 7-day risk heatmap, and optional cloud history sync.

---

## Features

### 3 Real-Time Defense Layers
- **Layer 1 — URL & Domain Guard (`background.ts` + `riskEngine.ts`)**
  - Checks local Allow/Block lists first and caches evaluations for 24 hours.
  - Detects Punycode (`xn--`) hostnames and mixed-script homographs (e.g., Cyrillic lookalikes inside `xn--80ak6aa92e.com`).
  - Flags `@` userinfo tricks (`https://amazon.com@evil.com`).
  - Extracts and highlights the true root domain (**eTLD+1**) so users aren't fooled by deceptive subdomains (`amazon.com.secure-login.xyz`).
  - Detects typosquatting and combosquatting against major brands using Levenshtein distance.
  - Optional RDAP lookup (`https://rdap.org/domain/{domain}`) flags newly registered domains (< 30 days old).
- **Layer 2 — Live Page & Piracy Trap Guard (`content.ts`)**
  - Detects password, OTP, and credit card harvesting fields on suspicious or new domains.
  - Flags cross-domain `<form action="...">` submissions sending sensitive data elsewhere.
  - Checks `document.title` vs. root domain brand mismatches.
  - Scans for scareware wording and detects/neutralizes invisible clickjacking overlays.
- **Layer 3 — Delayed-Attack & Download Guard (`background.ts` + `pageGuard.ts`)**
  - Monitors downloads for risky extensions and double-extension decoys (e.g., `movie.mp4.exe`).
  - Watches untrusted pages for aggressive `Notification.requestPermission()` prompts and suspicious clipboard writes (ClickFix/wallet-swap attempts).
  - Supports optional VirusTotal v3 deep scans.

### AI-Assisted Safety Tools
- **LinkGuard AI Brief (`Explain Site`):** Plain-English breakdown of why a URL was flagged, suspected brand impersonation, confidence score, and next step.
- **AI Advisor Chat:** Streaming Q&A grounded in the currently inspected site and signals.
- **AI Scam & Message Inspector (`Scam Check`):** Paste suspicious SMS, email, WhatsApp, or ClickFix prompts to detect urgency lures, spoofed brands, and exact quoted red flags.

### 7-Day Risk Heatmap
- Interactive Recharts matrix heatmap (`7 days × 6 four-hour blocks`) showing scan volume, peak risk score, top trigger category, and live current block.
- Toggle between **All** and **Risk** (`score ≥ 30`) directly inside the popup.

### Free Guest Tier & Cloud Sync (Firebase)
- **Guest access:** Every user gets **5 free active checks** (URL scans, Deep Scans, AI Explanations, AI Advisor questions, and AI Message checks) without signing in.
- **Google Sign-In:** After 5 free checks (or anytime via **Sign In**), authenticate with Google to unlock unlimited checks and private cloud storage scoped strictly to your account:
  - Synced scan history & runtime activity logs (searchable, filterable, deletable, and CSV-exportable)
  - Synced Allow/Block lists and protection preferences
  - Saved heatmap and History/Logs filter selections
  - 7-day risk heatmap telemetry buckets

---

## How to Use

### Web Workbench
1. **Live Popup:** Enter any URL and click **Scan URL**, choose a preset attack scenario, or trigger Layer 2 & 3 traps to see the `380px` extension popup react in real time.
2. **Scam Check:** Select a sample scam message or paste your own text and click **Scan with AI**.
3. **History:** Sign in with Google to view, search, filter, re-scan, delete, or export your saved scans and activity logs as CSV.
4. **Warning Page:** Preview the full-page high-risk interstitial with one-click **Ask AI Why**, **Go Back Safely**, and **Trust This Site**.
5. **How to Use & Setup Guide:** Review score bands, account limits, and Chrome extension install instructions anytime from the navigation bar or footer.

### Risk Score Guide
| Score | Level | Meaning |
| --- | --- | --- |
| `0–29` | **Safe** | No major phishing, lookalike, or trap indicators found. |
| `30–69` | **Caution** | Suspicious signals detected; verify the root domain before interacting. |
| `70–100` | **High Risk** | Strong phishing, homograph, hijacking, or trap indicators detected. |

---

## Build & Run

```bash
# Install dependencies
npm install

# Run full-stack dev server (Express + Vite on port 3000)
npm run dev

# Build web app + MV3 Chrome Extension into dist/
npm run build

# Type-check codebase
npm run lint
```

### Load as a Chrome Extension (Manifest V3)
1. Run `npm install && npm run build`.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the generated **`dist/`** folder.
4. Pin **LinkGuard** to your toolbar to monitor the live risk badge as you browse.

---

## Safe Verification Test Cases
- **Homograph / Punycode:** `https://xn--80ak6aa92e.com` (flags 5 Cyrillic lookalike characters mimicking `apple.com`)
- **Subdomain Spoof:** `https://amazon.com.secure-login.xyz` (extracts true root domain `secure-login.xyz`)
- **Userinfo `@` Trick:** `https://amazon.com@evil.com` (extracts true destination `evil.com`)
- **Clean Site:** `https://github.com` (baseline safe evaluation)
- **Double-Extension Download:** `movie.mp4.exe` (flagged & paused automatically)

---

## Project Structure

```text
manifest.json                # MV3 extension manifest
server.ts                    # Express server + Gemini AI proxy routes
firestore.rules              # Hardened owner-isolated Firestore rules
firebase-blueprint.json      # Firestore entity & path blueprint
src/
  App.tsx                    # Interactive workbench shell & footer
  background/background.ts   # MV3 service worker
  content/content.ts         # Isolated DOM scanner & warning modal
  content/pageGuard.ts       # MAIN world permission/clipboard monitor
  engine/
    brands.ts                # Brand list, Punycode decoder, homoglyph & eTLD+1 helpers
    riskEngine.ts            # 0–100 weighted scoring engine
    riskHistory.ts           # Rolling 7-day × 6-slot heatmap storage
    storage.ts               # Storage wrapper, cache, RDAP & VirusTotal helpers
    aiClient.ts              # Client wrappers for /api/ai/*
  firebase/
    config.ts                # Firebase app, Auth & Firestore init
    errors.ts                # Structured Firestore error handling
    userStore.ts             # Typed Firestore CRUD & bounded queries
  context/AuthContext.tsx    # Google Sign-In & 5-free-checks guest quota
  popup/PopupApp.tsx         # 380px extension popup UI
  popup/SettingsPanel.tsx    # Rules, toggles & Allow/Block list editor
  warning/WarningView.tsx    # Full-page high-risk warning interstitial
  components/
    HowToUseView.tsx         # In-app How to Use guide page
    HistoryLogsView.tsx      # Cloud scan history, logs, filters & CSV export
    MessageScanner.tsx       # AI Scam & Message Inspector
    RiskHeatmap.tsx          # Recharts 7-day risk heatmap
    AuthGateModal.tsx        # Google Sign-In gate modal
    PixelAssets.tsx          # Offline SVG pixel score, shields & accent strip
```

---

## Environment Variables
Configure secrets in `.env` (never commit secrets or expose them in client code):
- `GEMINI_API_KEY`: Used server-side inside `server.ts` for `/api/ai/*` routes.
- `APP_URL`: Runtime host URL.

> Note: Before deploying broadly to production, review `firestore.rules` to verify all access controls match your deployment requirements.
