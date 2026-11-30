import 'dotenv/config';
import path from 'node:path';
import { normalizePhoneDigits } from './utils/phone.js';

export type AuthMethod = 'pairing' | 'qr';

export interface AppConfig {
  botPhoneNumber: string;
  adminPhoneNumber: string;
  authMethod: AuthMethod;
  stickerPackName: string;
  stickerAuthor: string;
  authDir: string;
  dataDir: string;
  logLevel: string;
  allowGroups: boolean;
  maxVideoBytes: number;
  defaultVideoDurationSec: number;
  maxVideoDurationSec: number;
  maxImageAudioDurationSec: number;
  maxWebpBytes: number;
  maxAudioBytes: number;
  panelPort: number;
  healthPort?: number;
  alertWebhookUrl?: string;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const rawAuthMethod = (env.AUTH_METHOD ?? 'qr').trim().toLowerCase();
  const authMethod: AuthMethod = rawAuthMethod === 'pairing' ? 'pairing' : 'qr';

  const botPhoneNumber = normalizePhoneDigits(env.BOT_PHONE_NUMBER ?? '');
  const adminPhoneNumber = normalizePhoneDigits(env.ADMIN_PHONE_NUMBER ?? '');

  if (!adminPhoneNumber) {
    throw new Error(
      'ADMIN_PHONE_NUMBER is required (digits with country code, without +). Run "npm run setup" or configure .env.'
    );
  }
  if (authMethod === 'pairing' && !botPhoneNumber) {
    throw new Error(
      'BOT_PHONE_NUMBER is required when AUTH_METHOD=pairing (or switch to AUTH_METHOD=qr). Run "npm run setup".'
    );
  }

  const authDir = path.resolve(env.AUTH_DIR ?? './auth_info');
  const dataDir = path.resolve(env.DATA_DIR ?? './data');

  return {
    botPhoneNumber,
    adminPhoneNumber,
    authMethod,
    stickerPackName: (env.STICKER_PACK_NAME ?? 'Nazak Stickers').trim() || 'Nazak Stickers',
    stickerAuthor: (env.STICKER_AUTHOR ?? 'Nazak').trim() || 'Nazak',
    authDir,
    dataDir,
    logLevel: (env.LOG_LEVEL ?? 'info').trim(),
    allowGroups: (env.ALLOW_GROUPS ?? 'false').trim().toLowerCase() === 'true',
    maxVideoBytes: parsePositiveInt(env.MAX_VIDEO_MB, 25) * 1024 * 1024,
    defaultVideoDurationSec: 5,
    maxVideoDurationSec: 10,
    maxImageAudioDurationSec: 10,
    maxWebpBytes: parsePositiveInt(env.MAX_WEBP_KB, 850) * 1024,
    maxAudioBytes: 950 * 1024,
    panelPort: parsePositiveInt(env.PANEL_PORT, 3847),
    healthPort: env.HEALTH_PORT ? parsePositiveInt(env.HEALTH_PORT, 8080) : undefined,
    alertWebhookUrl: env.ALERT_WEBHOOK_URL?.trim() || undefined,
  };
}
