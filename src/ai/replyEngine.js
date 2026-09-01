const config = require('../config');

/**
 * Provider-agnostic AI engine. Talks to any OpenAI-compatible
 * /chat/completions endpoint (OpenAI, Gemini, Groq, OpenRouter, local Ollama).
 *
 * Resilience: 30s timeout, retries with backoff on rate limits / provider 5xx /
 * network errors, and a nudge-repair retry when a reasoning model (gpt-oss) returns
 * an empty, reasoning-only answer instead of content.
 */

const TIMEOUT_MS = 30000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Dual-brain failover: when the primary provider (Groq) is rate-limited or down,
// replies fall to Gemini (free key in .env: AI_GEMINI_KEY). Read live — no restart.
function geminiBrain() {
  const fs = require('fs');
  const path = require('path');
  let key = process.env.AI_GEMINI_KEY || '';
  try {
    for (const line of fs.readFileSync(path.join(__dirname, '..', '..', '.env'), 'utf8').split('\n')) {
      const m = line.match(/^\s*AI_GEMINI_KEY\s*=\s*(.+)\s*$/);
      if (m) key = m[1].trim();
    }
  } catch { }
  if (!key) return null;
  return {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.0-flash',
    apiKey: key,
  };
}

const RETRY_PROMPT = 'Reply with the actual answer only — no analysis, no empty response.';

async function chatOnce(brain, messages, jsonMode) {
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'LeadPilot/0.3' };
  if (brain.apiKey) headers.Authorization = `Bearer ${brain.apiKey}`;
  const res = await fetch(`${brain.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: brain.model,
      messages,
      temperature: 0.7,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 429 || res.status >= 500) {
    const err = new Error(`AI provider busy (HTTP ${res.status})`);
    err.retryable = true;
    throw err;
  }
  if (!res.ok) {
    const bodyText = (await res.text()).slice(0, 200);
    throw new Error(`AI request failed: ${res.status} ${bodyText}`);
  }
  const data = await res.json();
  const content = typeof data?.choices?.[0]?.message?.content === 'string'
    ? data.choices[0].message.content.trim()
    : '';
  if (!content) {
    const err = new Error('empty AI answer (reasoning-only response)');
    err.empty = true;
    throw err;
  }
  return content;
}

async function chat(messages, jsonMode = false) {
  const primary = {
    baseUrl: config.ai.baseUrl,
    model: config.ai.model,
    apiKey: config.ai.apiKey,
  };
  const fallback = geminiBrain();
  const chain = fallback && config.ai.baseUrl !== fallback.baseUrl ? [primary, fallback] : [primary];

  let lastErr = new Error('AI unreachable');
  for (const brain of chain) {
    let brainMessages = messages;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await chatOnce(brain, brainMessages, jsonMode);
      } catch (err) {
        if (err.name === 'TimeoutError' || err.name === 'AbortError') {
          lastErr = new Error(`AI timed out after ${TIMEOUT_MS / 1000}s`);
        } else if (!err.retryable && !err.empty) {
          throw err; // config-level failure on this brain — try the next brain
        } else {
          lastErr = err;
        }
        if (err.empty) {
          brainMessages = [...brainMessages,
            { role: 'assistant', content: '' },
            { role: 'user', content: 'Reply with the actual answer only — no analysis, no empty response.' }];
        }
        if (attempt < 2) await sleep(1500 * (attempt + 1) * (attempt + 1));
      }
    }
  }
  throw lastErr;
}

/** Merge new info from an incoming message into the lead profile. */
async function extractLeadInfo(lead, text) {
  try {
    const raw = await chat([{ role: 'user', content: EXTRACT_PROMPT(lead.profile, text) }], true);
    const updates = JSON.parse(raw);
    const clean = (v) => (v === null || v === undefined || v === '' ? undefined : v);
    return {
      name: clean(updates.name),
      intent: clean(updates.intent),
      budget: clean(updates.budget),
      urgency: clean(updates.urgency),
      notes: clean(updates.notes),
    };
  } catch {
    return {}; // profile extraction must never break the reply flow
  }
}

/** Generate the reply to send back to the lead, given full conversation history. */
async function generateReply(lead) {
  const history = lead.messages.slice(-12).map((m) => ({
    role: m.from === 'lead' ? 'user' : 'assistant',
    content: m.text,
  }));

  const reply = await chat([
    { role: 'system', content: SYSTEM_PROMPT(lead) },
    ...history,
  ]);

  if (reply.includes('HANDOFF_REQUEST')) return { reply: null, handoff: true };
  return { reply, handoff: false };
}

const SYSTEM_PROMPT = (lead) => `
You are the AI sales rep for "${config.business.name}". You sell: ${config.business.offer}.
Tone: ${config.business.tone}.

Known lead profile: ${JSON.stringify(lead.profile)}.
Pipeline stage: ${lead.stage}.

Rules:
- Goal: qualify the lead (intent, budget, urgency) and move them toward a purchase decision.
- Ask at most ONE question per reply. Never interrogate.
- Keep replies under 60 words. Use WhatsApp style (short paragraphs, emoji ok but sparingly).
- Reply in the language the lead writes in.
- If the lead asks to talk to a human or shows frustration, output exactly: HANDOFF_REQUEST
  with no other text.
`.trim();

const EXTRACT_PROMPT = (profile, text) => `
Update this lead profile with any new info from the message. Return ONLY compact JSON,
no markdown: {"name": string|null, "intent": string|null, "budget": string|null,
"urgency": "low"|"medium"|"high"|null, "notes": string|null}
Use null when the message reveals nothing new. Previous profile: ${JSON.stringify(profile)}.
Message: """${text}"""
`.trim();

module.exports = { generateReply, extractLeadInfo };
