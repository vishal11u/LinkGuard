# LinkGuard — Project Overview

**LinkGuard** is a modern, AI-assisted browser security extension and companion web workbench designed to protect everyday users from phishing, lookalike domains, deceptive downloads, and hidden web traps—right as they browse.

Rather than relying on static blocklists alone, LinkGuard combines instant on-device risk analysis, live page behavior monitoring, customizable wildcard rules, and plain-English AI explanations so anyone can tell whether a link or message is safe in seconds.

---

## The Problem We Are Solving

Modern online scams no longer look like obvious spam. Everyday internet users face threats that traditional browser warnings routinely miss:

- **Lookalike & homograph links:** Attackers register domains using foreign alphabet characters that look visually identical to trusted brands.
- **Deceptive subdomains & link tricks:** Phishing pages hide their real destination behind familiar brand names placed in front of a malicious domain or inside sneaky link formatting.
- **Fake login pages & hidden page traps:** Malicious sites mimic well-known portals, overlay invisible clickjacking layers, or trigger aggressive scareware messages.
- **Delayed & download-based attacks:** Dangerous files disguised with double extensions (such as a video file ending in an executable) and clipboard-hijacking prompts bypass quick first impressions.
- **Confusing security jargon:** Even when a site is flagged, most tools show cryptic technical errors instead of explaining *why* a link is dangerous and *what to do next*.

Because these attacks happen fast and target ordinary people—students, shoppers, remote workers, and small teams—there is a growing need for protection that is **real-time, transparent, easy to understand, and lightweight**.

---

## What LinkGuard Does

LinkGuard provides both a **real-time browser extension** and an **interactive web workbench**, giving users protection during daily browsing as well as a safe space to inspect suspicious links and messages on demand.

### 1. Three-Layer Real-Time Protection
- **URL & Domain Guard:** Immediately inspects the true root domain behind every link, spots deceptive formatting, decodes internationalized lookalike characters, checks brand-impersonation patterns, and optionally checks domain age to flag newly created sites.
- **Live Page & Trap Guard:** Monitors pages for credential-, OTP-, and card-harvesting forms, cross-site form submissions, title-versus-domain mismatches, scareware wording, and invisible clickjacking overlays.
- **Delayed-Attack & Download Guard:** Watches downloads for risky file types and double-extension decoys, flags aggressive notification prompts and suspicious clipboard hijacking attempts, and supports optional deep reputation scanning.

### 2. Clear 0–100 Risk Scoring
Every inspected site receives a simple, animated **0–100 risk score** categorized into three human-friendly levels:
- **Safe (0–29):** No major phishing, lookalike, or trap indicators found.
- **Caution (30–69):** Suspicious signals detected; double-check the true domain before entering details.
- **High Risk (70–100):** Strong signs of phishing, impersonation, hijacking, or hidden traps.

When a page crosses into high risk, LinkGuard presents a clear warning experience with options to go back safely, ask AI why it was flagged, or manually trust the site.

### 3. AI-Assisted Safety Tools
- **Instant Site Brief:** Translates technical warning signals into a short, plain-English summary highlighting any suspected brand impersonation, confidence level, and recommended next step.
- **Interactive Security Advisor:** Lets users ask follow-up questions about the current site in natural language and receive contextual guidance.
- **Scam & Message Inspector:** Allows users to paste suspicious emails, text messages, chat prompts, or pop-up instructions to uncover urgency lures, spoofed brands, and exact red flags.

### 4. Visual 7-Day Risk Heatmap
An interactive heatmap inside the popup summarizes browsing safety trends across the past 7 days, breaking down scan volume, peak risk scores, and dominant threat categories—with a quick toggle to focus strictly on risky visits.

### 5. Custom Wildcard Blocklist & Allowlist
Users stay in full control of their browsing policy with manual rules that support exact domains and safe wildcard patterns (for covering entire families of subdomains or recurring suspicious names). Rules can be tested live, searched, filtered, edited, moved between lists, imported in bulk, or exported for backup.

