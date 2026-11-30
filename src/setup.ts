import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { pathToFileURL } from 'node:url';
import type { AuthMethod } from './config.js';
import { normalizePhoneDigits } from './utils/phone.js';

export interface SetupAnswers {
  authMethod: AuthMethod;
  adminPhoneNumber: string;
  botPhoneNumber: string;
  stickerPackName: string;
  stickerAuthor: string;
  maxWebpKb: number;
  allowGroups: boolean;
  alertWebhookUrl?: string;
}

export function sanitizePhoneInput(raw: string): string | undefined {
  const digits = normalizePhoneDigits(raw);
  if (digits.length < 8 || digits.length > 16) return undefined;
  return digits;
}

export function buildEnvFileContent(answers: SetupAnswers): string {
  const safePackName = answers.stickerPackName.trim() || 'Nazak Stickers';
  const safeAuthor = answers.stickerAuthor.trim() || 'Nazak';
  const safeWebpKb = Number.isFinite(answers.maxWebpKb) && answers.maxWebpKb > 0 ? Math.round(answers.maxWebpKb) : 850;
  const safeBotPhone = answers.botPhoneNumber.trim();
  const safeWebhook = answers.alertWebhookUrl?.trim() ?? '';

  return [
    '# Nazak WhatsApp Sticker Bot configuration',
    `AUTH_METHOD=${answers.authMethod}`,
    `ADMIN_PHONE_NUMBER=${answers.adminPhoneNumber}`,
    `BOT_PHONE_NUMBER=${safeBotPhone}`,
    '',
    '# Sticker pack metadata',
    `STICKER_PACK_NAME=${safePackName}`,
    `STICKER_AUTHOR=${safeAuthor}`,
    '',
    '# Limits and access control',
    `MAX_WEBP_KB=${safeWebpKb}`,
    `ALLOW_GROUPS=${answers.allowGroups ? 'true' : 'false'}`,
    '',
    '# Storage and runtime',
    'AUTH_DIR=./auth_info',
    'DATA_DIR=./data',
    'LOG_LEVEL=info',
    'PANEL_PORT=3847',
    '',
    '# Optional webhook (Discord/Slack/ntfy) for WhatsApp logout alerts',
    `ALERT_WEBHOOK_URL=${safeWebhook}`,
    '',
  ].join('\n');
}

async function promptValidPhone(
  rl: readline.Interface,
  label: string,
  required: boolean
): Promise<string> {
  while (true) {
    const raw = (await rl.question(label)).trim();
    if (!raw && !required) return '';
    const digits = sanitizePhoneInput(raw);
    if (digits) return digits;
    console.log('  Invalid phone number. Include country code digits without "+" (e.g. 5215500000001).');
  }
}

export async function runInteractiveSetup(): Promise<void> {
  const envPath = path.resolve('.env');
  const forceOverwrite = process.argv.includes('--force');

  const rl = readline.createInterface({ input, output });
  try {
    console.log('\n🎵 Nazak — Interactive Setup\n');

    if (!forceOverwrite) {
      const exists = await fs
        .access(envPath)
        .then(() => true)
        .catch(() => false);
      if (exists) {
        const answer = (await rl.question('.env already exists. Overwrite it? (y/N): ')).trim().toLowerCase();
        if (answer !== 'y' && answer !== 'yes' && answer !== 's' && answer !== 'si') {
          console.log('Setup canceled. Existing .env was kept.');
          return;
        }
      }
    }

    const authChoice = (
      await rl.question('WhatsApp link method [1 = QR code (recommended), 2 = 8-digit pairing code] (1): ')
    ).trim();
    const authMethod: AuthMethod = authChoice === '2' || authChoice.toLowerCase() === 'pairing' ? 'pairing' : 'qr';

    const adminPhoneNumber = await promptValidPhone(
      rl,
      'Admin WhatsApp number (your personal phone with country code, no +): ',
      true
    );

    const botPhoneNumber =
      authMethod === 'pairing'
        ? await promptValidPhone(rl, 'Bot WhatsApp number (secondary account for pairing code, no +): ', true)
        : await promptValidPhone(rl, 'Bot WhatsApp number (optional in QR mode, press Enter to skip): ', false);

    const stickerPackName =
      (await rl.question('Default sticker pack name (Nazak Stickers): ')).trim() || 'Nazak Stickers';
    const stickerAuthor = (await rl.question('Default sticker author (Nazak): ')).trim() || 'Nazak';

    const rawKb = (await rl.question('Default max WebP size in KB (850, "max" command uses 995): ')).trim();
    const parsedKb = Number.parseInt(rawKb, 10);
    const maxWebpKb = Number.isFinite(parsedKb) && parsedKb >= 100 && parsedKb <= 1500 ? parsedKb : 850;

    const groupsRaw = (await rl.question('Allow bot usage inside WhatsApp groups? (y/N): ')).trim().toLowerCase();
    const allowGroups = groupsRaw === 'y' || groupsRaw === 'yes' || groupsRaw === 's' || groupsRaw === 'si';

    const alertWebhookUrl = (await rl.question('Optional disconnect alert webhook URL (Enter to skip): ')).trim();

    const content = buildEnvFileContent({
      authMethod,
      adminPhoneNumber,
      botPhoneNumber,
      stickerPackName,
      stickerAuthor,
      maxWebpKb,
      allowGroups,
      alertWebhookUrl,
    });

    await fs.writeFile(envPath, content, 'utf8');
    console.log(`\n✅ Saved configuration to ${envPath}\n`);
    console.log('Next steps:');
    console.log('  • Local web panel:   npm run panel:open');
    console.log('  • Local CLI mode:    npm start');
    console.log('  • Docker / VPS 24/7: docker compose up -d\n');
  } finally {
    rl.close();
  }
}

const isEntrypoint = Boolean(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url);
if (isEntrypoint) {
  runInteractiveSetup().catch((err) => {
    console.error('Setup failed:', err);
    process.exit(1);
  });
}
