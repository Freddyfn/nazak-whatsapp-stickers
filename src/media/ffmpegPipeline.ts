import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import WebP from 'node-webpmux';
import type { CropAnchor, StickerCustomizationOptions } from './optionsParser.js';

const execFileAsync = promisify(execFile);

function resolveFfmpegBin(): string {
  const envPath = process.env.FFMPEG_PATH?.trim();
  if (envPath) return envPath;
  const candidate =
    typeof ffmpegPath === 'string'
      ? ffmpegPath
      : (ffmpegPath as unknown as { default?: string | null })?.default;
  if (!candidate || typeof candidate !== 'string') {
    throw new Error('ffmpeg-static binary path was not resolved.');
  }
  return candidate;
}

function resolveFfprobeBin(): string {
  const envPath = process.env.FFPROBE_PATH?.trim();
  if (envPath) return envPath;
  if (!ffprobeStatic?.path) {
    throw new Error('ffprobe-static binary path was not resolved.');
  }
  return ffprobeStatic.path;
}

export interface MediaProbeInfo {
  width: number;
  height: number;
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
}

export async function probeMediaBuffer(buffer: Buffer, ext = '.bin'): Promise<MediaProbeInfo> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazak-probe-'));
  const filePath = path.join(tmpDir, `input${ext}`);
  try {
    await fs.writeFile(filePath, buffer);
    return await probeMediaFile(filePath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

export async function probeMediaFile(filePath: string): Promise<MediaProbeInfo> {
  const { stdout } = await execFileAsync(
    resolveFfprobeBin(),
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 20_000, maxBuffer: 4 * 1024 * 1024 }
  );

  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      duration?: string;
    }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  const rawDuration =
    Number.parseFloat(videoStream?.duration ?? '') ||
    Number.parseFloat(audioStream?.duration ?? '') ||
    Number.parseFloat(parsed.format?.duration ?? '') ||
    0;

  return {
    width: videoStream?.width ?? 0,
    height: videoStream?.height ?? 0,
    durationSec: Number.isFinite(rawDuration) ? rawDuration : 0,
    hasVideo: Boolean(videoStream),
    hasAudio: Boolean(audioStream),
  };
}

function getCropOffsets(anchor: CropAnchor): { x: string; y: string } {
  switch (anchor) {
    case 'top':
      return { x: '(iw-512)/2', y: '0' };
    case 'bottom':
      return { x: '(iw-512)/2', y: '(ih-512)' };
    case 'left':
      return { x: '0', y: '(ih-512)/2' };
    case 'right':
      return { x: '(iw-512)', y: '(ih-512)/2' };
    case 'center':
    default:
      return { x: '(iw-512)/2', y: '(ih-512)/2' };
  }
}

async function findSystemFontPath(): Promise<string | undefined> {
  const candidates =
    process.platform === 'win32'
      ? [
          'C:/Windows/Fonts/impact.ttf',
          'C:/Windows/Fonts/arialbd.ttf',
          'C:/Windows/Fonts/arial.ttf',
        ]
      : [
          '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
          '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
          '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
        ];

  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Try next font candidate.
    }
  }
  return undefined;
}

function escapeDrawtextValue(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%');
}

async function buildDrawtextFilters(options: StickerCustomizationOptions): Promise<string[]> {
  if (!options.topText && !options.bottomText) return [];
  const fontPath = await findSystemFontPath();
  const fontOpt = fontPath ? `:fontfile='${escapeDrawtextValue(fontPath)}'` : '';
  const filters: string[] = [];

  if (options.topText) {
    filters.push(
      `drawtext=text='${escapeDrawtextValue(options.topText)}'${fontOpt}:fontcolor=white:bordercolor=black:borderw=4:fontsize=42:x=(w-text_w)/2:y=22`
    );
  }
  if (options.bottomText) {
    filters.push(
      `drawtext=text='${escapeDrawtextValue(options.bottomText)}'${fontOpt}:fontcolor=white:bordercolor=black:borderw=4:fontsize=42:x=(w-text_w)/2:y=h-text_h-22`
    );
  }
  return filters;
}