### 6. Flexible Access: Guest Mode & Cloud Sync
- **Try without signing in:** Every visitor gets **5 free active checks** (URL scans, deep scans, AI explanations, advisor questions, and message checks) right away with no account required.
- **Optional Google Sign-In:** Signing in unlocks unlimited checks and syncs personal security preferences, custom domain rules, saved filters, scan history, activity logs, and heatmap trends securely across sessions.

---

## Technology Stack & Why We Chose It

Every technology in LinkGuard was chosen to balance **speed, browser compatibility, user privacy, and a clean modern experience**:

| Technology | Role | Why We Use It |
| --- | --- | --- |
| **Chrome Extensions (Manifest V3)** | Core browser protection platform | Industry-standard, secure extension architecture supported across Chrome, Edge, Brave, and other Chromium browsers with strict permission boundaries. |
| **React** | Interactive user interface | Enables a fast, responsive popup, warning screen, rules manager, and web workbench with smooth state updates and animations. |
| **TypeScript** | Application language | Catches mistakes early and keeps risk-scoring rules, security checks, and synced data structures reliable and maintainable. |
| **Vite** | Build & packaging system | Delivers near-instant bundling for both the web workbench and the ready-to-load browser extension package. |
| **Tailwind CSS** | Styling & visual design | Keeps the interface sharp, lightweight, accessible, and consistent across desktop, mobile, and the compact extension popup. |
| **Recharts** | Security analytics visualization | Powers the interactive 7-day risk heatmap so users can spot patterns and spikes at a glance. |
| **Lucide Icons** | Visual iconography | Provides crisp, lightweight, unmistakable icons for alerts, rules, and controls. |
| **Express (Node.js)** | Secure backend server | Serves the web app and acts as a secure server-side proxy for AI requests so private credentials never reach the browser. |
| **Google Gemini AI** | Intelligent explanations & scam analysis | Turns complex phishing signals and suspicious messages into clear, human-readable safety advice and conversational guidance. |
| **Firebase Authentication & Cloud Firestore** | User accounts & cloud sync | Offers seamless Google Sign-In and strictly isolated per-user storage for history, logs, filters, preferences, and custom rules. |
| **RDAP (Domain Registration Protocol)** | Optional domain-age checks | Public, standardized way to spot freshly registered domains commonly used in short-lived phishing campaigns. |
| **VirusTotal (Optional, user-supplied)** | Optional deep threat reputation | Lets power users run secondary multi-engine checks using their own personal key when they want extra verification. |

---

## Privacy & Security Principles

- **On-device first:** Core URL, lookalike, page-trap, and download checks happen directly in the browser without sending every page you visit to a third-party server.
- **No exposed secrets:** Server-side AI credentials stay strictly on the server—never embedded inside the browser interface.
- **Strict account isolation:** When signed in, each user's scan history, logs, rules, and preferences are locked strictly to their own account.
- **Transparent decisions:** Instead of opaque "blocked" screens, LinkGuard highlights the exact reason, root domain, or matched custom rule behind every alert.
- **User control:** Users can pause protection, trust or block any domain, manage wildcard rules, export records, or clear their history at any time.

---

## Why LinkGuard Matters & Who It Helps

- **Everyday users & families:** Stops deceptive shopping, banking, and delivery scams before credentials or payment details are entered.
- **Students & researchers:** Flags suspicious download decoys, piracy traps, and fake login redirects while browsing unfamiliar resources.
- **Remote workers & small teams:** Adds an accessible safety layer for links received via email, chat apps, and social platforms—plus clear logs and custom rule lists.
- **Security learners & open-source contributors:** Demonstrates real-world phishing detection, visual risk scoring, and privacy-conscious AI assistance in an approachable, open project.

---

## Getting Involved & Open Source

LinkGuard is built openly to help make the web safer and clearer for everyone. Feedback, bug reports, threat-detection ideas, and community contributions are welcome on GitHub:

**[github.com/vishal11u/LinkGuard](https://github.com/vishal11u/LinkGuard)**
