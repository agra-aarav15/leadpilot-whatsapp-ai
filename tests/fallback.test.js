const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Point the JSON store at a throwaway folder before anything loads it.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'leadpilot-test-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../src/ai/replyEngine');
const { handleIncoming, normalizeId } = require('../src/server/api');

const fallback = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'server', 'api.js'), 'utf8',
).match(/const FALLBACK_REPLY = `([^`]+)`/)[1];

test.after(() => fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }));

test('AI failure returns the fallback reply and never throws', async () => {
  const origExtract = engine.extractLeadInfo;
  const origReply = engine.generateReply;
  engine.extractLeadInfo = async () => ({ intent: 'site', urgency: 'high' });
  engine.generateReply = async () => { throw new Error('provider down'); };
  try {
    const out = await handleIncoming('919900000001', 'Test Lead', 'I need a website');
    assert.equal(out.reply, fallback);
    assert.match(out.degraded, /AI unavailable: provider down/);
    assert.equal(out.handoff, false);
    const bot = out.lead.messages.filter((m) => m.from === 'bot');
    assert.equal(bot.length, 1);
    assert.equal(bot[0].text, fallback);
  } finally {
    engine.extractLeadInfo = origExtract;
    engine.generateReply = origReply;
  }
});

test('empty AI answer also falls back to the fallback reply', async () => {
  const origExtract = engine.extractLeadInfo;
  const origReply = engine.generateReply;
  engine.extractLeadInfo = async () => ({});
  engine.generateReply = async () => ({ reply: null, handoff: false });
  try {
    const out = await handleIncoming('919900000002', 'Empty Lead', 'hello');
    assert.equal(out.reply, fallback);
    assert.equal(out.degraded, 'AI returned an empty answer');
  } finally {
    engine.extractLeadInfo = origExtract;
    engine.generateReply = origReply;
  }
});

test('handoff request returns no reply and marks the lead qualified', async () => {
  const origExtract = engine.extractLeadInfo;
  const origReply = engine.generateReply;
  engine.extractLeadInfo = async () => ({});
  engine.generateReply = async () => ({ reply: null, handoff: true });
  try {
    const out = await handleIncoming('919900000003', 'Handoff Lead', 'talk to a human');
    assert.equal(out.reply, null);
    assert.equal(out.handoff, true);
    assert.equal(out.lead.stage, 'qualified');
  } finally {
    engine.extractLeadInfo = origExtract;
    engine.generateReply = origReply;
  }
});

test('normal reply is stored and scored', async () => {
  const origExtract = engine.extractLeadInfo;
  const origReply = engine.generateReply;
  engine.extractLeadInfo = async () => ({ intent: 'shoes', budget: '2000', urgency: 'high' });
  engine.generateReply = async () => ({ reply: 'Sure, what size?', handoff: false });
  try {
    const out = await handleIncoming('919900000004', 'Buyer', 'need shoes');
    assert.equal(out.reply, 'Sure, what size?');
    assert.equal(out.degraded, undefined);
    assert.equal(out.lead.stage, 'qualified');
    assert.ok(out.lead.score >= 60);
  } finally {
    engine.extractLeadInfo = origExtract;
    engine.generateReply = origReply;
  }
});

test('normalizeId maps WhatsApp-web ids to the canonical id', () => {
  assert.equal(normalizeId('919812345678@c.us'), '919812345678');
  assert.equal(normalizeId('919812345678@s.whatsapp.net'), '919812345678');
  assert.equal(normalizeId('919812345678'), '919812345678');
});
