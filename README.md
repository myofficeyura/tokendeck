# tokendeck

**One local-first dashboard for your AI subscription quotas, credit overflow, API-equivalent savings, and smart tool routing — across Claude Code, Codex, Antigravity, and Gemini.**

[![MIT License](https://img.shields.io/badge/license-MIT-zinc.svg)](LICENSE)
[![100% Local](https://img.shields.io/badge/privacy-100%25%20local-emerald.svg)](#100-local--private)
[![Cross-Platform](https://img.shields.io/badge/os-Windows%20%7C%20macOS%20%7C%20Linux-zinc.svg)](#quickstart)

---

## Preview

<!-- Screenshot placeholder: capture Demo Mode and save to docs/hero-screenshot.png, then uncomment:
![tokendeck dashboard hero screenshot](docs/hero-screenshot.png)
-->

<!-- Demo clip placeholder: save a short Demo Mode GIF/video loop to docs/tokendeck-demo.gif -->
> **Preview coming soon:** Run with `--demo` to explore Demo Mode, Smart Tool Routing fallback, Display Modes, Privacy Shield, and PNG Usage Card export immediately.

---

## Quickstart (Under 30 Seconds)

### Option 1: One-Line Launch from GitHub

```bash
npx github:myofficeyura/tokendeck
```

Starts a local server bound strictly to `127.0.0.1:3847` and opens `http://localhost:3847` in your browser automatically.

Useful CLI flags:

```bash
npx github:myofficeyura/tokendeck --demo       # Launch directly with showcase data
npx github:myofficeyura/tokendeck --port 4000  # Bind to a custom local port
npx github:myofficeyura/tokendeck --no-open    # Start server without opening the browser
```

### Option 2: Clone and Run Locally

```bash
git clone https://github.com/myofficeyura/tokendeck.git
cd tokendeck
npm install
npm run build
npm start
```

Or run in development mode:

```bash
npm run dev
```

---

## How Pools Are Modeled

`tokendeck` tracks the actual quota relationships between tools so you never get surprised by credit burn:

| Provider | Pool Type | Relationship |
|---|---|---|
| **Claude + Claude Code** | `Shared Pool` | Shares one rolling 5-hour window, weekly cap, and Extra Credits overflow balance. |
| **ChatGPT + Codex** | `Shared Pool` | Shares one rolling 5-hour window, weekly cap, and Extra Credits overflow balance. |
| **Antigravity** | `Independent Pool` | Completely separate from the standalone Gemini app. Tracks **Gemini Models** and **Claude / GPT Models** as two independent sub-quotas. |
| **Gemini** | `Independent Pool` | Standalone Gemini usage pool. Exhausting Antigravity does **not** affect Gemini, and vice versa. |

---

## Cross-Platform Local Detection Matrix

Zero private APIs. Zero background browser scraping. All paths are resolved dynamically with `os.homedir()` and `path.join()` on Windows, macOS, and Linux.

| Provider | Default Local Path | Auto-Detected from Disk | Manual Sync |
|---|---|---|---|
| **Claude / Claude Code** | `~/.claude/projects/**/*.jsonl` | Token counts (5h & 7d), model breakdown, cache read/write, session count, sparkline, heatmap, estimated API value | Exact 5h/weekly %, reset timer, Extra Credits balance |
| **ChatGPT / Codex** | `~/.codex/sessions/**/*.jsonl` & `~/.codex/archived_sessions/` | Token counts, model breakdown, session count, heatmap, estimated API value, plus exact `rate_limits` (5h/weekly %, reset timers, credits, plan) when present in logs | Override limits/credits or custom path anytime |
| **Antigravity** | `~/.gemini/antigravity/` (`conversations/`, `brain/`, optional `quota_snapshot.json`) | Local 7d session activity & 5h sparkline metadata; dual sub-quotas if `quota_snapshot.json` is supplied | Gemini Models & Claude/GPT Models sub-quota %, reset timers, Extra Credits |
| **Standalone Gemini** | Optional `~/.tokendeck/gemini_quota.json` | Optional custom JSON snapshot only | 1-click manual quota %, reset timer & credits drawer |

---

## Key Features

- **Simple / Detailed Toggle** — Defaults to **Detailed** with full analytics; flip one top-bar switch off for **Simple Mode** (calm, numbers-only cards, slim bars, reset timers, and a 1-line "Use now" strip).
- **Zero-Config Start** — Run one command and all 4 cards come alive immediately: Codex auto-syncs exact local `rate_limits`, Claude and Antigravity auto-estimate from your local logs/activity, and standalone Gemini starts ready.
- **Date-Aware Promo Multipliers** — Tracks time-limited usage boosts (including Claude's **Holiday 2x Promo** through Jan 3, 2027 4:00 PM PT), scaling bars automatically while active and reverting to normal `1x` the instant the promo expires. Toggle or add promos anytime in Settings.
- **2-Second Smart Paste & 1-Tap Calibrate** — No tedious forms. Paste raw text from `/usage` or your plan page to auto-extract `%`, reset timer, weekly cap, and credits — or click `0%` / `50%` / `85%` / `100%` in one tap.
- **Unified Pool & Quota View** — Shared vs. Independent tags, Antigravity dual sub-bars, 5-hour rolling countdowns, weekly cap bars, amber/crimson `Using Credits` overflow alert, and API-equivalent savings badge.
- **Display Mode Switcher** — Global toggle (`Both`, `%`, `$`, `Slim`) plus per-provider overrides.
- **Smart Tool Routing ("Best Tool Right Now")** — Maps *Coding*, *UI / UX*, *Brainstorming*, and *Research & Long Context* to your preferred primary tool and automatically promotes the healthiest fallback when a pool depletes or burns paid credits.
- **7-Day Heatmap & Burn-Rate Insights** — Provider-filterable activity heatmap plus SVG sparklines and estimated runway before credit overflow.
- **85% Warning & Pool Reset Alerts** — Opt-in Web Notification API alerts (with non-blocking toast backup) when a pool approaches exhaustion or resets back to ready.
- **Privacy Shield** — One-click eye icon blurs real dollar balances, credit amounts, savings, and local file paths for safe screenshots and livestreams.
- **One-Click Shareable PNG Card** — Pure client-side HTML Canvas renderer for crisp `1200×630` (X / LinkedIn) and `1080×1080` (Instagram / TikTok) cards with privacy masking and a subtle GitHub watermark.
- **Command Palette (`Cmd/Ctrl + K`)** — Instant keyboard access to sync drawers, display modes, Demo Mode, Privacy Shield, PNG export, local paths, and log rescans.
- **One-Click Demo Mode** — Preloaded with realistic, always-live countdown showcase data for screenshots and videos.

---

## 100% Local & Private

- Strictly binds to `127.0.0.1` / `localhost` — never exposed to your LAN or the internet.
- Settings and manual syncs live exclusively in `~/.tokendeck/state.json`.
- Zero cloud accounts, zero remote databases, zero analytics, and zero external telemetry.
- Local log files are read strictly **read-only**; `tokendeck` never modifies your tool directories.

---

## License

[MIT](LICENSE)
