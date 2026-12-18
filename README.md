# 🤖 LeadPilot — WhatsApp AI Sales Rep + Automation

> A self-hosted AI sales rep that answers every WhatsApp lead in under 5 seconds, extracts their
> intent/budget/urgency, scores them 0–100, auto-promotes hot leads — and never leaves a lead
> hanging (even when the AI provider is down). Wired into **n8n** on the official WhatsApp
> Business Cloud API, with a QR-scan mode for zero-setup demos.

**Version:** v2.0 · Tests: `npm test` covers lead scoring and the AI fallback path with a mocked AI engine (12 unit tests). `npm run smoke` checks API boot, the JSON store, scoring and the dashboard without WhatsApp or an AI key. Live WhatsApp, the Meta Cloud API webhook and the n8n workflows are not covered by automated tests.

---

## Quickstart

```bash
npm install
cp .env.example .env        # add a free Groq key (console.groq.com) + describe your business
npm run build               # build the React dashboard (once)
npm start                   # → http://localhost:3002
```

Three ways to go live — **one AI brain underneath**:

| Transport | How | Best for |
|---|---|---|
| **Chat Simulator** | built into the dashboard — zero setup | demos & testing the exact production pipeline |
| **QR mode** (whatsapp-web.js) | `npm start` → scan once | free instant personal-bot demo |
| **Meta Cloud API + n8n** (production) | see [n8n/README.md](n8n/README.md) | the setup companies actually deploy |

## What's inside

- **AI reply engine** — replies in the lead's language, ≤ 60 words, full conversation memory,
  human-handoff detection; 30s timeout, retries with backoff, reasoning-model repair, and a
  **graceful fallback reply** so a lead is *never* left hanging
- **Dual-brain failover** — Groq primary + Gemini (`AI_GEMINI_KEY`, hot-loaded) when throttled
- **Lead scoring 0–100** — intent/budget/urgency extracted by AI, auto-promotion at score ≥ 60
- **Dashboard** — drag & drop kanban (New → Contacted → Qualified → Won/Lost), live stats,
  WhatsApp-style chat simulator, honest live/offline badge, toasts instead of silent failures
- **Meta Cloud API webhook** — verification handshake + message-id idempotency (retries never
  duplicate a conversation) + media-safe skipping
- **Generic agent API** — `POST /api/agent {phone, name, text}` → `{reply, lead}`: any transport
  (n8n, Twilio, tests) in one POST
- **n8n workflow pack** ([n8n/](n8n/)) — import-and-run:
  - `whatsapp-lead-automation.json` — inbound → AI → auto-reply → hot-lead Telegram alert → optional Google Sheets log
  - `daily-hot-leads-digest.json` — 9:00 AM ranked digest of hot leads
- **Atomic JSON store** — tmp+rename writes, corruption backup, one canonical id per human across transports

## Architecture

```
lead's phone ──WhatsApp Cloud API──▶ n8n webhook (/leadpilot)
                                       │
                                       ▼
                            POST /api/agent {phone, name, text}
                                       │
                    LeadPilot: profile extract → score 0-100 → AI reply
                    (Groq primary · Gemini failover · fallback reply)
                                       │
             ┌─────────────────────────┴──────────────────────┐
             ▼                                                ▼
   n8n sends the reply via Graph API            score ≥ 60? → Telegram 🔥
   back to the lead instantly                   (optional Google Sheets log)
```

## Dashboard

`http://localhost:3002` — pipeline kanban + live stats + chat simulator.
React (Vite) in [dashboard/](dashboard/); `npm run build` serves it from the API.

## Docs

- [n8n/README.md](n8n/README.md) — Meta app + n8n setup, click by click (free test number)
- [FIXED.md](FIXED.md) — the honest changelog: every recurring error hunted and closed
- [.env.example](.env.example) — every knob documented

## Smoke test

```bash
npm run smoke   # boots API + store + scoring offline — no WhatsApp, no AI key
```
