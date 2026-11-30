import http from 'node:http';
import { loadConfig } from './config.js';
import { AllowlistStore } from './storage/allowlist.js';
import { createWhatsAppBotController, type BotController } from './whatsapp/bot.js';
import { installSoundStickerProtoPatch } from './whatsapp/soundStickerProto.js';

function startHealthServer(port: number, bot: BotController): http.Server {
  const server = http.createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/health' || path === '/') {
      // Keep liveness healthy on controlled logged_out state so Azure does not CrashLoop into a ban/spam loop.
      const snap = bot.getStatus();
      const alive = snap.status !== 'error';
      res.writeHead(alive ? 200 : 503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: alive }));
      return;
    }
    if (path === '/ready') {
      const snap = bot.getStatus();
      const ready = snap.status === 'connected';
      res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: ready }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`🩺 Health endpoint activo en :${port}/health`);
  });
  return server;
}

async function main(): Promise<void> {
  installSoundStickerProtoPatch();
  const config = loadConfig();
  const allowlist = await AllowlistStore.load(
    config.dataDir,
    config.adminPhoneNumber,
    config.botPhoneNumber
  );

  const bot = createWhatsAppBotController({ config, allowlist });
  const healthServer = config.healthPort ? startHealthServer(config.healthPort, bot) : undefined;

  const shutdown = async () => {
    await bot.stop();
    if (healthServer) {
      await new Promise<void>((resolve) => healthServer.close(() => resolve()));
    }
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });

  await bot.start();
}

main().catch((err) => {
  console.error('❌ Error fatal iniciando el bot:', err);
  process.exit(1);
});