function buildVisualFilterArgs(
  options: StickerCustomizationOptions,
  targetFps: number | undefined,
  drawtextFilters: string[],
  outputPad?: string
): { flag: '-vf' | '-filter_complex'; value: string } {
  const preSteps: string[] = [];
  if (options.speed !== 1 && targetFps !== undefined) {
    preSteps.push(`setpts=PTS/${options.speed}`);
  }
  if (targetFps !== undefined) {
    preSteps.push(`fps=${targetFps}`);
  }
  if (options.flip) {
    preSteps.push('hflip');
  }

  const postText = drawtextFilters.length > 0 ? `,${drawtextFilters.join(',')}` : '';
  const denoiseStep = targetFps !== undefined ? ',hqdn3d=1.0:1.0:3.0:3.0' : '';
  const outSuffix = outputPad ? `${outputPad}` : '';

  if (options.fit === 'blur') {
    const prefix = preSteps.length > 0 ? `${preSteps.join(',')},` : '';
    const filterComplex =
      `[0:v]${prefix}split=2[bg][fg];` +
      `[bg]scale=512:512:force_original_aspect_ratio=increase:flags=lanczos,crop=512:512,boxblur=18:5[bgblur];` +
      `[fg]scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos[fgscaled];` +
      `[bgblur][fgscaled]overlay=(W-w)/2:(H-h)/2,setsar=1${denoiseStep}${postText},format=yuv420p${outSuffix}`;
    return { flag: '-filter_complex', value: filterComplex };
  }

  const steps = [...preSteps];
  if (options.fit === 'contain') {
    steps.push('scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos');
    steps.push('setsar=1');
    steps.push('format=yuva420p');
    steps.push('pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0.0');
    if (drawtextFilters.length > 0) {
      steps.push(...drawtextFilters);
    }
    if (outputPad) {
      return { flag: '-filter_complex', value: `[0:v]${steps.join(',')}${outSuffix}` };
    }
    return { flag: '-vf', value: steps.join(',') };
  }

  const zoomedSize = Math.round(512 * options.zoom);
  const { x, y } = getCropOffsets(options.anchor);
  steps.push(`scale=${zoomedSize}:${zoomedSize}:force_original_aspect_ratio=increase:flags=lanczos`);
  steps.push(`crop=512:512:${x}:${y}`);
  steps.push('setsar=1');
  if (targetFps !== undefined) {
    steps.push('hqdn3d=1.0:1.0:3.0:3.0');
  }
  if (drawtextFilters.length > 0) {
    steps.push(...drawtextFilters);
  }
  steps.push('format=yuv420p');

  if (outputPad) {
    return { flag: '-filter_complex', value: `[0:v]${steps.join(',')}${outSuffix}` };
  }
  return { flag: '-vf', value: steps.join(',') };
}

export interface StickerExifMetadata {
  packName: string;
  author: string;
  emojis?: string[];
}

function buildWhatsAppExifBuffer(meta: StickerExifMetadata): Buffer {
  const jsonPayload = JSON.stringify({
    'sticker-pack-id': `nazak.${crypto.createHash('md5').update(`${meta.packName}:${meta.author}`).digest('hex')}`,
    'sticker-pack-name': meta.packName,
    'sticker-pack-publisher': meta.author,
    emojis: meta.emojis && meta.emojis.length > 0 ? meta.emojis : ['🎵'],
  });

  const tiffHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const jsonBuffer = Buffer.from(jsonPayload, 'utf8');
  tiffHeader.writeUInt32LE(jsonBuffer.length, 14);
  return Buffer.concat([tiffHeader, jsonBuffer]);
}

/**
 * Injects an EXIF RIFF chunk into a WebP container without re-muxing animated ANMF frames,
 * preserving FFmpeg's original VP8X flags (e.g. hasAlpha / hasAnim) and frame blending intact.
 */
