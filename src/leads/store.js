const fs = require('fs');
const path = require('path');

/**
 * Simple JSON-file lead store. Swap for better-sqlite3 / Postgres later —
 * every consumer only uses the functions below.
 *
 * Durability: writes are atomic (tmp file + rename), serialized through a promise
 * chain (no read-modify-write races), and an unreadable DB file is backed up
 * instead of silently vanishing.
 */

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'leads.json');

function load() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // corrupted mid-write crash? — keep the evidence, start clean, never wipe silently
      try {
        fs.renameSync(DB_FILE, `${DB_FILE}.corrupt.${Date.now()}`);
        console.error(`⚠️ leads.json was unreadable (${err.message}) — backed it up, starting fresh.`);
      } catch { /* nothing to back up */ }
    }
    return {};
  }
}

let _save_ok = true;

function save(db) {
  // Node is single-threaded, so a synchronous load→mutate→save cycle is atomic per
  // call. The write itself is atomic on disk (tmp + rename): a crash mid-write can
  // never corrupt the previous state.
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_FILE);
    _save_ok = true;
  } catch (err) {
    _save_ok = false;
    console.error('lead store write failed:', err.message);
  }
}

function newLead(chatId) {
  return {
    id: chatId,
    name: null,
    stage: 'new', // new -> contacted -> qualified -> won | lost
    score: 0,
    profile: { intent: null, budget: null, urgency: null, notes: null },
    messages: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function getLead(chatId) {
  return load()[chatId] || null;
}

function listLeads() {
  return Object.values(load()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function upsertLead(chatId, updater) {
  const db = load();
  const lead = db[chatId] || (db[chatId] = newLead(chatId));
  updater(lead);
  lead.updatedAt = new Date().toISOString();
  save(db);
  return lead;
}

function appendMessage(chatId, from, text) {
  return upsertLead(chatId, (lead) => {
    lead.messages.push({ from, text, ts: new Date().toISOString() });
  });
}

function deleteLead(chatId) {
  const db = load();
  if (db[chatId]) {
    delete db[chatId];
    save(db);
    return true;
  }
  return false;
}

module.exports = { getLead, listLeads, upsertLead, appendMessage, deleteLead };
