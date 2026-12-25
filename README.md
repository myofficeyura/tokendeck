# tokendeck

**100% local-first live quota dashboard for Claude Code, Codex, and Antigravity — calm, clutter-free, zero guesswork.**

[![MIT License](https://img.shields.io/badge/license-MIT-zinc.svg)](LICENSE)
[![100% Local](https://img.shields.io/badge/privacy-100%25%20local-emerald.svg)](#100-local--private)
[![Cross-Platform](https://img.shields.io/badge/os-Windows%20%7C%20macOS%20%7C%20Linux-zinc.svg)](#quickstart)

---

## Preview

### Home View (Exact Remaining %)
![tokendeck Home View](docs/hero-screenshot.png)

### Drill-Down Detail View (Phone-Settings Style)
![tokendeck Agent Detail View](docs/detail-view.png)

---

## Quickstart (One Command)

```bash
npx --yes github:myofficeyura/tokendeck
```

Starts a local server bound strictly to `127.0.0.1:3847` and opens `http://localhost:3847` automatically.

Optional flags:

```bash
npx --yes github:myofficeyura/tokendeck --demo                 # Preview showcase data
npx --yes github:myofficeyura/tokendeck --lan                  # Enable read-only Wi-Fi QR access for a second phone
npx --yes github:myofficeyura/tokendeck --usb                  # Connect plugged-in Android phone over USB (adb reverse)
npx --yes github:myofficeyura/tokendeck --tray                 # Launch native Windows system tray indicator
npx --yes github:myofficeyura/tokendeck --check-update         # Check GitHub for a newer version
npx --yes github:myofficeyura/tokendeck --install-claude-hook  # Link official Claude Code hook
npx --yes github:myofficeyura/tokendeck --port 4000            # Custom local port
npx --yes github:myofficeyura/tokendeck --no-open              # Don't auto-open browser
```

---

## How Each Agent Syncs Live (Zero Guesswork)

| Agent | Source | What Updates Automatically |
|---|---|---|
| **Claude Code** | Official `statusLine` stdin JSON hook (`~/.tokendeck/claude-hook.mjs`) | Exact 5h & weekly **% left**, reset timers. Newer live hook updates always override any past paste automatically. |
| **Codex** | Local `~/.codex/sessions/**/*.jsonl` (`event_msg.rate_limits`) | Exact 5h & weekly **% left**, reset timers & credits |
| **Antigravity** | Official `agy usage --json` CLI | Exact 5h & weekly **% left** for **Gemini Models** and **Claude / GPT Models** |

---

## Design & Features

- **Fullscreen Desk Mode & Wake Lock** — Click the Fullscreen icon (or press `F`) for a distraction-free display that keeps your monitor or phone awake automatically.
- **Second Phone Companion (Wi-Fi QR & USB Cable)** — Click the Phone icon in the header to turn any spare phone into a live read-only desk panel:
  - **Wi-Fi / QR:** Toggles a read-only LAN listener (settings & hooks stay locked to your PC) and generates a local scannable QR code.
  - **USB Cable (ADB):** Detects plugged-in Android phones, sets up `adb reverse tcp:3847 tcp:3847`, and opens `tokendeck` right on your phone.
  - **Fullscreen PWA:** Install via **Add to Home Screen** on Android or iOS for a dedicated always-on display.
- **Balanced 50/50 Split Deck** — Left half holds **Claude Code** (top, 2 bars) and **Codex** (bottom, 2 bars). Right half holds **Antigravity** (full height, 4 bars). Zero scroll on desktop, tablet, mobile landscape, and mobile portrait — with larger, easier-to-read text on phones.
- **Burn-Rate ETA & Live Tab Indicator** — Warns when a bar is burning fast enough to hit 100% before reset (`~42m to 100%`), updates the browser tab title & icon with your lowest remaining %, and supports a native Windows system tray (`--tray`).
- **Quiet Settings Extras** — Toggle **OLED Dim Mode** (pure black for overnight desk phones), **Sound Chime** alerts, **CSV/JSON Backup Export**, and on-demand **Check for Updates** cleanly inside Settings.
- **Instant Local Response** — Persistent file-index caching (`~/.tokendeck/file_index.json`), non-blocking Stale-While-Revalidate updates for `agy usage --json`, `localStorage` instant paint, and live SSE push (`/api/events`) keep dashboard loads instant.
- **Dual 5-Hour & Weekly Bars (8 Total)** — Claude Code (2 bars), Codex (2 bars), and Antigravity (4 bars: Gemini 5h/weekly + Claude/GPT 5h/weekly), each with a **time-interval pace marker** showing green (safe), amber (near/slightly ahead of time), or red (far ahead of time) — plus a red countdown alert when your current average pace won't finish remaining quota before reset.
- **Phone-Settings Drill-Down** — Tap any agent to slide into **Live Sync & Calibrate**, **Activity & Tokens** (`7D` · `30D` · `Lifetime` · `Custom` date range with daily tokens & sessions), and **Plan & Credits** with clean `← Back` navigation.
- **1:1 Share Card** — Exports crisp `1080×1080` square PNG cards featuring **total lifetime tokens & sessions** across every agent alongside exact `% left`.
- **Date-Aware 2x Promo Tracking** — Shows Claude's Holiday 2x Promo through Jan 3, 2027 4:00 PM PT and reverts automatically after expiry.
- **Privacy Shield, Demo Mode & Alerts** — Toggle Privacy Shield (blur balances & paths) and Demo Mode cleanly inside Settings, and get notified before credit overflow or on resets.
- **100% Local & Private** — Strictly bound to `127.0.0.1`. Zero logins, zero cookies, zero cloud telemetry.

---

## License

[MIT](LICENSE)