function injectExifRiffChunk(webpBuffer: Buffer, exifData: Buffer): Buffer | undefined {
  if (
    webpBuffer.length < 22 ||
    webpBuffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    webpBuffer.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return undefined;
  }

  const firstFourCC = webpBuffer.subarray(12, 16).toString('ascii');
  if (firstFourCC !== 'VP8X') {
    return undefined;
  }

  const chunks: Buffer[] = [];
  let offset = 12;
  while (offset + 8 <= webpBuffer.length) {
    const fourCC = webpBuffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = webpBuffer.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize & 1);
    const totalChunkLen = 8 + paddedSize;
    if (offset + totalChunkLen > webpBuffer.length) {
      return undefined;
    }

    if (fourCC === 'EXIF') {
      offset += totalChunkLen;
      continue;
    }

    const chunkSlice = Buffer.from(webpBuffer.subarray(offset, offset + totalChunkLen));
    if (fourCC === 'VP8X' && chunkSlice.length >= 12) {
      // Set EXIF bit (0x08) while preserving hasAlpha (0x10) and hasAnim (0x02).
      chunkSlice[8] = chunkSlice[8] | 0x08;
    }
    chunks.push(chunkSlice);
    offset += totalChunkLen;
  }

  const exifPad = exifData.length & 1;
  const exifChunk = Buffer.alloc(8 + exifData.length + exifPad);
  exifChunk.write('EXIF', 0, 'ascii');
  exifChunk.writeUInt32LE(exifData.length, 4);
  exifData.copy(exifChunk, 8);
  chunks.push(exifChunk);

  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}

export async function attachStickerExif(webpBuffer: Buffer, meta: StickerExifMetadata): Promise<Buffer> {
  const exifPayload = buildWhatsAppExifBuffer(meta);
  const direct = injectExifRiffChunk(webpBuffer, exifPayload);
  if (direct) {
    return direct;
  }

  // Fallback for single-frame VP8/VP8L images without a VP8X header.
  const img = new WebP.Image();
  await img.load(webpBuffer);
  img.exif = exifPayload;
  return await img.save(null);
}

/**
 * Sums all ANMF frame delays from an animated WebP buffer to obtain its exact duration in milliseconds.
 */
export function getAnimatedWebpDurationMs(webpBuffer: Buffer): number {
  if (
    webpBuffer.length < 22 ||
    webpBuffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    webpBuffer.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return 0;
  }

  let totalMs = 0;
  let offset = 12;
  while (offset + 8 <= webpBuffer.length) {
    const fourCC = webpBuffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = webpBuffer.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize & 1);
    const totalChunkLen = 8 + paddedSize;
    if (offset + totalChunkLen > webpBuffer.length) {
      break;
    }
    if (fourCC === 'ANMF' && chunkSize >= 16) {
      totalMs += webpBuffer.readUIntLE(offset + 8 + 12, 3);
    }
    offset += totalChunkLen;
  }
  return totalMs;
}

function buildInputSeekArgs(inputPath: string, startSec: number): string[] {
  if (startSec <= 0) {
    return ['-i', inputPath];
  }
  if (startSec <= 2) {
    return ['-i', inputPath, '-ss', String(startSec)];
  }
  const fastSeek = startSec - 2;
  return ['-ss', String(fastSeek), '-i', inputPath, '-ss', '2'];
}

function buildAudioFilterSteps(options: StickerCustomizationOptions, syncAlign = true): string[] {
  const filters: string[] = [];
  if (syncAlign) {
    filters.push('aresample=async=1:first_pts=0');
  }
  if (options.speed !== 1) {
    filters.push(`atempo=${options.speed}`);
  }
  if (options.volume !== 1) {
    filters.push(`volume=${options.volume}`);
  }
  return filters;
}

function buildAnimatedAttempts(requestedFps?: number): Array<{ fps: number; q: number }> {
  const initialFps = requestedFps ?? 20;
  return [
    { fps: initialFps, q: 78 },
    { fps: initialFps, q: 66 },
    { fps: Math.min(initialFps, 16), q: 60 },
    { fps: Math.min(initialFps, 15), q: 52 },
    { fps: Math.min(initialFps, 12), q: 46 },
    { fps: Math.min(initialFps, 10), q: 38 },
    { fps: Math.min(initialFps, 8), q: 34 },
  ];
}

