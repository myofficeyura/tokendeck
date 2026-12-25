# tokendeck

**100% local-first live quota dashboard for Claude Code, Codex, and Antigravity — zero guesswork, zero logins, zero cloud telemetry.**

[![MIT License](https://img.shields.io/badge/license-MIT-zinc.svg)](LICENSE)
[![100% Local](https://img.shields.io/badge/privacy-100%25%20local-emerald.svg)](#100-local--private)
[![Cross-Platform](https://img.shields.io/badge/os-Windows%20%7C%20macOS%20%7C%20Linux-zinc.svg)](#quickstart)

---

## Preview

### Detailed Mode
![tokendeck Detailed Mode](docs/hero-screenshot.png)

### Simple Mode (One Top-Bar Toggle)
![tokendeck Simple Mode](docs/simple-mode.png)

---

## Quickstart (One Command)

```bash
npx --yes github:myofficeyura/tokendeck
```

Starts a local server bound strictly to `127.0.0.1:3847` and opens `http://localhost:3847` automatically.

Optional CLI flags:

```bash
npx --yes github:myofficeyura/tokendeck --demo                 # Preview with showcase data
npx --yes github:myofficeyura/tokendeck --install-claude-hook  # Link official Claude Code hook
npx --yes github:myofficeyura/tokendeck --port 4000            # Use a custom local port
npx --yes github:myofficeyura/tokendeck --no-open              # Start without opening browser
```

Or run from source:

```bash
git clone https://github.com/myofficeyura/tokendeck.git
cd tokendeck
npm install
npm run build
npm start
```

---

## Real Official Auto-Sync (Zero Guesswork)

No fake estimations, no cookie scraping, no undocumented private APIs. Every percentage comes from official local sources:

| Agent | Pool Type | Official Live Source | What Updates Automatically |
|---|---|---|---|
| **Claude Code** | Shared Pool (Claude + Claude Code) | Official `statusLine` stdin JSON hook (`~/.tokendeck/claude-hook.mjs`) + `~/.claude/projects/**/*.jsonl` | Exact 5h & weekly %, reset timers, plus 7d tokens, heatmap & API-equivalent value |
| **Codex** | Shared Pool (ChatGPT + Codex) | `~/.codex/sessions/**/*.jsonl` & `archived_sessions/` (`event_msg.rate_limits`) | Exact 5h & weekly %, reset timers, credits, plan, tokens & heatmap |
| **Antigravity** | Independent Pool (Gemini & Claude/GPT) | Official `agy usage --json` CLI + `~/.gemini/antigravity` activity metadata | Exact 5h & weekly % for **Gemini Models** and **Claude / GPT Models**, plus reset timers & 7d activity |

To enable live Claude Code sync, click **Enable Official Claude Live Sync** right on the Claude card (or run `npx --yes github:myofficeyura/tokendeck --install-claude-hook`). It safely wraps any existing `statusLine` command in `~/.claude/settings.json` and backs up the original to `~/.tokendeck/claude_settings.backup.json`.

---

## Key Features

- **Simple / Detailed Toggle** — One top-bar switch between full analytics (**Detailed**) and a calm, numbers-only 3-card view (**Simple**).
- **Date-Aware 2x Promo Tracking** — Tracks time-limited usage boosts (including Claude's **Holiday 2x Promo** through Jan 3, 2027 4:00 PM PT), automatically reverting to `1x` once expired.
- **Smart Tool Routing ("Best Tool Right Now")** — Automatically recommends the healthiest fallback agent when a pool hits 0% or starts burning paid credits.
- **Display Mode Switcher** — Switch globally (or per card) between `Both`, `%`, `$`, and `Slim`.
- **Privacy Shield** — One click blurs dollar balances, savings, credits, and file paths for screenshots and livestreams.
- **Shareable PNG Usage Card** — Client-side `1200×630` (X / LinkedIn) and `1080×1080` (IG / TikTok) PNG export with privacy masking.
- **85% Warning & Reset Alerts** — Opt-in Web Notifications before you hit credit overflow and when a depleted 5h pool resets.
- **Command Palette (`Cmd/Ctrl + K`)** — Instant keyboard navigation across all actions.
- **Demo Mode** — Showcase realistic live-countdown data in one click.

---

## 100% Local & Private

- Strictly binds to `127.0.0.1` / `localhost` — never exposed externally.
- Settings and live hook state live only in `~/.tokendeck/`.
- Zero cloud accounts, zero analytics, zero telemetry.

---

## License

[MIT](LICENSE)
