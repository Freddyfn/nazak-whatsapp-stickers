import assert from 'node:assert/strict';
import test from 'node:test';
import { proto } from '@whiskeysockets/baileys';
import protobuf from 'protobufjs/minimal.js';
import {
  extractStickerFromAnyMessage,
  installSoundStickerProtoPatch,
  type SoundStickerMessage,
} from '../src/whatsapp/soundStickerProto.js';

test('Sound sticker protobuf patch round-trips field 134 -> 1 -> 26 -> (24, 25, 26)', () => {
  installSoundStickerProtoPatch();

  const stickerMsg = proto.Message.StickerMessage.fromObject({
    url: 'https://mmg.whatsapp.net/sticker.enc',
    directPath: '/v/t62.15575-24/sticker.enc',
    mimetype: 'image/webp',
    width: 512,
    height: 512,
    isAnimated: true,
    soundFlag: 0,
    stickerEmoji: '🔊',
    audioMessage: {
      url: 'https://mmg.whatsapp.net/audio.enc',
      directPath: '/v/t62.7114-24/audio.enc',
      mimetype: 'audio/ogg; codecs=opus',
      seconds: 4,
      ptt: false,
    },
  }) as SoundStickerMessage;

  const encoded = proto.Message.encode({
    stickerMessage: stickerMsg,
    messageContextInfo: {
      messageSecret: Buffer.alloc(32, 7),
    },
  }).finish();

  // Verify raw protobuf wire tag 134 is present at top level
  const rawReader = protobuf.Reader.create(encoded);
  const topTags: number[] = [];
  while (rawReader.pos < rawReader.len) {
    const tag = rawReader.uint32();
    topTags.push(tag >>> 3);
    rawReader.skipType(tag & 7);
  }
  assert.ok(topTags.includes(134), `Expected field 134 in top-level tags, got: ${topTags.join(', ')}`);
  assert.ok(topTags.includes(35), 'Expected messageContextInfo (field 35)');
  assert.equal(topTags.includes(26), false, 'Should wrap sticker inside field 134 instead of bare field 26');

  // Verify round-trip decode extracts sticker + embedded audioMessage
  const decoded = proto.Message.decode(encoded);
  const extracted = extractStickerFromAnyMessage(decoded);
  assert.ok(extracted, 'Expected decoded sound sticker');
  assert.equal(extracted.width, 512);
  assert.equal(extracted.height, 512);
  assert.equal(extracted.soundFlag, 0);
  assert.equal(extracted.stickerEmoji, '🔊');
  assert.equal(extracted.audioMessage?.mimetype, 'audio/ogg; codecs=opus');
  assert.equal(extracted.audioMessage?.seconds, 4);
});

test('Normal silent stickers still encode on standard field 26 without field 134', () => {
  installSoundStickerProtoPatch();

  const encoded = proto.Message.encode({
    stickerMessage: {
      url: 'https://mmg.whatsapp.net/silent.enc',
      mimetype: 'image/webp',
      width: 512,
      height: 512,
      isAnimated: false,
    },
  }).finish();

  const rawReader = protobuf.Reader.create(encoded);
  const topTags: number[] = [];
  while (rawReader.pos < rawReader.len) {
    const tag = rawReader.uint32();
    topTags.push(tag >>> 3);
    rawReader.skipType(tag & 7);
  }
  assert.ok(topTags.includes(26));
  assert.equal(topTags.includes(134), false);
});
