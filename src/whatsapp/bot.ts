import {
  Browsers,
  DisconnectReason,
  downloadContentFromMessage,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  getContentType,
  makeCacheableSignalKeyStore,
  makeWASocket,
  normalizeMessageContent,
  useMultiFileAuthState,
  type MediaType,
  type proto,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import fs from 'node:fs/promises';
import pino from 'pino';
import QRCode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';
import type { AppConfig } from '../config.js';
import {
  buildStickerOpusAudio,
  buildStickerWebp,
  buildVideoStickerBundle,
  type StickerExifMetadata,
} from '../media/ffmpegPipeline.js';
import { parseStickerOptions, type StickerCustomizationOptions } from '../media/optionsParser.js';
import type { AllowlistStore } from '../storage/allowlist.js';
import { PendingMediaStore } from '../storage/pendingMedia.js';
import { isGroupJid, isLidJid, isPnJid, normalizePhoneDigits, phonesMatch } from '../utils/phone.js';
import { handleTextCommand } from './commands.js';
import { sendSilentSticker, sendSoundSticker, sendTextReply } from './sender.js';
import { extractStickerFromAnyMessage } from './soundStickerProto.js';

interface BotDependencies {
  config: AppConfig;
  allowlist: AllowlistStore;
}

function bufferFromAsyncIterable(stream: AsyncIterable<Buffer | Uint8Array>): Promise<Buffer> {
  return (async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  })();
}

function getStickerExifMeta(
  senderPhone: string,
  options: StickerCustomizationOptions,
  allowlist: AllowlistStore,
  config: AppConfig
): StickerExifMetadata {
  const pref = allowlist.getPackPreference(senderPhone);
  return {
    packName: options.packName ?? pref?.packName ?? config.stickerPackName,
    author: options.author ?? pref?.author ?? config.stickerAuthor,
    emojis: options.emoji ? [options.emoji] : ['🎵'],
  };
}

function resolveStickerLimits(
  config: AppConfig,
  options: StickerCustomizationOptions
): { maxWebpBytes: number; defaultVideoDurationSec: number } {
  return {
    maxWebpBytes: options.maxLimit ? Math.max(config.maxWebpBytes, 995 * 1024) : config.maxWebpBytes,
    defaultVideoDurationSec: options.maxLimit ? config.maxVideoDurationSec : config.defaultVideoDurationSec,
  };
}

function getQuotedContent(content: proto.IMessage | undefined): proto.IMessage | undefined {
  if (!content) return undefined;
  const key = getContentType(content);
  if (!key) return undefined;
  const inner = content[key] as { contextInfo?: proto.IContextInfo | null } | undefined;
  const quoted = inner?.contextInfo?.quotedMessage;
  return quoted ? normalizeMessageContent(quoted) : undefined;
}

function getMessageText(content: proto.IMessage | undefined): string {
  if (!content) return '';
  if (content.conversation) return content.conversation;
  if (content.extendedTextMessage?.text) return content.extendedTextMessage.text;
  if (content.imageMessage?.caption) return content.imageMessage.caption;
  if (content.videoMessage?.caption) return content.videoMessage.caption;
  if (content.documentMessage?.caption) return content.documentMessage.caption;
  return '';
}

type DetectedMediaKind = 'video' | 'image' | 'audio' | 'sticker';

interface DetectedMedia {
  kind: DetectedMediaKind;
  downloadType: MediaType;
  mediaNode: Parameters<typeof downloadContentFromMessage>[0];
  fileLength: number;
  ext: string;
  isAnimated?: boolean;
}

function extFromMimetype(mimetype: string | null | undefined, fallback: string): string {
  if (!mimetype) return fallback;
  const sub = mimetype.split(';')[0]?.split('/')[1]?.trim().toLowerCase();
  if (!sub) return fallback;
  if (sub === 'jpeg') return '.jpg';
  if (sub === 'quicktime') return '.mov';
  if (sub === 'mpeg') return '.mp3';
  return `.${sub.replace(/[^a-z0-9]/g, '')}` || fallback;
}

