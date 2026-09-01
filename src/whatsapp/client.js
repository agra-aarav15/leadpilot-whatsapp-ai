const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

/**
 * WhatsApp connection with persistent session (scan the QR only once).
 * startClient(onMessage) — onMessage(client, message) is called for every
 * incoming private-chat message (groups, statuses and own messages filtered out).
 */

function startClient(onMessage) {
  const client = new Client({
    authStrategy: new LocalAuth({ dataDir: '.wwebjs_auth' }),
    puppeteer: { headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] },
  });

  let qrCount = 0;
  client.on('qr', (qr) => {
    qrCount++;
    if (qrCount > 5) {
      console.error('\n❌ 5 QR codes expired without a scan — giving up on this attempt.');
      console.error('   Run `npm start` again when you are ready to scan.');
      console.error('   (The API + dashboard keep running; only the WhatsApp client stopped.)\n');
      client.destroy().catch(() => { });
      return;
    }
    console.log(`\n📲 Scan this QR in WhatsApp → Settings → Linked devices (attempt ${qrCount}/5):\n`);
    qrcode.generate(qr, { small: true });
  });

  client.on('ready', () => {
    console.log('✅ LeadPilot is connected and listening for leads.');
  });

  client.on('auth_failure', () => {
    console.error('❌ WhatsApp auth failed — delete .wwebjs_auth and rescan.');
  });

  client.on('message', async (message) => {
    try {
      const chat = await message.getChat();
      if (chat.isGroup || message.fromMe || message.isStatus) return;
      await onMessage(client, message);
    } catch (err) {
      console.error('Message handler error:', err);
    }
  });

  client.initialize();
  return client;
}

module.exports = { startClient };
