import { useEffect, useRef, useState } from 'react';

const STAGES = [
  { key: 'new', label: 'New', accent: '#8e8e96' },
  { key: 'contacted', label: 'Contacted', accent: '#c9c9cf' },
  { key: 'qualified', label: 'Qualified', accent: '#ffffff' },
  { key: 'won', label: 'Won', accent: '#f2f2f4' },
  { key: 'lost', label: 'Lost', accent: '#5b5b62' },
];

const EMPTY_HINTS = {
  new: 'Waiting for the first inbound message…',
  contacted: 'No active conversations yet.',
  qualified: 'No qualified leads yet — score reaches 60 automatically.',
  won: 'Drag a card here to close the deal.',
  lost: 'Drag a card here.',
};

function timeAgo(iso) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function scoreClass(score) {
  if (score >= 60) return 'score hot';
  if (score >= 40) return 'score warm';
  return 'score cold';
}

/* ---------------- tiny toast system ---------------- */
let pushToast = () => { };
function Toasts() {
  const [items, setItems] = useState([]);
  pushToast = (msg, err = false) => {
    const id = Math.random().toString(36).slice(2);
    setItems((ts) => [...ts, { id, msg, err }]);
    setTimeout(() => setItems((ts) => ts.filter((t) => t.id !== id)), 4200);
  };
  return (
    <div className="toasts">
      {items.map((t) => (
        <div key={t.id} className={`toast${t.err ? ' err' : ''}`}>{t.msg}</div>
      ))}
    </div>
  );
}

