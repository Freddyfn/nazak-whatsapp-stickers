import { exec } from 'node:child_process';
import { loadConfig } from '../config.js';
import { AllowlistStore } from '../storage/allowlist.js';
import { createWhatsAppBotController } from '../whatsapp/bot.js';
import { installSoundStickerProtoPatch } from '../whatsapp/soundStickerProto.js';
import { startControlPanelServer } from './server.js';

function openBrowser(url: string): void {
  if (process.platform === 'win32') {
    exec(`cmd /c start "" "${url}"`);
  } else if (process.platform === 'darwin') {
    exec(`open "${url}"`);
  } else {
    exec(`xdg-open "${url}"`);
  }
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
  const panel = await startControlPanelServer({ config, allowlist, bot });

  console.log(`\n🎛️  Panel de Control Nazak listo en: ${panel.url}`);
  console.log('   Usa el botón "Iniciar Bot" en la interfaz para conectar WhatsApp.\n');

  if (process.argv.includes('--open')) {
    openBrowser(panel.url);
  }
  if (process.argv.includes('--autostart')) {
    await bot.start();
  }

  const shutdown = async () => {
    await bot.stop();
    await panel.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

main().catch((err) => {
  console.error('❌ Error fatal iniciando el panel de control:', err);
  process.exit(1);
});
