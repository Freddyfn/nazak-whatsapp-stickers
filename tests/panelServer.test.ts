import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AppConfig } from '../src/config.js';
import { startControlPanelServer } from '../src/panel/server.js';
import { AllowlistStore } from '../src/storage/allowlist.js';
import type { BotController, BotStatusSnapshot } from '../src/whatsapp/bot.js';

const DEMO_BOT_PHONE = '525500000002';
const DEMO_ADMIN_PHONE = '573000000001';

function createMockBotController(): BotController {
  let state: BotStatusSnapshot = {
    status: 'stopped',
    botPhoneNumber: DEMO_BOT_PHONE,
    adminPhoneNumber: DEMO_ADMIN_PHONE,
    authMethod: 'pairing',
    stickersSent: 0,
    soundStickersSent: 0,
    blockedCount: 0,
    logs: [],
  };
  const listeners = new Set<(snap: BotStatusSnapshot) => void>();
  const notify = () => {
    for (const fn of listeners) fn({ ...state, logs: [...state.logs] });
  };

  return {
    async start() {
      state = { ...state, status: 'connected', connectedSince: new Date().toISOString() };
      notify();
    },
    async stop() {
      state = { ...state, status: 'stopped', connectedSince: undefined };
      notify();
    },
    async restart() {
      state = { ...state, status: 'connected', connectedSince: new Date().toISOString() };
      notify();
    },
    async resetSession() {
      state = { ...state, status: 'stopped', pairingCode: undefined, qrDataUrl: undefined };
      notify();
    },
    getStatus: () => ({ ...state, logs: [...state.logs] }),
    subscribe(listener) {
      listeners.add(listener);
      listener(this.getStatus());
      return () => listeners.delete(listener);
    },
  };
}

test('Control panel server serves UI, controls bot lifecycle, and updates allowlist', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazak-panel-'));
  const allowlist = await AllowlistStore.load(tmpDir, DEMO_ADMIN_PHONE, DEMO_BOT_PHONE);
  const config: AppConfig = {
    botPhoneNumber: DEMO_BOT_PHONE,
    adminPhoneNumber: DEMO_ADMIN_PHONE,
    authMethod: 'pairing',
    stickerPackName: 'Nazak Stickers',
    stickerAuthor: 'Nazak',
    authDir: tmpDir,
    dataDir: tmpDir,
    logLevel: 'silent',
    allowGroups: false,
    maxVideoBytes: 25 * 1024 * 1024,
    defaultVideoDurationSec: 5,
    maxVideoDurationSec: 10,
    maxImageAudioDurationSec: 10,
    maxWebpBytes: 495 * 1024,
    maxAudioBytes: 950 * 1024,
    panelPort: 0,
  };

  const bot = createMockBotController();
  const panel = await startControlPanelServer({ config, allowlist, bot });

  try {
    const htmlRes = await fetch(panel.url);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Nazak/);

    const startRes = await fetch(`${panel.url}/api/bot/start`, { method: 'POST' });
    assert.equal(startRes.status, 200);
    const startJson = (await startRes.json()) as { status: string };
    assert.equal(startJson.status, 'connected');

    const addRes = await fetch(`${panel.url}/api/allowlist/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+573001112233', label: 'Demo User' }),
    });
    assert.equal(addRes.status, 200);
    assert.equal(allowlist.isAllowed('573001112233'), true);

    const stopRes = await fetch(`${panel.url}/api/bot/stop`, { method: 'POST' });
    assert.equal(stopRes.status, 200);
    const stopJson = (await stopRes.json()) as { status: string };
    assert.equal(stopJson.status, 'stopped');

    const removeRes = await fetch(`${panel.url}/api/allowlist/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '573001112233' }),
    });
    assert.equal(removeRes.status, 200);
    assert.equal(allowlist.isAllowed('573001112233'), false);

    // Cross-origin requests from external websites must be rejected
    const csrfRes = await fetch(`${panel.url}/api/allowlist/add`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example.com',
      },
      body: JSON.stringify({ phone: '+573009998877' }),
    });
    assert.equal(csrfRes.status, 403);
    assert.equal(allowlist.isAllowed('573009998877'), false);
  } finally {
    await panel.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