function LeadCard({ lead, onMove }) {
  const last = lead.messages[lead.messages.length - 1];
  return (
    <article
      className="card"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', lead.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
    >
      <header className="card-head">
        <span className="card-name" title={lead.id}>{lead.name || lead.id}</span>
        <span className={scoreClass(lead.score)}>{lead.score}</span>
      </header>

      <div className="card-meta">
        {lead.profile.intent && <span className="chip">🎯 {lead.profile.intent}</span>}
        {lead.profile.budget && <span className="chip">💰 {lead.profile.budget}</span>}
        {lead.profile.urgency && <span className={`chip urgency-${lead.profile.urgency}`}>⚡ {lead.profile.urgency}</span>}
      </div>

      {last && <p className="card-last">“{last.text.slice(0, 90)}{last.text.length > 90 ? '…' : ''}”</p>}

      <footer className="card-foot">
        <span className="muted">{lead.messages.length} msg · {last ? timeAgo(last.ts) : '—'}</span>
        <select
          className="stage-select"
          value={lead.stage}
          aria-label={`Stage for ${lead.name || lead.id}`}
          onChange={(e) => onMove(lead.id, e.target.value)}
        >
          {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </footer>
    </article>
  );
}

/* ---------------- WhatsApp-style chat simulator ---------------- */

function Bubble({ m }) {
  const mine = m.from === 'lead';
  return (
    <div className={`bubble-row ${mine ? 'mine' : 'theirs'}`}>
      <div className={`bubble ${mine ? 'b-mine' : 'b-theirs'}`}>
        {m.text}
        <span className="b-time">{new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
    </div>
  );
}

function Simulator() {
  const [messages, setMessages] = useState([]);
  const [lead, setLead] = useState(null);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const scroller = useRef(null);
  const typingGuard = useRef(null);

  async function loadHistory() {
    try {
      const r = await fetch('/api/simulate/history');
      const d = await r.json();
      setMessages(d.messages || []);
      setLead(d.lead || null);
    } catch {
      pushToast('history unavailable — is the server running?', true);
    }
  }

  useEffect(() => { loadHistory(); }, []);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);

  async function send() {
    const text = input.trim();
    if (!text || typing) return;
    setInput('');
    setMessages((ms) => [...ms, { from: 'lead', text, ts: new Date().toISOString() }]);
    setTyping(true);
    clearTimeout(typingGuard.current);
    typingGuard.current = setTimeout(() => setTyping(false), 45000); // spinner can never stick forever
    try {
      const r = await fetch('/api/simulate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        pushToast(d.error || `server error ${r.status}`, true);
        setMessages((ms) => [...ms, { from: 'bot', text: '⚠️ Something broke on the server — check the toast for the reason.', ts: new Date().toISOString() }]);
      } else {
        if (d.reply) {
          setMessages((ms) => [...ms, { from: 'bot', text: d.reply, ts: new Date().toISOString() }]);
          if (d.degraded) pushToast(`reply sent in fallback mode — ${d.degraded}`, true);
        } else {
          pushToast('AI gave no reply — is the API key valid in .env?', true);
        }
      }
      if (d.lead) setLead(d.lead);
    } catch {
      setMessages((ms) => [...ms, { from: 'bot', text: '⚠️ Server unreachable — is `npm start` running?', ts: new Date().toISOString() }]);
      pushToast('server unreachable', true);
    } finally {
      clearTimeout(typingGuard.current);
      setTyping(false);
    }
  }

  async function reset() {
    try {
      await fetch('/api/simulate/reset', { method: 'POST' });
      setMessages([]);
      setLead(null);
      pushToast('simulator conversation cleared');
    } catch {
      pushToast('reset failed — server unreachable', true);
    }
  }

  return (
    <div className="simwrap">
      <div className="phone glass">
        <header className="phone-head">
          <div className="avatar">🤖</div>
          <div>
            <b>LeadPilot AI Rep</b>
            <span>{typing ? 'typing…' : 'online · simulator'}</span>
          </div>
          <button className="simreset" onClick={reset} title="clear conversation" aria-label="clear conversation">🗑</button>
        </header>

        <div className="chat" ref={scroller}>
          {messages.length === 0 && (
            <div className="chat-empty">
              Simulate a lead: <i>“Hi, do you deliver to Jaipur? What does it cost?”</i><br />
              The AI replies, extracts the profile, scores the lead — all live, no phone needed.
            </div>
          )}
          {messages.map((m, i) => <Bubble key={i} m={m} />)}
          {typing && (
            <div className="bubble-row theirs">
              <div className="bubble b-theirs typing"><i /><i /><i /></div>
            </div>
          )}
        </div>

        <footer className="phone-input">
          <input
            value={input}
            placeholder="Type as the lead…"
            aria-label="Type as the lead"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
          />
          <button onClick={send} disabled={typing} aria-label="send">➤</button>
        </footer>
      </div>

      <aside className="profile glass">
        <div className="metahead">Live lead profile — extracted by AI</div>
        <div className="profgrid">
          <div><span>Name</span><b>{lead?.name || '—'}</b></div>
          <div><span>Stage</span><b>{lead?.stage || '—'}</b></div>
          <div><span>Score</span><b>{lead?.score ?? '—'}</b></div>
          <div><span>Intent</span><b>{lead?.profile?.intent || '—'}</b></div>
          <div><span>Budget</span><b>{lead?.profile?.budget || '—'}</b></div>
          <div><span>Urgency</span><b>{lead?.profile?.urgency || '—'}</b></div>
        </div>
        <p className="profnote">Every message you send is run through the exact same pipeline as a real
        WhatsApp lead: profile extraction → scoring → stage moves → AI reply. If the AI ever fails,
        the lead still gets a graceful fallback reply — never silence.</p>
      </aside>
    </div>
  );
}

/* ---------------- app shell ---------------- */

export default function App() {
  const [leads, setLeads] = useState(null);
  const [error, setError] = useState(null);
  const [apiOk, setApiOk] = useState(true);
  const [tab, setTab] = useState('pipeline');
  const [dragOver, setDragOver] = useState(null);

  async function load() {
    try {
      const res = await fetch('/api/leads');
      if (!res.ok) throw new Error(`API ${res.status}`);
      setLeads(await res.json());
      setError(null);
      setApiOk(true);
    } catch (e) {
      setError(String(e.message || e));
      setApiOk(false);
    }
  }

  async function move(id, stage) {
    const prev = leads;
    setLeads((ls) => ls && ls.map((l) => (l.id === id ? { ...l, stage } : l))); // optimistic
    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
      pushToast(`moved to ${stage}`);
      load();
    } catch (e) {
      setLeads(prev);
      pushToast(`move failed: ${e.message}`, true);
    }
  }

  useEffect(() => {
    load();
    if (tab !== 'pipeline') return; // pause dashboard polling while simulating — no UI churn mid-chat
    const t = setInterval(load, 4000); // live dashboard — refreshes every 4s
    return () => clearInterval(t);
  }, [tab]);

  const list = leads || [];
  const stats = {
    total: list.length,
    hot: list.filter((l) => l.score >= 60 && l.stage !== 'won' && l.stage !== 'lost').length,
    pipeline: list.filter((l) => l.stage === 'qualified' || l.stage === 'won').length,
    won: list.filter((l) => l.stage === 'won').length,
    avg: list.length ? Math.round(list.reduce((a, l) => a + l.score, 0) / list.length) : 0,
  };

  return (
    <div className="wrap">
      <Toasts />
      <header className="top">
        <div>
          <h1>🚀 <span className="grad-text">LeadPilot</span></h1>
          <p className="sub">Self-hosted AI sales rep · WhatsApp leads on autopilot</p>
        </div>
        <div className={`live${apiOk ? '' : ' off'}`}>
          <span className="dot" /> {apiOk ? 'live · refresh 4s' : 'offline · retrying'}
        </div>
      </header>

      {error && <div className="error" role="alert">API unreachable: {error} — is `npm start` running?</div>}

      <nav className="tabs">
        <button className={tab === 'pipeline' ? 'active' : ''} onClick={() => setTab('pipeline')}>📊 Pipeline</button>
        <button className={tab === 'simulator' ? 'active' : ''} onClick={() => setTab('simulator')}>💬 Chat Simulator</button>
      </nav>

      {tab === 'pipeline' ? (
        <>
          <section className="stats">
            <div className="stat"><b>{stats.total}</b><span>leads</span></div>
            <div className="stat"><b>{stats.hot}</b><span>hot (score ≥ 60)</span></div>
            <div className="stat"><b>{stats.pipeline}</b><span>in pipeline</span></div>
            <div className="stat"><b>{stats.won}</b><span>won</span></div>
            <div className="stat"><b>{stats.avg}</b><span>avg score</span></div>
          </section>

          <main className="board">
            {STAGES.map((stage) => {
              const col = list.filter((l) => l.stage === stage.key);
              return (
                <section
                  className={`col${dragOver === stage.key ? ' dragover' : ''}`}
                  key={stage.key}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(stage.key); }}
                  onDragLeave={() => setDragOver((d) => (d === stage.key ? null : d))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(null);
                    const id = e.dataTransfer.getData('text/plain');
                    if (id) move(id, stage.key);
                  }}
                >
                  <h2 style={{ '--accent': stage.accent }}>
                    {stage.label} <span className="count">{col.length}</span>
                  </h2>
                  {col.length === 0 && <p className="empty">{EMPTY_HINTS[stage.key]}</p>}
                  {col.map((lead) => <LeadCard key={lead.id} lead={lead} onMove={move} />)}
                </section>
              );
            })}
          </main>
        </>
      ) : (
        <Simulator />
      )}
    </div>
  );
}
