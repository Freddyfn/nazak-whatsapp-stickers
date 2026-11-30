import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';
import WebP from 'node-webpmux';
import {
  buildStickerOpusAudio,
  buildStickerWebp,
  buildVideoStickerBundle,
  getAnimatedWebpDurationMs,
  probeMediaBuffer,
} from '../src/media/ffmpegPipeline.js';
import { parseStickerOptions } from '../src/media/optionsParser.js';

const execFileAsync = promisify(execFile);

function getFfmpeg(): string {
  const bin =
    typeof ffmpegPath === 'string'
      ? ffmpegPath
      : (ffmpegPath as unknown as { default?: string | null })?.default;
  assert.ok(bin, 'ffmpeg-static path must exist');
  return bin;
}

async function generateSyntheticVideoBuffer(width: number, height: number, durationSec: number): Promise<Buffer> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazak-synth-'));
  const outPath = path.join(tmpDir, 'sample.mp4');
  try {
    await execFileAsync(
      getFfmpeg(),
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `testsrc=size=${width}x${height}:rate=24:duration=${durationSec}`,
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=520:duration=${durationSec}`,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-shortest',
        outPath,
      ],
      { timeout: 30_000 }
    );
    return await fs.readFile(outPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

test('FFmpeg pipeline converts 16:9 video into 512x512 WebP <= 850KB + EXIF + preserved VP8X flags + Opus OGG audio', async () => {
  const videoBuffer = await generateSyntheticVideoBuffer(640, 360, 4);
  const probe = await probeMediaBuffer(videoBuffer, '.mp4');
  assert.equal(probe.hasVideo, true);
  assert.equal(probe.hasAudio, true);

  for (const caption of ['1:1 0:01 3s', 'blur 3s']) {
    const opts = parseStickerOptions(caption);
    const webpRes = await buildStickerWebp(
      videoBuffer,
      '.mp4',
      opts,
      { packName: 'Nazak Test', author: 'Nazak', emojis: ['🔥'] },
      850 * 1024,
      false,
      5,
      10
    );

    assert.equal(webpRes.isAnimated, true);
    assert.ok((webpRes.usedFps ?? 0) >= 15, `Expected smooth FPS >= 15, got ${webpRes.usedFps}`);
    assert.ok(webpRes.webpBuffer.length <= 850 * 1024, `WebP size ${webpRes.webpBuffer.length} exceeded 850KB`);
    assert.equal(webpRes.webpBuffer.subarray(12, 16).toString('ascii'), 'VP8X');
    // Preserve EXIF (0x08), hasAnim (0x02), and hasAlpha (0x10) flags from FFmpeg
    assert.equal((webpRes.webpBuffer[20] & 0x1a), 0x1a);

    const img = new WebP.Image();
    await img.load(webpRes.webpBuffer);
    assert.equal(img.width, 512);
    assert.equal(img.height, 512);
    assert.ok(img.exif && img.exif.length > 0, 'Expected EXIF metadata chunk in sticker');
  }

  const opus = await buildStickerOpusAudio(videoBuffer, '.mp4', parseStickerOptions('3s'), 10, 950 * 1024, 3);
  assert.ok(opus.oggBuffer.length > 0);
  assert.equal(opus.oggBuffer.subarray(0, 4).toString('ascii'), 'OggS');
  assert.ok(opus.seconds >= 1 && opus.seconds <= 10);

  const syncedBundle = await buildVideoStickerBundle(
    videoBuffer,
    '.mp4',
    parseStickerOptions('blur 0:01 3s'),
    { packName: 'Nazak Sync', author: 'Nazak', emojis: ['🔊'] },
    850 * 1024,
    950 * 1024,
    5,
    10,
    true
  );
  assert.ok(syncedBundle.audio, 'Expected unified bundle to extract Opus audio');
  const webpMs = getAnimatedWebpDurationMs(syncedBundle.webp.webpBuffer);
  assert.ok(webpMs >= 2900 && webpMs <= 3100, `Expected ~3000ms WebP duration, got ${webpMs}ms`);
});
