const test = require('node:test');
const assert = require('node:assert/strict');
const scoring = require('../src/leads/scoring');

const NOW = new Date().toISOString();

function makeLead(overrides = {}) {
  return {
    id: 'demo',
    name: null,
    stage: 'new',
    score: 0,
    profile: { intent: null, budget: null, urgency: null, notes: null },
    messages: [],
    ...overrides,
  };
}

test('base lead with no info scores 20 and stays new', () => {
  const lead = scoring.apply(makeLead());
  assert.equal(lead.score, 20);
  assert.equal(lead.stage, 'new');
});

test('full profile with fresh messages auto-promotes to qualified', () => {
  const lead = scoring.apply(makeLead({
    profile: { intent: 'website', budget: '50k', urgency: 'high', notes: null },
    messages: [
      { from: 'lead', text: 'hi', ts: NOW },
      { from: 'lead', text: 'need a site', ts: NOW },
    ],
  }));
  // 20 base + 25 intent + 20 budget + 15 high + 4 messages (2x2) + 5 recent = 89
  assert.equal(lead.score, 89);
  assert.equal(lead.stage, 'qualified');
});

test('engagement is capped at 10 points and score is capped at 100', () => {
  const many = Array.from({ length: 20 }, () => ({ from: 'lead', text: 'x', ts: NOW }));
  const lead = scoring.apply(makeLead({
    profile: { intent: 'x', budget: 'y', urgency: 'high', notes: null },
    messages: many,
  }));
  // 20 + 25 + 20 + 15 + 10 (cap) + 5 = 95
  assert.equal(lead.score, 95);
  assert.ok(lead.score <= 100);
});

test('urgency levels give 15 / 10 / 5 points', () => {
  const scoreFor = (urgency) => scoring.apply(makeLead({ profile: { urgency } })).score;
  assert.equal(scoreFor('high'), 35);
  assert.equal(scoreFor('medium'), 30);
  assert.equal(scoreFor('low'), 25);
  assert.equal(scoreFor('unknown'), 20);
});

test('only just below threshold stays unqualified', () => {
  const lead = scoring.apply(makeLead({
    profile: { intent: 'site', budget: null, urgency: 'medium', notes: null },
    messages: [{ from: 'lead', text: 'hi', ts: '2020-01-01T00:00:00.000Z' }],
  }));
  // 20 + 25 + 10 + 2 = 57, old message adds no recency points
  assert.equal(lead.score, 57);
  assert.equal(lead.stage, 'new');
});

test('auto-promotion moves contacted to qualified but never touches won or lost', () => {
  const hot = () => makeLead({ profile: { intent: 'site', budget: '50k', urgency: 'high' } });
  assert.equal(scoring.apply({ ...hot(), stage: 'contacted' }).stage, 'qualified');
  assert.equal(scoring.apply({ ...hot(), stage: 'won' }).stage, 'won');
  assert.equal(scoring.apply({ ...hot(), stage: 'lost' }).stage, 'lost');
});

test('isValidStage accepts only known stages', () => {
  for (const s of scoring.STAGES) assert.equal(scoring.isValidStage(s), true);
  assert.equal(scoring.isValidStage('nope'), false);
  assert.equal(scoring.isValidStage(undefined), false);
});
