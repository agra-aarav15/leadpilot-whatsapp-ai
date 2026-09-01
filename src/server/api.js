const express = require('express');
const fs = require('fs');
const path = require('path');
const store = require('../leads/store');
const scoring = require('../leads/scoring');
const engine = require('../ai/replyEngine');

const SIM_CHAT = 'simulator'; // kept suffix-free so normalizeId never mangles it

// Meta redelivers webhooks on any non-200 — dedupe by message id so retries never
// duplicate a lead's conversation history.
const SEEN_FILE = path.join(__dirname, '..', '..', 'data', 'webhook_seen.json');
let seenIds = new Set();
try { seenIds = new Set(JSON.parse(fs.readFileSync(SEEN_FILE, 'utf8'))); } catch { }

function markSeen(id) {
  if (!id) return;
  seenIds.add(id);
  if (seenIds.size > 2000) seenIds = new Set([...seenIds].slice(-1000));
  try {
    fs.mkdirSync(path.dirname(SEEN_FILE), { recursive: true });
    fs.writeFileSync(SEEN_FILE, JSON.stringify([...seenIds]));
  } catch { /* dedupe persistence is best-effort */ }
}

/** WhatsApp-web ids ("9199…@c.us") and Cloud-API ids ("9199…") normalize to one
 *  canonical id per human, so the same contact is a single lead on every transport. */
const normalizeId = (id) => String(id || '').replace(/@(c\.us|s\.whatsapp\.net)$/, '').trim();

const FALLBACK_REPLY = `Thanks for reaching out! 🙏 I've flagged this for the team — we'll get back to you shortly.`;

/**
 * One inbound message → the full pipeline: profile extraction → scoring → AI reply.
 * Used by the dashboard simulator, the Meta WhatsApp Cloud API webhook, and the
 * generic /api/agent endpoint (n8n, Twilio, tests — any transport).
 * Never throws: if the AI fails outright, the lead still gets a graceful fallback
 * reply instead of silence.
 */
async function handleIncoming(chatId, name, text) {
  chatId = normalizeId(chatId) || chatId;
  store.appendMessage(chatId, 'lead', text);
  let lead = store.upsertLead(chatId, (l) => { if (!l.name && name) l.name = name; });

  let degraded;
  try {
    const updates = await engine.extractLeadInfo(lead, text);
    lead = store.upsertLead(chatId, (l) => {
      Object.assign(l.profile, updates);
      if (updates.name) l.name = updates.name;
      if (l.stage === 'new') l.stage = 'contacted';
      scoring.apply(l);
    });
  } catch (e) {
    degraded = `profile extraction skipped: ${e.message}`;
  }

  let reply = null;
  let handoff = false;
  try {
    ({ reply, handoff } = await engine.generateReply(lead));
    if (!reply && !handoff) {
      degraded = 'AI returned an empty answer';
      reply = FALLBACK_REPLY;
    }
  } catch (e) {
    degraded = `AI unavailable: ${e.message}`;
    reply = FALLBACK_REPLY;
  }

  if (handoff) lead = store.upsertLead(chatId, (l) => { l.stage = 'qualified'; scoring.apply(l); });
  if (reply) {
    store.appendMessage(chatId, 'bot', reply);
    lead = store.upsertLead(chatId, scoring.apply);
  }
  return { reply, handoff, ...(degraded ? { degraded } : {}), lead };
}