export interface WebpBuildResult {
  webpBuffer: Buffer;
  isAnimated: boolean;
  durationSec: number;
  usedFps?: number;
  usedQuality: number;
}

export interface VideoBundleResult {
  webp: WebpBuildResult;
  audio?: OpusAudioResult;
}

async function encodeOpusFromInput(
  inputArgs: string[],
  outDurationSec: number,
  options: StickerCustomizationOptions,
  maxDurationSec: number,
  maxBytes: number,
  outputPath: string
): Promise<OpusAudioResult> {
  const audioFilters = buildAudioFilterSteps(options, true);
  for (const bitrate of ['32k', '24k', '16k']) {
    await execFileAsync(
      resolveFfmpegBin(),
      [
        '-y',
        ...inputArgs,
        '-t',
        String(outDurationSec),
        '-vn',
        ...(audioFilters.length > 0 ? ['-af', audioFilters.join(',')] : []),
        '-c:a',
        'libopus',
        '-b:a',
        bitrate,
        '-ac',
        '1',
        '-ar',
        '48000',
        '-application',
        'voip',
        outputPath,
      ],
      { timeout: 30_000 }
    );
    const oggBuffer = await fs.readFile(outputPath);
    if (oggBuffer.length <= maxBytes || bitrate === '16k') {
      const outProbe = await probeMediaFile(outputPath);
      const seconds = Math.max(1, Math.min(maxDurationSec, Math.round(outProbe.durationSec || outDurationSec)));
      return { oggBuffer, seconds };
    }
  }
  throw new Error('No se pudo comprimir el audio en formato Opus.');
}

/**
 * Converts a video into an animated WebP + tightly synchronized OGG/Opus audio in a unified FFmpeg pass,
 * matching the audio length to the WebP's exact millisecond ANMF frame duration so loops stay in sync.
 */
