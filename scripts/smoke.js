/**
 * Smoke test — boots the API + store + scoring WITHOUT WhatsApp and without an AI key.
 *   npm run smoke
 * Uses a throwaway data dir, so real leads in data/ are never touched.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'leadpilot-smoke-'));
process.env.PORT = process.env.PORT || '3001';

const store = require('../src/leads/store');
const scoring = require('../src/leads/scoring');
const { startApi } = require('../src/server/api');
const config = require('../src/config');

const BASE = `http://localhost:${config.port}`;
const now = () => new Date().toISOString();

async function main() {
  // Seed a hot lead and a cold one.
  store.upsertLead('demo1', (l) => {
    l.name = 'Ravi Kumar';
    l.stage = 'contacted';
    Object.assign(l.profile, {
      intent: 'Bulk WhatsApp automation for my shop',
      budget: '5000-10000 INR',
      urgency: 'high',
    });
    l.messages.push({ from: 'lead', text: 'Hi, what does it cost for 3 shops?', ts: now() });
    l.messages.push({ from: 'bot', text: 'For 3 shops we have a combo plan — may I know your monthly volume?', ts: now() });
    scoring.apply(l);
  });
  store.upsertLead('demo2', (l) => {
    l.name = 'Neha';
    l.messages.push({ from: 'lead', text: 'hello?', ts: now() });
    scoring.apply(l);
  });

  startApi(config.port);
  await new Promise((r) => setTimeout(r, 800));

  const health = await (await fetch(`${BASE}/health`)).json();
  console.log('health ............', JSON.stringify(health));

  const leads = await (await fetch(`${BASE}/api/leads`)).json();
  console.log('leads .............', leads.map((l) => `${l.name} [${l.stage}, score ${l.score}]`).join(' | '));
  console.log('scoring ...........', 'expect Ravi auto-promoted to qualified (score >= 60), Neha stays new');

  const patch = await fetch(`${BASE}/api/leads/${encodeURIComponent('demo2')}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stage: 'won' }),
  });
  console.log('manual move ....... PATCH demo2 -> won:', patch.status, '(expect 200)');

  const bad = await fetch(`${BASE}/api/leads/${encodeURIComponent('demo2')}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stage: 'nope' }),
  });
  console.log('invalid stage ..... PATCH demo2 -> nope:', bad.status, '(expect 400)');

  const home = await fetch(`${BASE}/`);
  const html = await home.text();
  console.log('dashboard ......... GET /:', home.status, html.includes('<div id="root">') ? 'serves React app ✅' : 'MISSING ❌');

  process.exit(0);
}

main().then(() => process.exit(0)).catch((e) => {
  console.error('SMOKE TEST FAILED:', e);
  process.exit(1);
});