function startApi(port) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => res.json({
    ok: true,
    mode: process.env.SKIP_WHATSAPP === '1' ? 'api-only' : 'whatsapp-web',
    transports: ['whatsapp-web (QR)', 'cloud-api webhook', 'n8n agent API'],
  }));

  // ----- WhatsApp chat simulator: test the AI rep in the browser, no phone needed -----
  app.get('/api/simulate/history', (_req, res) => {
    const lead = store.getLead(SIM_CHAT);
    res.json({ messages: lead?.messages || [], lead: lead || null });
  });

  app.post('/api/simulate', async (req, res) => {
    try {
      const text = (req.body?.message || '').trim();
      if (!text) return res.status(400).json({ error: 'message required' });
      const out = await handleIncoming(SIM_CHAT, 'Simulator Lead', text);
      res.json({ reply: out.reply, degraded: out.degraded, lead: store.getLead(SIM_CHAT) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/simulate/reset', (_req, res) => {
    store.deleteLead(SIM_CHAT);
    res.json({ ok: true });
  });

  // ----- Meta WhatsApp Cloud API webhook (production, no QR/scraping) -----
  app.get('/api/webhook/whatsapp', (req, res) => {
    const token = process.env.WHATSAPP_VERIFY_TOKEN || 'leadpilot-verify';
    if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === token) {
      return res.status(200).send(req.query['hub.challenge']);
    }
    return res.sendStatus(403);
  });

  app.post('/api/webhook/whatsapp', async (req, res) => {
    try {
      const results = [];
      for (const entry of req.body?.entry || []) {
        for (const change of entry.changes || []) {
          const value = change.value || {};
          for (const msg of value.messages || []) {
            if (msg.id && seenIds.has(msg.id)) continue; // Meta retry — already handled
            const text = msg?.text?.body || msg?.button?.text || '';
            if (!text || !msg.from) continue;             // media-only messages: nothing to answer
            const name = value.contacts?.[0]?.profile?.name || msg.from;
            markSeen(msg.id);
            results.push(await handleIncoming(msg.from, name, text));
          }
        }
      }
      res.json({ ok: true, results });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ----- Generic agent API: any transport in one POST. {phone, name, text} → {reply, lead} -----
  app.post('/api/agent', async (req, res) => {
    const { phone, name, text } = req.body || {};
    if (!phone) return res.status(400).json({ error: 'phone required' });
    if (!text || !String(text).trim()) {
      return res.json({ ok: true, skipped: 'message has no text (media-only?)' });
    }
    try {
      res.json(await handleIncoming(String(phone), name || String(phone), String(text)));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/leads', (_req, res) => res.json(store.listLeads()));

  app.get('/api/leads/:id', (req, res) => {
    const lead = store.getLead(normalizeId(req.params.id));
    if (!lead) return res.status(404).json({ error: 'lead not found' });
    res.json(lead);
  });

  // Stage moves — from the dashboard kanban drag & drop or the dropdown.
  app.patch('/api/leads/:id', (req, res) => {
    const { stage } = req.body || {};
    if (!scoring.isValidStage(stage)) {
      return res.status(400).json({ error: `stage must be one of: ${scoring.STAGES.join(', ')}` });
    }
    const id = normalizeId(req.params.id);
    if (!store.getLead(id)) return res.status(404).json({ error: 'lead not found' });
    const lead = store.upsertLead(id, (l) => (l.stage = stage));
    res.json(lead);
  });

  // Serve the built dashboard (npm run build in dashboard/) when present.
  const distDir = path.join(__dirname, '..', '..', 'dashboard', 'dist');
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir));
    app.get(/^\/(?!api\/|health).*/, (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
  }

  app.use((req, res) => res.status(404).json({ error: 'not found' }));
  // Malformed JSON or anything unexpected → JSON, never Express's HTML error page.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return res.status(400).json({ error: 'bad json' });
    }
    console.error('API error:', err);
    res.status(500).json({ error: err.message || 'internal error' });
  });

  const server = app.listen(port, () => {
    console.log(`🌐 API ready   → http://localhost:${port}/api/leads`);
    if (fs.existsSync(path.join(distDir, 'index.html'))) {
      console.log(`🖥️  Dashboard  → http://localhost:${port}`);
    }
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`\n⚠️  Port ${port} is busy — LeadPilot is almost certainly already running.`);
      console.log(`   Open http://localhost:${port} — or stop the other instance first.`);
      console.log('   (This second copy exits cleanly; nothing crashed.)\n');
      process.exit(0);
    }
    throw err;
  });
}

module.exports = { startApi, handleIncoming, normalizeId };
