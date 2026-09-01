# LeadPilot × n8n — WhatsApp Lead Automation

Two importable n8n workflows that turn **LeadPilot into a fully automated WhatsApp
sales machine** using the *official* WhatsApp Business Cloud API (no QR code, no
unofficial scraping — production-grade):

| Workflow | What it does |
|---|---|
| `whatsapp-lead-automation.json` | Inbound WhatsApp message → LeadPilot AI (extract profile → score → reply) → auto-reply to the lead → hot leads (score ≥ 60) ping Telegram → (optional) log to Google Sheets |
| `daily-hot-leads-digest.json` | Every morning at 9:00 → pull all leads → ranked digest of hot leads to Telegram (sends nothing when the pipeline is empty) |

---

## 1. Run n8n (pick one)

```bash
# Option A — local via npx (Node 18+)
npx n8n

# Option B — Docker
docker run -it --rm -p 5678:5678 -v n8n_data:/home/node/.n8n n8nio/n8n

# Option C — n8n Cloud (has a free trial; workflows import identically)
```

Open `http://localhost:5678` → **Workflows → ⋯ → Import from File** → import both JSONs.

> n8n in Docker can't see your `localhost` — in the **LeadPilot AI** / **Get Leads**
> nodes replace `http://localhost:3002` with `http://host.docker.internal:3002`.

## 2. Run LeadPilot

```bash
cd leadpilot
npm start          # AI + webhook API on http://localhost:3002
```

The AI pipeline (`/api/agent`) works in every mode — `SKIP_WHATSAPP=1` (dashboard-only)
included. n8n is now the WhatsApp delivery layer.

## 3. Connect WhatsApp (official Cloud API, free test number)

1. **developers.facebook.com** → *My Apps → Create App* → type **Business** → add the
   **WhatsApp** product.
2. *WhatsApp → API Setup*: copy the temporary **access token** and the **Phone Number ID**
   of the test number. Send yourself a first message from any phone to the test number
   (Meta requires the recipient to opt in — join with your own number).
3. *WhatsApp → Configuration*: set **Callback URL** = the workflow's production webhook URL
   (open the workflow, click the **WhatsApp Message (POST)** node → copy the *Production URL*,
   e.g. `https://<your-n8n>/webhook/leadpilot`) and **Verify token** = `leadpilot-verify`
   (or your `WHATSAPP_VERIFY_TOKEN`). Click *Verify and save* — this hits the
   **Meta Verify (GET)** node, which echoes the challenge automatically.
   - Locally-tunneled n8n works: `npx n8n start --tunnel` or ngrok.
4. In the **Send WhatsApp Reply** node replace `PASTE_PHONE_NUMBER_ID` and
   `PASTE_WHATSAPP_TOKEN` (a permanent token via *System User* beats the 24h test token).
5. **Activate** the workflow (toggle top-right). Message your test number → the AI replies.

## 4. Hot-lead alerts (optional but impressive)

1. Telegram → **@BotFather** → `/newbot` → copy the bot token.
2. **@userinfobot** → note your numeric chat ID.
3. In n8n open *Notify Sales (Telegram)* → create **Telegram credential** with the bot
   token → set **Chat ID**. Do the same in the digest workflow. Done — score ≥ 60 pings
   your phone within seconds of the lead saying "I need this by Friday".
4. *Log Lead (Google Sheets)* is shipped **disabled**: enable it, pick a spreadsheet +
   tab, connect a Google account, and every lead logs itself.

## How the pieces fit

```
Lead's phone ──WhatsApp Cloud API──▶ n8n webhook (/leadpilot)
                                        │
                                        ▼
                            POST http://localhost:3002/api/agent
                            { phone, name, text }
                                        │
                        LeadPilot: profile extract → score → AI reply
                                        │
              ┌─────────────────────────┴─────────────────────────┐
              ▼                                                   ▼
   n8n → Graph API send reply                          score ≥ 60? → Telegram 🔥
   back to the lead instantly                          (optional: Google Sheets log)
```

**Why both transports?** `whatsapp-web.js` (built into LeadPilot, QR scan) is the free,
instant demo mode; the Cloud API + n8n path is the production mode companies actually
deploy. Same AI brain (`handleIncoming`) underneath — that's the point.
