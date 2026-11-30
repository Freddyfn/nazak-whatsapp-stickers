import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config.js';
import { buildEnvFileContent, sanitizePhoneInput } from '../src/setup.js';

test('loadConfig requires ADMIN_PHONE_NUMBER and allows optional BOT_PHONE_NUMBER in QR mode', () => {
  assert.throws(() => loadConfig({}), /ADMIN_PHONE_NUMBER is required/);

  const qrCfg = loadConfig({ ADMIN_PHONE_NUMBER: '+57 300 000 0001' });
  assert.equal(qrCfg.authMethod, 'qr');
  assert.equal(qrCfg.adminPhoneNumber, '573000000001');
  assert.equal(qrCfg.botPhoneNumber, '');
  assert.equal(qrCfg.stickerPackName, 'Nazak Stickers');
  assert.equal(qrCfg.stickerAuthor, 'Nazak');

  assert.throws(
    () => loadConfig({ AUTH_METHOD: 'pairing', ADMIN_PHONE_NUMBER: '573000000001' }),
    /BOT_PHONE_NUMBER is required when AUTH_METHOD=pairing/
  );

  const pairingCfg = loadConfig({
    AUTH_METHOD: 'pairing',
    ADMIN_PHONE_NUMBER: '573000000001',
    BOT_PHONE_NUMBER: '5215500000002',
    MAX_WEBP_KB: '950',
  });
  assert.equal(pairingCfg.authMethod, 'pairing');
  assert.equal(pairingCfg.botPhoneNumber, '5215500000002');
  assert.equal(pairingCfg.maxWebpBytes, 950 * 1024);
});

test('setup helpers sanitize phones and produce valid .env files', () => {
  assert.equal(sanitizePhoneInput('+57 300-123-4567'), '573001234567');
  assert.equal(sanitizePhoneInput('12345'), undefined);

  const envContent = buildEnvFileContent({
    authMethod: 'qr',
    adminPhoneNumber: '573001234567',
    botPhoneNumber: '',
    stickerPackName: 'My Pack',
    stickerAuthor: 'Nazak',
    maxWebpKb: 850,
    allowGroups: true,
    alertWebhookUrl: 'https://example.invalid/webhook',
  });

  assert.match(envContent, /^AUTH_METHOD=qr$/m);
  assert.match(envContent, /^ADMIN_PHONE_NUMBER=573001234567$/m);
  assert.match(envContent, /^ALLOW_GROUPS=true$/m);
  assert.match(envContent, /^ALERT_WEBHOOK_URL=https:\/\/example\.invalid\/webhook$/m);
});
