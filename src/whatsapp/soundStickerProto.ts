import { proto } from '@whiskeysockets/baileys';
import protobuf from 'protobufjs/minimal.js';

export interface SoundStickerExtensions {
  soundFlag?: number;
  stickerEmoji?: string;
  audioMessage?: proto.Message.IAudioMessage | null;
}

export type SoundStickerMessage = proto.Message.IStickerMessage & SoundStickerExtensions;

const AUDIO_STICKER_FIELD_TAG = 134;
const WIRE_LEN_DELIMITED = 2;
const WIRE_VARINT = 0;

let isPatched = false;

function makeTag(fieldNumber: number, wireType: number): number {
  return ((fieldNumber << 3) | wireType) >>> 0;
}

/**
 * Extends Baileys WAProto Message & StickerMessage encoders/decoders at runtime so:
 * - Outgoing stickers with `audioMessage` serialize as top-level field 134 (FutureProofMessage -> Message -> StickerMessage with fields 24/25/26).
 * - Incoming field 134 sound stickers decode cleanly into `message.audioStickerMessage` instead of being dropped.
 */
export function installSoundStickerProtoPatch(): void {
  if (isPatched) return;
  isPatched = true;

  const StickerMessage = proto.Message.StickerMessage as unknown as {
    encode: (m: SoundStickerMessage, w?: protobuf.Writer) => protobuf.Writer;
    decode: (r: protobuf.Reader | Uint8Array, l?: number, e?: number) => SoundStickerMessage;
    fromObject: (d: Record<string, unknown>) => SoundStickerMessage;
  };

  const Message = proto.Message as unknown as {
    encode: (m: proto.IMessage & { audioStickerMessage?: proto.Message.IFutureProofMessage | null }, w?: protobuf.Writer) => protobuf.Writer;
    decode: (r: protobuf.Reader | Uint8Array, l?: number, e?: number) => proto.Message & { audioStickerMessage?: proto.Message.IFutureProofMessage | null };
  };

  const origStickerEncode = StickerMessage.encode;
  const origStickerDecode = StickerMessage.decode;
  const origStickerFromObject = StickerMessage.fromObject;
  const origMessageEncode = Message.encode;
  const origMessageDecode = Message.decode;

  StickerMessage.encode = function patchedStickerEncode(m, w) {
    const writer = origStickerEncode(m, w);
    if (m.soundFlag != null && Object.prototype.hasOwnProperty.call(m, 'soundFlag')) {
      writer.uint32(makeTag(24, WIRE_VARINT)).uint32(m.soundFlag);
    }
    if (m.stickerEmoji != null && Object.prototype.hasOwnProperty.call(m, 'stickerEmoji')) {
      writer.uint32(makeTag(25, WIRE_LEN_DELIMITED)).string(m.stickerEmoji);
    }
    if (m.audioMessage != null && Object.prototype.hasOwnProperty.call(m, 'audioMessage')) {
      proto.Message.AudioMessage.encode(
        m.audioMessage,
        writer.uint32(makeTag(26, WIRE_LEN_DELIMITED)).fork()
      ).ldelim();
    }
    return writer;
  };

  StickerMessage.decode = function patchedStickerDecode(r, l, e) {
    const reader = r instanceof protobuf.Reader ? r : protobuf.Reader.create(r);
    const endPos = l === undefined ? reader.len : reader.pos + l;
    const startPos = reader.pos;
    const msg = origStickerDecode(reader, l, e);

    // Re-scan only if unknown fields 24/25/26 might be present.
    const scanReader = protobuf.Reader.create(reader.buf);
    scanReader.pos = startPos;
    while (scanReader.pos < endPos) {
      const tag = scanReader.uint32();
      if (tag === e) break;
      const fieldNum = tag >>> 3;
      if (fieldNum === 24) {
        msg.soundFlag = scanReader.uint32();
      } else if (fieldNum === 25) {
        msg.stickerEmoji = scanReader.string();
      } else if (fieldNum === 26) {
        msg.audioMessage = proto.Message.AudioMessage.decode(scanReader, scanReader.uint32());
      } else {
        scanReader.skipType(tag & 7);
      }
    }
    return msg;
  };

  StickerMessage.fromObject = function patchedStickerFromObject(d) {
    const m = origStickerFromObject(d);
    if (d.soundFlag != null) {
      m.soundFlag = Number(d.soundFlag) >>> 0;
    }
    if (d.stickerEmoji != null) {
      m.stickerEmoji = String(d.stickerEmoji);
    }
    if (d.audioMessage != null && typeof d.audioMessage === 'object') {
      m.audioMessage = proto.Message.AudioMessage.fromObject(d.audioMessage as Record<string, unknown>);
    }
    return m;
  };

  Message.encode = function patchedMessageEncode(m, w) {
    const stickerWithAudio = m.stickerMessage as SoundStickerMessage | null | undefined;
    const hasEmbeddedAudioSticker = Boolean(stickerWithAudio && stickerWithAudio.audioMessage != null);

    if (hasEmbeddedAudioSticker && stickerWithAudio) {
      const writer = w ?? protobuf.Writer.create();

      if (m.senderKeyDistributionMessage != null && Object.prototype.hasOwnProperty.call(m, 'senderKeyDistributionMessage')) {
        proto.Message.SenderKeyDistributionMessage.encode(
          m.senderKeyDistributionMessage,
          writer.uint32(makeTag(2, WIRE_LEN_DELIMITED)).fork()
        ).ldelim();
      }

      // Field 134 (FutureProofMessage) -> Field 1 (Message) -> Field 26 (StickerMessage with embedded AudioMessage)
      writer.uint32(makeTag(AUDIO_STICKER_FIELD_TAG, WIRE_LEN_DELIMITED)).fork();
      writer.uint32(makeTag(1, WIRE_LEN_DELIMITED)).fork();
      StickerMessage.encode(stickerWithAudio, writer.uint32(makeTag(26, WIRE_LEN_DELIMITED)).fork()).ldelim();
      writer.ldelim();
      writer.ldelim();

      if (m.messageContextInfo != null && Object.prototype.hasOwnProperty.call(m, 'messageContextInfo')) {
        proto.MessageContextInfo.encode(
          m.messageContextInfo,
          writer.uint32(makeTag(35, WIRE_LEN_DELIMITED)).fork()
        ).ldelim();
      }
      return writer;
    }

    const writer = origMessageEncode(m, w);
    if (m.audioStickerMessage != null && Object.prototype.hasOwnProperty.call(m, 'audioStickerMessage')) {
      proto.Message.FutureProofMessage.encode(
        m.audioStickerMessage,
        writer.uint32(makeTag(AUDIO_STICKER_FIELD_TAG, WIRE_LEN_DELIMITED)).fork()
      ).ldelim();
    }
    return writer;
  };

  Message.decode = function patchedMessageDecode(r, l, e) {
    const reader = r instanceof protobuf.Reader ? r : protobuf.Reader.create(r);
    const endPos = l === undefined ? reader.len : reader.pos + l;
    const startPos = reader.pos;
    const msg = origMessageDecode(reader, l, e);

    const scanReader = protobuf.Reader.create(reader.buf);
    scanReader.pos = startPos;
    while (scanReader.pos < endPos) {
      const tag = scanReader.uint32();
      if (tag === e) break;
      const fieldNum = tag >>> 3;
      if (fieldNum === AUDIO_STICKER_FIELD_TAG) {
        msg.audioStickerMessage = proto.Message.FutureProofMessage.decode(scanReader, scanReader.uint32());
      } else {
        scanReader.skipType(tag & 7);
      }
    }
    return msg;
  };
}

export function extractStickerFromAnyMessage(
  content: proto.IMessage | null | undefined
): SoundStickerMessage | undefined {
  if (!content) return undefined;
  const extended = content as proto.IMessage & {
    audioStickerMessage?: proto.Message.IFutureProofMessage | null;
  };
  if (extended.audioStickerMessage?.message?.stickerMessage) {
    return extended.audioStickerMessage.message.stickerMessage as SoundStickerMessage;
  }
  if (content.stickerMessage) {
    return content.stickerMessage as SoundStickerMessage;
  }
  return undefined;
}
