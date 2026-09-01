const config = require('./config');
const { startClient } = require('./whatsapp/client');
const { startApi, handleIncoming } = require('./server/api');

async function onMessage(client, message) {
  if (message.from === config.ownerNumber) return; // never talk to the owner

  const text = message.body?.trim();
  if (!text) return; // TODO phase: voice-note transcription (Whisper)

  // Same resilient pipeline as the simulator / webhook / n8n (extraction → scoring
  // → AI reply, with the graceful fallback reply so a lead is never left hanging).
  const out = await handleIncoming(message.from, message._data?.notifyName, text);
  if (out.reply) {
    await client.sendMessage(message.from, out.reply);
    const who = out.lead.name || message.from;
    console.log(`${out.handoff ? '🤝 Handoff' : '🤖'} replied to ${who}${out.degraded ? ` (${out.degraded})` : ''}`);
  }
}

process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));

if (process.env.SKIP_WHATSAPP === '1') {
  console.log('SKIP_WHATSAPP=1 → hosting API + dashboard only (no WhatsApp client).');
  console.log('Run `npm start` when ready to scan the QR and go live.');
} else {
  startClient(onMessage);
}
startApi(config.port);
console.log('🚀 LeadPilot starting...');
