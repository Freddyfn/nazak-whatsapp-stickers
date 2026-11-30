import crypto from 'node:crypto';
import {
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  type proto,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import type { SoundStickerMessage } from './soundStickerProto.js';

export interface SendSoundStickerParams {
  sock: WASocket;
  jid: string;
  webpBuffer: Buffer;
  isAnimated: boolean;
  oggBuffer: Buffer;
  audioSeconds: number;
  emoji?: string;
  quoted?: WAMessage;
  trackSentId: (id?: string | null) => void;
}

export async function sendSoundSticker({
  sock,
  jid,
  webpBuffer,
  isAnimated,
  oggBuffer,
  audioSeconds,
  emoji,
  quoted,
  trackSentId,
}: SendSoundStickerParams): Promise<string> {
  const userJid = sock.user?.id;
  if (!userJid) {
    throw new Error('La sesión de WhatsApp aún no está lista (user.id ausente).');
  }

  const [stickerPrepared, audioPrepared] = await Promise.all([
    prepareWAMessageMedia(
      { sticker: webpBuffer, isAnimated },
      { upload: sock.waUploadToServer }
    ),
    prepareWAMessageMedia(
      {
        audio: oggBuffer,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: false,
        seconds: audioSeconds,
      },
      { upload: sock.waUploadToServer }
    ),
  ]);

  if (!stickerPrepared.stickerMessage || !audioPrepared.audioMessage) {
    throw new Error('No se pudieron subir los archivos multimedia del sticker con audio.');
  }

  const stickerMsg: SoundStickerMessage = Object.assign(stickerPrepared.stickerMessage, {
    width: 512,
    height: 512,
    isAnimated,
    stickerSentTs: Date.now(),
    soundFlag: 0,
    ...(emoji ? { stickerEmoji: emoji } : {}),
    audioMessage: audioPrepared.audioMessage,
  });

  const payload: proto.IMessage = {
    stickerMessage: stickerMsg,
    messageContextInfo: {
      messageSecret: crypto.randomBytes(32),
    },
  };

  const fullMsg = generateWAMessageFromContent(jid, payload, {
    userJid,
    quoted,
  });

  const msgId = fullMsg.key.id;
  trackSentId(msgId);

  await sock.relayMessage(jid, fullMsg.message!, {
    messageId: msgId ?? undefined,
  });

  return msgId ?? '';
}

export async function sendSilentSticker(
  sock: WASocket,
  jid: string,
  webpBuffer: Buffer,
  quoted: WAMessage | undefined,
  trackSentId: (id?: string | null) => void
): Promise<void> {
  const sent = await sock.sendMessage(jid, { sticker: webpBuffer }, { quoted });
  trackSentId(sent?.key?.id);
}

export async function sendTextReply(
  sock: WASocket,
  jid: string,
  text: string,
  quoted: WAMessage | undefined,
  trackSentId: (id?: string | null) => void
): Promise<void> {
  const sent = await sock.sendMessage(jid, { text }, { quoted });
  trackSentId(sent?.key?.id);
}