function detectMedia(content: proto.IMessage | undefined): DetectedMedia | undefined {
  if (!content) return undefined;
  if (content.videoMessage) {
    return {
      kind: 'video',
      downloadType: 'video',
      mediaNode: content.videoMessage,
      fileLength: Number(content.videoMessage.fileLength ?? 0),
      ext: extFromMimetype(content.videoMessage.mimetype, '.mp4'),
    };
  }
  if (content.imageMessage) {
    return {
      kind: 'image',
      downloadType: 'image',
      mediaNode: content.imageMessage,
      fileLength: Number(content.imageMessage.fileLength ?? 0),
      ext: extFromMimetype(content.imageMessage.mimetype, '.jpg'),
    };
  }
  if (content.audioMessage) {
    return {
      kind: 'audio',
      downloadType: 'audio',
      mediaNode: content.audioMessage,
      fileLength: Number(content.audioMessage.fileLength ?? 0),
      ext: extFromMimetype(content.audioMessage.mimetype, '.ogg'),
    };
  }
  const sticker = extractStickerFromAnyMessage(content);
  if (sticker) {
    return {
      kind: 'sticker',
      downloadType: 'sticker',
      mediaNode: sticker,
      fileLength: Number(sticker.fileLength ?? 0),
      ext: '.webp',
      isAnimated: Boolean(sticker.isAnimated),
    };
  }
  if (content.documentMessage) {
    const mime = (content.documentMessage.mimetype ?? '').toLowerCase();
    if (mime.startsWith('video/')) {
      return {
        kind: 'video',
        downloadType: 'document',
        mediaNode: content.documentMessage,
        fileLength: Number(content.documentMessage.fileLength ?? 0),
        ext: extFromMimetype(mime, '.mp4'),
      };
    }
    if (mime.startsWith('image/')) {
      return {
        kind: 'image',
        downloadType: 'document',
        mediaNode: content.documentMessage,
        fileLength: Number(content.documentMessage.fileLength ?? 0),
        ext: extFromMimetype(mime, '.png'),
      };
    }
    if (mime.startsWith('audio/')) {
      return {
        kind: 'audio',
        downloadType: 'document',
        mediaNode: content.documentMessage,
        fileLength: Number(content.documentMessage.fileLength ?? 0),
        ext: extFromMimetype(mime, '.mp3'),
      };
    }
  }
  return undefined;
}

export type BotRunStatus =
  | 'stopped'
  | 'starting'
  | 'pairing'
  | 'qr'
  | 'connected'
  | 'reconnecting'
  | 'logged_out'
  | 'error';

export type LogLevel = 'info' | 'warn' | 'error' | 'sticker';

export interface BotLogEntry {
  id: number;
  ts: string;
  level: LogLevel;
  message: string;
}

export interface BotStatusSnapshot {
  status: BotRunStatus;
  botPhoneNumber: string;
  adminPhoneNumber: string;
  authMethod: string;
  pairingCode?: string;
  qrDataUrl?: string;
  connectedSince?: string;
  stickersSent: number;
  soundStickersSent: number;
  blockedCount: number;
  lastError?: string;
  logs: BotLogEntry[];
}

export interface BotController {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  restart: () => Promise<void>;
  resetSession: () => Promise<void>;
  getStatus: () => BotStatusSnapshot;
  subscribe: (listener: (snapshot: BotStatusSnapshot) => void) => () => void;
}

