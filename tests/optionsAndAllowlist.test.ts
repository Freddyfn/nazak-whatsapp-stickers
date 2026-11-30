import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AppConfig } from '../src/config.js';
import { parseStickerOptions } from '../src/media/optionsParser.js';
import { AllowlistStore } from '../src/storage/allowlist.js';
import { PendingMediaStore } from '../src/storage/pendingMedia.js';
import { extractPhonesFromVCard, normalizePhoneDigits, phonesMatch } from '../src/utils/phone.js';
import { handleTextCommand } from '../src/whatsapp/commands.js';

const DEMO_ADMIN_PHONE = '573000000001';
const DEMO_BOT_PHONE = '525500000002';
const DEMO_BOT_PHONE_ALT = '5215500000002';

const TEST_CONFIG: AppConfig = {
  botPhoneNumber: DEMO_BOT_PHONE,
  adminPhoneNumber: DEMO_ADMIN_PHONE,
  authMethod: 'pairing',
  stickerPackName: 'Nazak Stickers',
  stickerAuthor: 'Nazak',
  authDir: './auth_info',
  dataDir: './data',
  logLevel: 'silent',
  allowGroups: false,
  maxVideoBytes: 25 * 1024 * 1024,
  defaultVideoDurationSec: 5,
  maxVideoDurationSec: 10,
  maxImageAudioDurationSec: 10,
  maxWebpBytes: 495 * 1024,
  maxAudioBytes: 950 * 1024,
  panelPort: 3847,
};

test('parseStickerOptions parses 1:1 crop, blur, trim ranges, speed, volume, and meme text without collisions', () => {
  const opts1 = parseStickerOptions('1:1 arriba zoom 1.5 0:03-0:08 espejo vol 1.8 fps 12');
  assert.equal(opts1.fit, 'crop');
  assert.equal(opts1.anchor, 'top');
  assert.equal(opts1.zoom, 1.5);
  assert.equal(opts1.startSec, 3);
  assert.equal(opts1.durationSec, 5);
  assert.equal(opts1.flip, true);
  assert.equal(opts1.volume, 1.8);
  assert.equal(opts1.fps, 12);

  const opts2 = parseStickerOptions('blur 0:12 4s rapido arriba: "sin audio xd"');
  assert.equal(opts2.fit, 'blur');
  assert.equal(opts2.startSec, 12);
  assert.equal(opts2.durationSec, 4);
  assert.equal(opts2.speed, 1.4);
  assert.equal(opts2.topText, 'sin audio xd');
  assert.equal(opts2.audioMode, 'keep');

  const opts3 = parseStickerOptions('!audio fit emoji:😂 pack: "Mi Pack | Nazak"');
  assert.equal(opts3.audioMode, 'wait_audio');
  assert.equal(opts3.fit, 'contain');
  assert.equal(opts3.emoji, '😂');
  assert.equal(opts3.packName, 'Mi Pack');
  assert.equal(opts3.author, 'Nazak');
  assert.equal(opts3.maxLimit, false);

  const opts4 = parseStickerOptions('blur !max');
  assert.equal(opts4.fit, 'blur');
  assert.equal(opts4.maxLimit, true);

  const opts5 = parseStickerOptions('texto: "al maximo"');
  assert.equal(opts5.topText, undefined);
  assert.equal(opts5.bottomText, 'al maximo');
  assert.equal(opts5.maxLimit, false);
});

test('phone normalization and matching handles +52 vs 521 variants', () => {
  assert.equal(normalizePhoneDigits('+57 300-000-0001@s.whatsapp.net'), DEMO_ADMIN_PHONE);
  assert.equal(phonesMatch(DEMO_BOT_PHONE, DEMO_BOT_PHONE_ALT), true);
  assert.equal(phonesMatch(DEMO_ADMIN_PHONE, '573001112233'), false);

  const vcard = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Demo Friend', 'TEL;type=CELL;waid=573001112233:+57 300 111 2233', 'END:VCARD'].join('\n');
  assert.deepEqual(extractPhonesFromVCard(vcard), ['573001112233']);
});