export async function buildVideoStickerBundle(
  inputBuffer: Buffer,
  inputExt: string,
  options: StickerCustomizationOptions,
  exifMeta: StickerExifMetadata,
  maxWebpBytes: number,
  maxAudioBytes: number,
  defaultVideoDurationSec: number,
  maxVideoDurationSec: number,
  extractAudio: boolean
): Promise<VideoBundleResult> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazak-bundle-'));
  const inputPath = path.join(tmpDir, `input${inputExt}`);
  const webpPath = path.join(tmpDir, 'sticker.webp');
  const audioPath = path.join(tmpDir, 'audio.ogg');

  try {
    await fs.writeFile(inputPath, inputBuffer);
    const probe = await probeMediaFile(inputPath);
    const drawtextFilters = await buildDrawtextFilters(options);

    const startSec = options.startSec ?? 0;
    const availableSrc = probe.durationSec > 0 ? Math.max(0.5, probe.durationSec - startSec) : defaultVideoDurationSec;
    const targetSrc = options.durationSec
      ? Math.min(options.durationSec * options.speed, availableSrc)
      : Math.min(defaultVideoDurationSec * options.speed, availableSrc);
    const outDurationSec = Math.min(maxVideoDurationSec, Math.max(0.5, targetSrc / options.speed));

    const inputArgs = buildInputSeekArgs(inputPath, startSec);
    const shouldExtractAudio = extractAudio && probe.hasAudio;
    const attempts = buildAnimatedAttempts(options.fps);

    let audioResult: OpusAudioResult | undefined;
    let smallestBuffer: Buffer | undefined;
    let smallestAttempt = attempts[attempts.length - 1];

    for (let i = 0; i < attempts.length; i += 1) {
      const attempt = attempts[i];

      if (i === 0 && shouldExtractAudio) {
        // Unified first pass: decode [0:v] and [0:a] together from the exact same demuxer timeline.
        const vFilter = buildVisualFilterArgs(options, attempt.fps, drawtextFilters, '[vout]');
        const aSteps = buildAudioFilterSteps(options, true);
        const aGraph = `[0:a]${aSteps.join(',')}[aout]`;
        const complexGraph = `${vFilter.value};${aGraph}`;

        await execFileAsync(
          resolveFfmpegBin(),
          [
            '-y',
            ...inputArgs,
            '-filter_complex',
            complexGraph,
            '-map',
            '[vout]',
            '-t',
            String(outDurationSec),
            '-vcodec',
            'libwebp_anim',
            '-lossless',
            '0',
            '-preset',
            'picture',
            '-loop',
            '0',
            '-compression_level',
            '4',
            '-q:v',
            String(attempt.q),
            '-an',
            webpPath,
            '-map',
            '[aout]',
            '-t',
            String(outDurationSec),
            '-vn',
            '-c:a',
            'libopus',
            '-b:a',
            '32k',
            '-ac',
            '1',
            '-ar',
            '48000',
            '-application',
            'voip',
            audioPath,
          ],
          { timeout: 60_000 }
        );

        let oggBuffer = await fs.readFile(audioPath);
        if (oggBuffer.length > maxAudioBytes) {
          audioResult = await encodeOpusFromInput(
            inputArgs,
            outDurationSec,
            options,
            maxVideoDurationSec,
            maxAudioBytes,
            audioPath
          );
        } else {
          const outAudioProbe = await probeMediaFile(audioPath);
          const seconds = Math.max(
            1,
            Math.min(maxVideoDurationSec, Math.round(outAudioProbe.durationSec || outDurationSec))
          );
          audioResult = { oggBuffer, seconds };
        }
      } else {
        const filter = buildVisualFilterArgs(options, attempt.fps, drawtextFilters);
        await execFileAsync(
          resolveFfmpegBin(),
          [
            '-y',
            ...inputArgs,
            '-t',
            String(outDurationSec),
            filter.flag,
            filter.value,
            '-vcodec',
            'libwebp_anim',
            '-lossless',
            '0',
            '-preset',
            'picture',
            '-loop',
            '0',
            '-compression_level',
            '4',
            '-q:v',
            String(attempt.q),
            '-an',
            webpPath,
          ],
          { timeout: 60_000 }
        );
      }

      const rawWebp = await fs.readFile(webpPath);
      const withExif = await attachStickerExif(rawWebp, exifMeta);

      if (!smallestBuffer || withExif.length < smallestBuffer.length) {
        smallestBuffer = withExif;
        smallestAttempt = attempt;
      }

      if (withExif.length <= maxWebpBytes) {
        const exactWebpMs = getAnimatedWebpDurationMs(withExif);
        const exactWebpSec = exactWebpMs > 0 ? exactWebpMs / 1000 : outDurationSec;

        // If the WebP frame duration differs slightly from audio (e.g. truncated final frame), clamp audio to exact WebP ms.
        if (audioResult && exactWebpMs > 0) {
          const audioProbe = await probeMediaFile(audioPath);
          const diffMs = Math.abs(audioProbe.durationSec * 1000 - exactWebpMs);
          if (diffMs > 30) {
            const trimmedPath = path.join(tmpDir, 'audio-synced.ogg');
            await execFileAsync(
              resolveFfmpegBin(),
              [
                '-y',
                '-i',
                audioPath,
                '-af',
                'apad',
                '-t',
                String(exactWebpSec),
                '-c:a',
                'libopus',
                '-b:a',
                '32k',
                '-ac',
                '1',
                '-ar',
                '48000',
                '-application',
                'voip',
                trimmedPath,
              ],
              { timeout: 20_000 }
            );
            const trimmedBuf = await fs.readFile(trimmedPath);
            if (trimmedBuf.length <= maxAudioBytes) {
              audioResult = {
                oggBuffer: trimmedBuf,
                seconds: Math.max(1, Math.min(maxVideoDurationSec, Math.round(exactWebpSec))),
              };
            }
          }
        }

        return {
          webp: {
            webpBuffer: withExif,
            isAnimated: true,
            durationSec: exactWebpSec,
            usedFps: attempt.fps,
            usedQuality: attempt.q,
          },
          audio: audioResult,
        };
      }
    }

    if (!smallestBuffer) {
      throw new Error('No se pudo generar el sticker WebP animado.');
    }

    throw new Error(
      `El sticker animado pesa ${(smallestBuffer.length / 1024).toFixed(0)} KB y supera el límite de ${(maxWebpBytes / 1024).toFixed(0)} KB (último intento ${smallestAttempt.fps}fps). Prueba un clip más corto (ej. 3s) o usa "fps 10".`
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

export async function buildStickerWebp(
  inputBuffer: Buffer,
  inputExt: string,
  options: StickerCustomizationOptions,
  exifMeta: StickerExifMetadata,
  maxBytes: number,
  isStaticInput: boolean,
  defaultVideoDurationSec: number,
  maxVideoDurationSec: number
): Promise<WebpBuildResult> {
  if (!isStaticInput) {
    const bundle = await buildVideoStickerBundle(
      inputBuffer,
      inputExt,
      options,
      exifMeta,
      maxBytes,
      maxBytes,
      defaultVideoDurationSec,
      maxVideoDurationSec,
      false
    );
    return bundle.webp;
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazak-webp-'));
  const inputPath = path.join(tmpDir, `input${inputExt}`);
  const outputPath = path.join(tmpDir, 'sticker.webp');

  try {
    await fs.writeFile(inputPath, inputBuffer);
    const drawtextFilters = await buildDrawtextFilters(options);

    const filter = buildVisualFilterArgs(options, undefined, drawtextFilters);
    let bestBuffer: Buffer | undefined;
    let bestQ = 75;

    for (const q of [82, 68, 52, 36]) {
      await execFileAsync(
        resolveFfmpegBin(),
        [
          '-y',
          '-i',
          inputPath,
          filter.flag,
          filter.value,
          '-vcodec',
          'libwebp',
          '-lossless',
          '0',
          '-compression_level',
          '6',
          '-q:v',
          String(q),
          '-preset',
          'picture',
          '-frames:v',
          '1',
          outputPath,
        ],
        { timeout: 30_000 }
      );
      const rawWebp = await fs.readFile(outputPath);
      const withExif = await attachStickerExif(rawWebp, exifMeta);
      bestBuffer = withExif;
      bestQ = q;
      if (withExif.length <= maxBytes) {
        return {
          webpBuffer: withExif,
          isAnimated: false,
          durationSec: 0,
          usedQuality: q,
        };
      }
    }

    if (!bestBuffer) {
      throw new Error('No se pudo generar el sticker WebP estático.');
    }
    return {
      webpBuffer: bestBuffer,
      isAnimated: false,
      durationSec: 0,
      usedQuality: bestQ,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

export interface OpusAudioResult {
  oggBuffer: Buffer;
  seconds: number;
}

export async function buildStickerOpusAudio(
  inputBuffer: Buffer,
  inputExt: string,
  options: StickerCustomizationOptions,
  maxDurationSec: number,
  maxBytes: number,
  overrideDurationSec?: number
): Promise<OpusAudioResult> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazak-audio-'));
  const inputPath = path.join(tmpDir, `input${inputExt}`);
  const outputPath = path.join(tmpDir, 'audio.ogg');

  try {
    await fs.writeFile(inputPath, inputBuffer);
    const probe = await probeMediaFile(inputPath);
    if (!probe.hasAudio) {
      throw new Error('El archivo no contiene pista de audio.');
    }

    const startSec = options.startSec ?? 0;
    const available = probe.durationSec > 0 ? Math.max(0.5, probe.durationSec - startSec) : maxDurationSec;
    const desired = overrideDurationSec ?? options.durationSec ?? maxDurationSec;
    const duration = Math.min(maxDurationSec, Math.max(0.5, Math.min(desired, available)));
    const inputArgs = buildInputSeekArgs(inputPath, startSec);

    return await encodeOpusFromInput(inputArgs, duration, options, maxDurationSec, maxBytes, outputPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}