export function createWhatsAppBotController({ config, allowlist }: BotDependencies): BotController {
  const logger = pino({ level: config.logLevel });
  const pendingMedia = new PendingMediaStore();
  const sentMessageIds = new Set<string>();
  const listeners = new Set<(snapshot: BotStatusSnapshot) => void>();
  const logs: BotLogEntry[] = [];

  let nextLogId = 1;
  let reconnectDelayMs = 2000;
  let stopped = true;
  let activeSock: WASocket | undefined;
  let reconnectTimer: NodeJS.Timeout | undefined;
  let pairingTimer: NodeJS.Timeout | undefined;
  let connectionGeneration = 0;

  let status: BotRunStatus = 'stopped';
  let runtimeBotPhone = config.botPhoneNumber;
  let pairingCode: string | undefined;
  let qrDataUrl: string | undefined;
  let connectedSince: string | undefined;
  let stickersSent = 0;
  let soundStickersSent = 0;
  let blockedCount = 0;
  let lastError: string | undefined;

  const resolveEffectiveBotPhone = (sock?: WASocket): string =>
    runtimeBotPhone || normalizePhoneDigits(sock?.user?.id ?? '');

  const getStatus = (): BotStatusSnapshot => ({
    status,
    botPhoneNumber: runtimeBotPhone,
    adminPhoneNumber: allowlist.getAdminPhone(),
    authMethod: config.authMethod,
    pairingCode,
    qrDataUrl,
    connectedSince,
    stickersSent,
    soundStickersSent,
    blockedCount,
    lastError,
    logs: [...logs],
  });

  const emitSnapshot = () => {
    const snap = getStatus();
    for (const listener of listeners) {
      try {
        listener(snap);
      } catch {
        // Ignore failing subscriber callbacks.
      }
    }
  };

  const pushLog = (level: LogLevel, message: string) => {
    const entry: BotLogEntry = {
      id: nextLogId++,
      ts: new Date().toISOString(),
      level,
      message,
    };
    logs.push(entry);
    if (logs.length > 200) {
      logs.shift();
    }
    if (level === 'error') {
      console.error(`[${entry.ts}] ❌ ${message}`);
    } else if (level === 'warn') {
      console.warn(`[${entry.ts}] ⚠️ ${message}`);
    } else {
      console.log(`[${entry.ts}] ${message}`);
    }
    emitSnapshot();
  };

  const setStatus = (next: BotRunStatus, patch?: Partial<Pick<BotStatusSnapshot, 'pairingCode' | 'qrDataUrl' | 'connectedSince' | 'lastError'>>) => {
    status = next;
    if (patch) {
      if ('pairingCode' in patch) pairingCode = patch.pairingCode;
      if ('qrDataUrl' in patch) qrDataUrl = patch.qrDataUrl;
      if ('connectedSince' in patch) connectedSince = patch.connectedSince;
      if ('lastError' in patch) lastError = patch.lastError;
    }
    emitSnapshot();
  };

  const trackSentId = (id?: string | null) => {
    if (!id) return;
    sentMessageIds.add(id);
    if (sentMessageIds.size > 1000) {
      const oldest = sentMessageIds.values().next().value;
      if (oldest) sentMessageIds.delete(oldest);
    }
  };

  async function sendLogoutAlert(reasonText: string): Promise<void> {
    if (!config.alertWebhookUrl) return;
    try {
      const botLabel = runtimeBotPhone ? ` (+${runtimeBotPhone})` : '';
      const message = `⚠️ Nazak Bot${botLabel} se desconectó: ${reasonText}`;
      await fetch(config.alertWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: message, text: message }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Alert webhook is strictly best-effort.
    }
  }

  async function resolveSenderPhone(sock: WASocket, msg: WAMessage): Promise<string | undefined> {
    const key = msg.key as typeof msg.key & { remoteJidAlt?: string; participantAlt?: string };
    const candidates = [key.participantAlt, key.remoteJidAlt, key.participant, key.remoteJid];

    for (const jid of candidates) {
      if (isPnJid(jid) && jid) {
        const digits = normalizePhoneDigits(jid);
        const lidCandidate = isLidJid(key.participant)
          ? key.participant
          : isLidJid(key.remoteJid)
            ? key.remoteJid
            : undefined;
        if (lidCandidate) {
          await allowlist.rememberLidMapping(lidCandidate, digits);
        }
        return digits;
      }
    }

    const lidJid = isLidJid(key.participant)
      ? key.participant
      : isLidJid(key.remoteJid)
        ? key.remoteJid
        : undefined;

    if (!lidJid) return undefined;

    try {
      const pnJid = await sock.signalRepository?.lidMapping?.getPNForLID(lidJid);
      if (pnJid) {
        const digits = normalizePhoneDigits(pnJid);
        if (digits) {
          await allowlist.rememberLidMapping(lidJid, digits);
          return digits;
        }
      }
    } catch {
      // Fall back to local cache if signal mapping lookup fails.
    }

    return allowlist.getPhoneForLid(lidJid);
  }

  async function react(sock: WASocket, msg: WAMessage, emoji: string): Promise<void> {
    const jid = msg.key.remoteJid;
    if (!jid) return;
    try {
      const sent = await sock.sendMessage(jid, {
        react: { text: emoji, key: msg.key },
      });
      trackSentId(sent?.key?.id);
    } catch {
      // Reactions are best-effort only.
    }
  }

  async function savePendingDraftAndNotify(
    sock: WASocket,
    msg: WAMessage,
    senderPhone: string,
    webpBuffer: Buffer,
    isAnimated: boolean,
    durationSec: number,
    options: StickerCustomizationOptions,
    promptText: string
  ): Promise<void> {
    const jid = msg.key.remoteJid!;
    pendingMedia.set(
      senderPhone,
      { webpBuffer, isAnimated, durationSec, options },
      () => {
        pushLog('info', `Sticker en espera de +${senderPhone} cancelado automáticamente (1 min sin audio).`);
        if (stopped || activeSock !== sock) return;
        void sendTextReply(
          sock,
          jid,
          '⌛ Se canceló automáticamente el sticker en espera porque pasó *1 minuto* sin recibir audio.',
          msg,
          trackSentId
        ).catch(() => undefined);
      }
    );

    await sendTextReply(sock, jid, promptText, msg, trackSentId);
  }

  async function handleStickerOrVideoCreation(
    sock: WASocket,
    msg: WAMessage,
    senderPhone: string,
    mediaBuffer: Buffer,
    inputExt: string,
    isStaticInput: boolean,
    options: StickerCustomizationOptions
  ): Promise<void> {
    const jid = msg.key.remoteJid!;
    const exifMeta = getStickerExifMeta(senderPhone, options, allowlist, config);
    const limits = resolveStickerLimits(config, options);
    const quotedMedia = detectMedia(getQuotedContent(normalizeMessageContent(msg.message)));

    // Primary fast & frame-accurate path: video with its own audio in one unified FFmpeg pass
    if (!isStaticInput && options.audioMode === 'keep' && quotedMedia?.kind !== 'audio') {
      const bundle = await buildVideoStickerBundle(
        mediaBuffer,
        inputExt,
        options,
        exifMeta,
        limits.maxWebpBytes,
        config.maxAudioBytes,
        limits.defaultVideoDurationSec,
        config.maxVideoDurationSec,
        true
      );

      if (bundle.audio) {
        await sendSoundSticker({
          sock,
          jid,
          webpBuffer: bundle.webp.webpBuffer,
          isAnimated: true,
          oggBuffer: bundle.audio.oggBuffer,
          audioSeconds: bundle.audio.seconds,
          emoji: options.emoji,
          quoted: msg,
          trackSentId,
        });
        stickersSent += 1;
        soundStickersSent += 1;
        pushLog(
          'sticker',
          `Sound Sticker enviado a +${senderPhone} (${(bundle.webp.webpBuffer.length / 1024).toFixed(0)} KB WebP, ${bundle.webp.usedFps ?? 20}fps q=${bundle.webp.usedQuality}, ${bundle.audio.seconds}s audio)`
        );
        return;
      }

      await sendSilentSticker(sock, jid, bundle.webp.webpBuffer, msg, trackSentId);
      stickersSent += 1;
      pushLog(
        'sticker',
        `Sticker silencioso enviado a +${senderPhone} (${(bundle.webp.webpBuffer.length / 1024).toFixed(0)} KB WebP, ${bundle.webp.usedFps ?? 20}fps q=${bundle.webp.usedQuality})`
      );
      return;
    }

    const webpResult = await buildStickerWebp(
      mediaBuffer,
      inputExt,
      options,
      exifMeta,
      limits.maxWebpBytes,
      isStaticInput,
      limits.defaultVideoDurationSec,
      config.maxVideoDurationSec
    );

    if (options.audioMode === 'wait_audio') {
      await savePendingDraftAndNotify(
        sock,
        msg,
        senderPhone,
        webpResult.webpBuffer,
        webpResult.isAnimated,
        webpResult.durationSec,
        options,
        '🎬 Listo, ya tengo la parte visual preparada. Mándame una *nota de voz* o *archivo de audio* (máx. 10s) dentro de *1 minuto* para pegárselo.\n_(Si cambias de idea escribe `!cancelar`, o se cancelará solo en 1 min)_'
      );
      return;
    }

    if (quotedMedia?.kind === 'audio') {
      const audioStream = await downloadContentFromMessage(quotedMedia.mediaNode, quotedMedia.downloadType);
      const audioBuf = await bufferFromAsyncIterable(audioStream);
      const overrideDuration = webpResult.isAnimated
        ? Math.min(webpResult.durationSec, config.maxVideoDurationSec)
        : undefined;
      const opus = await buildStickerOpusAudio(
        audioBuf,
        quotedMedia.ext,
        { ...options, startSec: undefined },
        config.maxImageAudioDurationSec,
        config.maxAudioBytes,
        overrideDuration
      );
      await sendSoundSticker({
        sock,
        jid,
        webpBuffer: webpResult.webpBuffer,
        isAnimated: webpResult.isAnimated,
        oggBuffer: opus.oggBuffer,
        audioSeconds: opus.seconds,
        emoji: options.emoji,
        quoted: msg,
        trackSentId,
      });
      stickersSent += 1;
      soundStickersSent += 1;
      pushLog(
        'sticker',
        `Sound Sticker enviado a +${senderPhone} (${(webpResult.webpBuffer.length / 1024).toFixed(0)} KB WebP, ${webpResult.usedFps ?? 1}fps q=${webpResult.usedQuality}, ${opus.seconds}s audio)`
      );
      return;
    }

    await sendSilentSticker(sock, jid, webpResult.webpBuffer, msg, trackSentId);
    stickersSent += 1;
    pushLog(
      'sticker',
      `Sticker silencioso enviado a +${senderPhone} (${(webpResult.webpBuffer.length / 1024).toFixed(0)} KB WebP, ${webpResult.usedFps ?? 1}fps q=${webpResult.usedQuality})`
    );
  }

  async function processIncomingMessage(sock: WASocket, msg: WAMessage): Promise<void> {
    const remoteJid = msg.key.remoteJid;
    if (!remoteJid || remoteJid === 'status@broadcast' || remoteJid.endsWith('@newsletter')) {
      return;
    }
    if (msg.key.id && sentMessageIds.has(msg.key.id)) {
      return;
    }
    if (isGroupJid(remoteJid) && !config.allowGroups) {
      return;
    }

    const senderPhone = await resolveSenderPhone(sock, msg);
    if (!senderPhone) {
      logger.debug({ remoteJid }, 'Ignorando mensaje sin número identificable');
      return;
    }

    // If sent from this secondary bot phone itself, only accept in self-chat so normal manual chats are untouched.
    if (msg.key.fromMe) {
      const effectiveBotPhone = resolveEffectiveBotPhone(sock);
      if (!effectiveBotPhone || !phonesMatch(senderPhone, effectiveBotPhone)) {
        return;
      }
      if (isLidJid(remoteJid)) {
        const botLidUser = sock.user?.lid?.split('@')[0]?.split(':')[0];
        const remoteLidUser = remoteJid.split('@')[0]?.split(':')[0];
        const mappedPn = await resolveSenderPhone(sock, {
          ...msg,
          key: { remoteJid },
        });
        const isSelfLid = Boolean(botLidUser && remoteLidUser && botLidUser === remoteLidUser);
        const isSelfMapped = Boolean(mappedPn && phonesMatch(mappedPn, effectiveBotPhone));
        if (!isSelfLid && !isSelfMapped) {
          return;
        }
      } else {
        const remoteDigits = normalizePhoneDigits(remoteJid);
        if (!phonesMatch(remoteDigits, effectiveBotPhone)) {
          return;
        }
      }
    }

    if (!allowlist.isAllowed(senderPhone)) {
      blockedCount += 1;
      pushLog('warn', `Mensaje ignorado por allowlist: +${senderPhone}`);
      return;
    }

    const content = normalizeMessageContent(msg.message);
    if (!content) return;

    const quotedContent = getQuotedContent(content);
    const text = getMessageText(content);
    const attachedVCard = content.contactMessage?.vcard ?? undefined;
    const quotedVCard = quotedContent?.contactMessage?.vcard ?? undefined;

    // 1. Check text commands (!ayuda, !permitir, !quitar, !lista, !pack, !estado, !cancelar)
    if (text.trim().startsWith('!') || text.trim().startsWith('/start') || attachedVCard) {
      const cmdRes = await handleTextCommand({
        text,
        senderPhone,
        isAdmin: allowlist.isAdmin(senderPhone),
        botPhoneNumber: resolveEffectiveBotPhone(sock),
        quotedVCard,
        attachedVCard,
        config,
        allowlist,
        pendingMedia,
      });
      if (cmdRes.handled) {
        pushLog('info', `Comando ejecutado por +${senderPhone}: ${text.trim().split(/\s+/)[0] || 'contacto'}`);
        if (cmdRes.replyText) {
          await sendTextReply(sock, remoteJid, cmdRes.replyText, msg, trackSentId);
        }
        return;
      }
    }

    const options = parseStickerOptions(text);
    const detected = detectMedia(content);
    if (!detected) return;

    if ((detected.kind === 'video' || detected.kind === 'audio') && detected.fileLength > config.maxVideoBytes) {
      await sendTextReply(
        sock,
        remoteJid,
        `⚠️ El archivo supera el máximo permitido (${Math.round(config.maxVideoBytes / (1024 * 1024))} MB).`,
        msg,
        trackSentId
      );
      return;
    }

    await react(sock, msg, '⏳');
    try {
      const mediaBuffer =
        detected.downloadType === 'sticker' || detected.downloadType === 'document'
          ? await bufferFromAsyncIterable(await downloadContentFromMessage(detected.mediaNode, detected.downloadType))
          : await downloadMediaMessage(msg, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });

      if (mediaBuffer.length > config.maxVideoBytes) {
        await react(sock, msg, '⚠️');
        await sendTextReply(
          sock,
          remoteJid,
          `⚠️ El archivo descargado supera el máximo permitido (${Math.round(config.maxVideoBytes / (1024 * 1024))} MB).`,
          msg,
          trackSentId
        );
        return;
      }

      if (detected.kind === 'video' || detected.kind === 'image') {
        await handleStickerOrVideoCreation(
          sock,
          msg,
          senderPhone,
          mediaBuffer,
          detected.ext,
          detected.kind === 'image',
          options
        );
        await react(sock, msg, '✅');
        return;
      }

      if (detected.kind === 'sticker') {
        await react(sock, msg, '✅');
        await savePendingDraftAndNotify(
          sock,
          msg,
          senderPhone,
          mediaBuffer,
          Boolean(detected.isAnimated),
          0,
          options,
          '📌 Sticker guardado en espera. Mándame una *nota de voz* o *audio* (máx. 10s) dentro de *1 minuto* para convertirlo en Sound Sticker.\n_(Si no mandas audio en 1 min o escribes `!cancelar`, se cancelará automáticamente)_'
        );
        return;
      }

      // Audio / voice note -> combine with quoted visual or pending draft
      const quotedMedia = detectMedia(quotedContent);
      let visualWebp: Buffer | undefined;
      let isAnimated = false;
      let audioOpts = options;
      let emoji = options.emoji;
      let targetDurationSec: number | undefined;

      if (quotedMedia && (quotedMedia.kind === 'sticker' || quotedMedia.kind === 'video' || quotedMedia.kind === 'image')) {
        const quotedBuf = await bufferFromAsyncIterable(
          await downloadContentFromMessage(quotedMedia.mediaNode, quotedMedia.downloadType)
        );
        if (quotedBuf.length > config.maxVideoBytes) {
          throw new Error(`El archivo citado supera el máximo permitido (${Math.round(config.maxVideoBytes / (1024 * 1024))} MB).`);
        }
        if (quotedMedia.kind === 'sticker') {
          visualWebp = quotedBuf;
          isAnimated = Boolean(quotedMedia.isAnimated);
        } else {
          const isStatic = quotedMedia.kind === 'image';
          const exifMeta = getStickerExifMeta(senderPhone, options, allowlist, config);
          const limits = resolveStickerLimits(config, options);
          const webpRes = await buildStickerWebp(
            quotedBuf,
            quotedMedia.ext,
            options,
            exifMeta,
            limits.maxWebpBytes,
            isStatic,
            limits.defaultVideoDurationSec,
            config.maxVideoDurationSec
          );
          visualWebp = webpRes.webpBuffer;
          isAnimated = webpRes.isAnimated;
          targetDurationSec = isStatic ? undefined : webpRes.durationSec;
          audioOpts = { ...options, startSec: undefined };
        }
      } else {
        const draft = pendingMedia.consume(senderPhone);
        if (draft) {
          visualWebp = draft.webpBuffer;
          isAnimated = draft.isAnimated;
          emoji = options.emoji ?? draft.options.emoji;
          if (draft.isAnimated && draft.durationSec > 0) {
            targetDurationSec = draft.durationSec;
          }
        }
      }

      if (!visualWebp) {
        await react(sock, msg, 'ℹ️');
        await sendTextReply(
          sock,
          remoteJid,
          'Para pegar ese audio a un sticker:\n1️⃣ Envía un *video/imagen* con `!audio` y luego manda este audio, o\n2️⃣ *Responde* a un video, imagen o sticker enviando la nota de voz.',
          msg,
          trackSentId
        );
        return;
      }

      const opus = await buildStickerOpusAudio(
        mediaBuffer,
        detected.ext,
        audioOpts,
        config.maxImageAudioDurationSec,
        config.maxAudioBytes,
        targetDurationSec
      );

      await sendSoundSticker({
        sock,
        jid: remoteJid,
        webpBuffer: visualWebp,
        isAnimated,
        oggBuffer: opus.oggBuffer,
        audioSeconds: opus.seconds,
        emoji,
        quoted: msg,
        trackSentId,
      });
      stickersSent += 1;
      soundStickersSent += 1;
      pushLog(
        'sticker',
        `Sound Sticker combinado enviado a +${senderPhone} (${(visualWebp.length / 1024).toFixed(0)} KB WebP, ${opus.seconds}s audio)`
      );
      await react(sock, msg, '✅');
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'error inesperado';
      logger.error({ err, kind: detected.kind }, 'Error procesando media');
      pushLog('error', `Error procesando ${detected.kind} de +${senderPhone}: ${errMsg}`);
      await react(sock, msg, '❌');
      await sendTextReply(
        sock,
        remoteJid,
        `❌ No pude procesar ese archivo: ${errMsg}`,
        msg,
        trackSentId
      );
    }
  }

  function clearTimers(): void {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    }
    if (pairingTimer) {
      clearTimeout(pairingTimer);
      pairingTimer = undefined;
    }
  }

  async function connect(gen: number): Promise<void> {
    if (stopped || gen !== connectionGeneration) return;

    await fs.mkdir(config.authDir, { recursive: true });
    let authState = await useMultiFileAuthState(config.authDir);
    if (
      !authState.state.creds.registered &&
      authState.state.creds.me?.id &&
      config.botPhoneNumber &&
      !phonesMatch(normalizePhoneDigits(authState.state.creds.me.id), config.botPhoneNumber)
    ) {
      await fs.rm(config.authDir, { recursive: true, force: true });
      await fs.mkdir(config.authDir, { recursive: true });
      authState = await useMultiFileAuthState(config.authDir);
    }
    const { state, saveCreds } = authState;
    const { version } = await fetchLatestBaileysVersion();
    if (stopped || gen !== connectionGeneration) return;

    let pairingRequested = false;

    const sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
      browser: Browsers.ubuntu('Chrome'),
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
    });
    activeSock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('lid-mapping.update', async (mapping) => {
      try {
        if (mapping?.lid && mapping?.pn) {
          await allowlist.rememberLidMapping(mapping.lid, mapping.pn);
        }
      } catch (err) {
        logger.warn({ err }, 'No se pudo guardar lid-mapping');
      }
    });

    sock.ev.on('connection.update', async (update) => {
      if (stopped || gen !== connectionGeneration) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr && !state.creds.registered) {
        if (config.authMethod === 'pairing' && config.botPhoneNumber && !pairingRequested) {
          pairingRequested = true;
          pairingTimer = setTimeout(async () => {
            if (stopped || gen !== connectionGeneration) return;
            try {
              const code = await sock.requestPairingCode(config.botPhoneNumber);
              const formatted = code.match(/.{1,4}/g)?.join('-') ?? code;
              setStatus('pairing', { pairingCode: formatted, qrDataUrl: undefined, lastError: undefined });
              pushLog('info', `Código de vinculación listo para +${config.botPhoneNumber}: ${formatted}`);
              console.log('\n=================================================');
              console.log(`📱 CÓDIGO DE VINCULACIÓN PARA +${config.botPhoneNumber}:`);
              console.log(`👉   ${formatted}   👈`);
              console.log('Abre WhatsApp en ese número -> Dispositivos vinculados ->');
              console.log('Vincular un dispositivo -> Vincular con el número de teléfono.');
              console.log('=================================================\n');
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              pushLog('warn', `Falló pairing code (${errMsg}); generando QR como respaldo`);
              const dataUrl = await QRCode.toDataURL(qr).catch(() => undefined);
              setStatus('qr', { qrDataUrl: dataUrl, pairingCode: undefined });
              qrcodeTerminal.generate(qr, { small: true });
            }
          }, 1500);
        } else {
          const dataUrl = await QRCode.toDataURL(qr).catch(() => undefined);
          setStatus('qr', { qrDataUrl: dataUrl, pairingCode: undefined, lastError: undefined });
          const targetSuffix = config.botPhoneNumber ? ` (+${config.botPhoneNumber})` : '';
          pushLog('info', `QR generado para vincular el bot${targetSuffix}`);
          console.log(`\n📱 Escanea este QR con WhatsApp${targetSuffix}:\n`);
          qrcodeTerminal.generate(qr, { small: true });
        }
      }

      if (connection === 'open') {
        reconnectDelayMs = 2000;
        const detectedPhone = normalizePhoneDigits(sock.user?.id ?? '');
        if (detectedPhone) {
          runtimeBotPhone = detectedPhone;
          if (!allowlist.isAllowed(detectedPhone)) {
            void allowlist.addUser(detectedPhone, 'system', 'Bot (Auto-chat)').catch(() => undefined);
          }
        }
        setStatus('connected', {
          pairingCode: undefined,
          qrDataUrl: undefined,
          connectedSince: new Date().toISOString(),
          lastError: undefined,
        });
        const displayBot = runtimeBotPhone ? `+${runtimeBotPhone}` : 'QR';
        pushLog(
          'info',
          `Bot conectado como ${displayBot} | Admin: +${allowlist.getAdminPhone()} | Permitidos: ${allowlist.listUsers().length}`
        );
      }

      if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut && !stopped && gen === connectionGeneration;
        logger.warn({ statusCode, shouldReconnect }, 'Conexión cerrada');

        if (statusCode === DisconnectReason.loggedOut) {
          stopped = true;
          activeSock = undefined;
          setStatus('logged_out', {
            pairingCode: undefined,
            qrDataUrl: undefined,
            connectedSince: undefined,
            lastError: 'Sesión cerrada desde el teléfono. Usa "Reiniciar sesión" (local), borra auth_info/ en VPS o usa azure-relink.ps1 (Azure) para volver a vincular.',
          });
          pushLog(
            'error',
            'Sesión cerrada desde el teléfono (loggedOut). Re-vincula usando el panel local ("Reiniciar sesión"), limpiando auth_info/ o ejecutando .\\deploy\\azure-relink.ps1 en Azure.'
          );
          void sendLogoutAlert('Sesión cerrada desde WhatsApp (loggedOut). Vuelve a vincular la sesión.');
          return;
        }

        if (shouldReconnect) {
          const delay = reconnectDelayMs;
          reconnectDelayMs = Math.min(reconnectDelayMs * 2, 30_000);
          setStatus('reconnecting', { connectedSince: undefined });
          pushLog('warn', `Conexión cerrada (código ${statusCode ?? '?'}). Reintentando en ${Math.round(delay / 1000)}s...`);
          reconnectTimer = setTimeout(() => {
            void connect(gen);
          }, delay);
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (stopped || gen !== connectionGeneration || type !== 'notify') return;
      for (const msg of messages) {
        try {
          await processIncomingMessage(sock, msg);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          logger.error({ err, msgId: msg.key?.id }, 'Error no controlado procesando mensaje');
          pushLog('error', `Error procesando mensaje: ${errMsg}`);
        }
      }
    });
  }

  return {
    async start() {
      if (!stopped && (status === 'starting' || status === 'connected' || status === 'pairing' || status === 'qr' || status === 'reconnecting')) {
        return;
      }
      stopped = false;
      reconnectDelayMs = 2000;
      const gen = ++connectionGeneration;
      setStatus('starting', { pairingCode: undefined, qrDataUrl: undefined, lastError: undefined });
      const targetInfo = runtimeBotPhone ? `para +${runtimeBotPhone}` : '(modo QR)';
      pushLog('info', `Iniciando Nazak Bot ${targetInfo}...`);
      try {
        await connect(gen);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        stopped = true;
        setStatus('error', { lastError: errMsg });
        pushLog('error', `No se pudo iniciar el bot: ${errMsg}`);
      }
    },

    async stop() {
      if (stopped && !activeSock) return;
      stopped = true;
      connectionGeneration += 1;
      clearTimers();
      pendingMedia.clearAll();
      const sock = activeSock;
      activeSock = undefined;
      if (sock) {
        try {
          sock.end(undefined);
        } catch {
          // Ignore errors closing socket cleanly.
        }
      }
      setStatus('stopped', { pairingCode: undefined, qrDataUrl: undefined, connectedSince: undefined });
      pushLog('info', 'Bot detenido.');
    },

    async restart() {
      await this.stop();
      await this.start();
    },

    async resetSession() {
      await this.stop();
      await fs.rm(config.authDir, { recursive: true, force: true });
      await fs.mkdir(config.authDir, { recursive: true });
      setStatus('stopped', { pairingCode: undefined, qrDataUrl: undefined, connectedSince: undefined, lastError: undefined });
      pushLog('warn', 'Sesión de WhatsApp eliminada. Inicia el bot para vincular de nuevo.');
    },

    getStatus,

    subscribe(listener) {
      listeners.add(listener);
      listener(getStatus());
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