test('AllowlistStore and admin commands enforce admin-only updates and persist across reloads', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazak-allow-'));
  try {
    const store = await AllowlistStore.load(tmpDir, DEMO_ADMIN_PHONE, DEMO_BOT_PHONE);
    const pending = new PendingMediaStore();

    assert.equal(store.isAdmin(DEMO_ADMIN_PHONE), true);
    assert.equal(store.isAllowed('573001112233'), false);

    // Non-admin cannot add users (neither !permitir nor !admin)
    const denied = await handleTextCommand({
      text: '!permitir +573009998877',
      senderPhone: DEMO_BOT_PHONE,
      isAdmin: false,
      config: TEST_CONFIG,
      allowlist: store,
      pendingMedia: pending,
    });
    assert.equal(denied.handled, true);
    assert.match(denied.replyText ?? '', /Solo el administrador/i);

    const deniedAdminCmd = await handleTextCommand({
      text: '!admin agregar +573009998877',
      senderPhone: DEMO_BOT_PHONE,
      isAdmin: false,
      config: TEST_CONFIG,
      allowlist: store,
      pendingMedia: pending,
    });
    assert.equal(deniedAdminCmd.handled, true);
    assert.match(deniedAdminCmd.replyText ?? '', /exclusivo del administrador/i);

    // Admin opens !admin menu
    const adminMenu = await handleTextCommand({
      text: '!admin',
      senderPhone: DEMO_ADMIN_PHONE,
      isAdmin: true,
      config: TEST_CONFIG,
      allowlist: store,
      pendingMedia: pending,
    });
    assert.equal(adminMenu.handled, true);
    assert.match(adminMenu.replyText ?? '', /!admin agregar/);

    // Admin adds user via !admin agregar
    const added = await handleTextCommand({
      text: '!admin agregar +57 300 111 2233 Amigo',
      senderPhone: DEMO_ADMIN_PHONE,
      isAdmin: true,
      config: TEST_CONFIG,
      allowlist: store,
      pendingMedia: pending,
    });
    assert.equal(added.handled, true);
    assert.match(added.replyText ?? '', /\+573001112233/);
    assert.equal(store.isAllowed('573001112233'), true);

    const listRes = await handleTextCommand({
      text: '!admin lista',
      senderPhone: DEMO_ADMIN_PHONE,
      isAdmin: true,
      config: TEST_CONFIG,
      allowlist: store,
      pendingMedia: pending,
    });
    assert.equal(listRes.handled, true);
    assert.match(listRes.replyText ?? '', /\+573001112233/);

    // Reload from disk verifies persistence
    const reloaded = await AllowlistStore.load(tmpDir, DEMO_ADMIN_PHONE, DEMO_BOT_PHONE);
    assert.equal(reloaded.isAllowed('573001112233'), true);

    // Cannot remove main admin
    const cantRemoveAdmin = await reloaded.removeUser(DEMO_ADMIN_PHONE);
    assert.equal(cantRemoveAdmin.removed, false);

    const removedViaCmd = await handleTextCommand({
      text: '!admin quitar +573001112233',
      senderPhone: DEMO_ADMIN_PHONE,
      isAdmin: true,
      config: TEST_CONFIG,
      allowlist: store,
      pendingMedia: pending,
    });
    assert.equal(removedViaCmd.handled, true);
    assert.match(removedViaCmd.replyText ?? '', /Eliminado/);
    assert.equal(store.isAllowed('573001112233'), false);

    // Concurrent LID mappings must serialize cleanly without ENOENT temp-file races
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        reloaded.rememberLidMapping(`${100000 + i}@lid`, `573000000${String(i).padStart(2, '0')}@s.whatsapp.net`)
      )
    );
    const reloadedAfterConcurrent = await AllowlistStore.load(tmpDir, DEMO_ADMIN_PHONE, DEMO_BOT_PHONE);
    assert.equal(reloadedAfterConcurrent.getPhoneForLid('100019@lid'), '57300000019');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('PendingMediaStore auto-cancels drafts after TTL and cancels old timer on replacement', async () => {
  const pending = new PendingMediaStore(80);
  let expiredCount = 0;

  pending.set(
    DEMO_ADMIN_PHONE,
    {
      webpBuffer: Buffer.from('first'),
      isAnimated: false,
      durationSec: 0,
      options: parseStickerOptions(''),
    },
    () => {
      expiredCount += 1;
    }
  );

  // Replacing the draft must cancel the old timer
  pending.set(
    DEMO_ADMIN_PHONE,
    {
      webpBuffer: Buffer.from('second'),
      isAnimated: false,
      durationSec: 0,
      options: parseStickerOptions(''),
    },
    () => {
      expiredCount += 1;
    }
  );

  await new Promise((resolve) => setTimeout(resolve, 140));
  assert.equal(expiredCount, 1);
  assert.equal(pending.get(DEMO_ADMIN_PHONE), undefined);
});
