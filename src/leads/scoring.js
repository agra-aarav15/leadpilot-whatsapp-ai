/**
 * Phase 3 — lead scoring + automatic pipeline progression.
 *
 * Score 0-100 from what we know about the lead:
 *   20  exists (messaged us at all)
 *   25  AI extracted an intent (what they want)
 *   20  AI extracted a budget
 *   5-15 urgency (high 15 / medium 10 / low 5)
 *   +10 engagement (2 per message, capped)
 *   +5  last message within 24h
 * Score >= 60 auto-promotes the lead to "qualified".
 */

const URGENCY_POINTS = { high: 15, medium: 10, low: 5 };

function computeScore(lead) {
  let score = 20;
  if (lead.profile.intent) score += 25;
  if (lead.profile.budget) score += 20;
  score += URGENCY_POINTS[lead.profile.urgency] || 0;

  score += Math.min(lead.messages.length * 2, 10);

  const last = lead.messages[lead.messages.length - 1];
  if (last && Date.now() - new Date(last.ts).getTime() < 24 * 60 * 60 * 1000) score += 5;

  return Math.min(score, 100);
}

const STAGES = ['new', 'contacted', 'qualified', 'won', 'lost'];

/** Mutate the lead in place: recompute score, auto-promote stage. Won/lost stay manual. */
function apply(lead) {
  lead.score = computeScore(lead);
  if (lead.score >= 60 && (lead.stage === 'new' || lead.stage === 'contacted')) {
    lead.stage = 'qualified';
  }
  return lead;
}

function isValidStage(stage) {
  return STAGES.includes(stage);
}

module.exports = { apply, isValidStage, STAGES };
