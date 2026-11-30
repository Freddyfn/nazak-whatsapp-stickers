export type FitMode = 'crop' | 'contain' | 'blur';
export type CropAnchor = 'center' | 'top' | 'bottom' | 'left' | 'right';
export type AudioMode = 'keep' | 'mute' | 'wait_audio';

export interface StickerCustomizationOptions {
  fit: FitMode;
  anchor: CropAnchor;
  zoom: number;
  startSec?: number;
  durationSec?: number;
  audioMode: AudioMode;
  volume: number;
  speed: number;
  fps?: number;
  flip: boolean;
  topText?: string;
  bottomText?: string;
  emoji?: string;
  packName?: string;
  author?: string;
  maxLimit: boolean;
}

export const DEFAULT_STICKER_OPTIONS: StickerCustomizationOptions = {
  fit: 'crop',
  anchor: 'center',
  zoom: 1,
  audioMode: 'keep',
  volume: 1,
  speed: 1,
  flip: false,
  maxLimit: false,
};

function parseTimeToken(token: string): number | undefined {
  const clean = token.trim().replace(/s$/i, '');
  if (/^\d+(?:\.\d+)?$/.test(clean)) {
    return Number.parseFloat(clean);
  }
  const parts = clean.split(':');
  if (parts.length === 2 && /^\d{1,2}$/.test(parts[0]) && /^\d{2}(?:\.\d+)?$/.test(parts[1])) {
    return Number.parseInt(parts[0], 10) * 60 + Number.parseFloat(parts[1]);
  }
  if (
    parts.length === 3 &&
    /^\d{1,2}$/.test(parts[0]) &&
    /^\d{2}$/.test(parts[1]) &&
    /^\d{2}(?:\.\d+)?$/.test(parts[2])
  ) {
    return (
      Number.parseInt(parts[0], 10) * 3600 +
      Number.parseInt(parts[1], 10) * 60 +
      Number.parseFloat(parts[2])
    );
  }
  return undefined;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function extractTagValue(
  text: string,
  pattern: RegExp
): { value?: string; remaining: string } {
  const match = text.match(pattern);
  if (!match) return { remaining: text };
  const value = (match[1] ?? match[2] ?? '').trim();
  const remaining = `${text.slice(0, match.index ?? 0)} ${text.slice((match.index ?? 0) + match[0].length)}`.trim();
  return { value: value || undefined, remaining };
}

/**
 * Parses natural Spanish/English sticker editing flags from a WhatsApp caption or command.
 * Examples:
 * - "blur 0:02 5s"
 * - "1:1 arriba zoom 1.5 3-8"
 * - "sin audio rapido espejo"
 * - '!audio arriba: "cuando pasa" abajo: "yo"'
 */
export function parseStickerOptions(rawText?: string | null): StickerCustomizationOptions {
  const opts: StickerCustomizationOptions = { ...DEFAULT_STICKER_OPTIONS };
  if (!rawText || !rawText.trim()) return opts;

  let working = rawText.trim();

  // Extract quoted / tagged metadata before keyword matching so text content doesn't trigger flags.
  const topRes = extractTagValue(
    working,
    /(?:^|\s)(?:arriba|top)\s*:\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i
  );
  if (topRes.value) {
    opts.topText = topRes.value;
    working = topRes.remaining;
  }

  const bottomRes = extractTagValue(
    working,
    /(?:^|\s)(?:abajo|bottom)\s*:\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i
  );
  if (bottomRes.value) {
    opts.bottomText = bottomRes.value;
    working = bottomRes.remaining;
  }

  const genericTextRes = extractTagValue(
    working,
    /(?:^|\s)(?:texto|text)\s*:\s*(?:"([^"]+)"|'([^']+)'|([^\n]+))/i
  );
  if (genericTextRes.value && !opts.bottomText) {
    opts.bottomText = genericTextRes.value;
    working = genericTextRes.remaining;
  }

  const packRes = extractTagValue(
    working,
    /(?:^|\s)pack\s*:\s*(?:"([^"]+)"|'([^']+)'|([^\n]+))/i
  );
  if (packRes.value) {
    const [packName, author] = packRes.value.split('|').map((s) => s.trim());
    if (packName) opts.packName = packName;
    if (author) opts.author = author;
    working = packRes.remaining;
  }

  const emojiRes = extractTagValue(working, /(?:^|\s)emoji\s*:\s*(\S+)/i);
  if (emojiRes.value) {
    opts.emoji = emojiRes.value;
    working = emojiRes.remaining;
  }

  // Normalize 1:1 ratio mention before parsing timestamps.
  working = working.replace(/(?:^|\s)1\s*:\s*1(?=\s|$)/g, ' crop ');

  const lower = working.toLowerCase();

  // Audio mode flags
  if (/\b(sin\s+audio|sin\s+sonido|mudo|mute)\b/i.test(lower)) {
    opts.audioMode = 'mute';
  } else if (/(?:^|\s)(!audio|esperar\s+audio|nuevo\s+audio|cambiar\s+audio|pegar\s+audio|con\s+audio)\b/i.test(lower)) {
    opts.audioMode = 'wait_audio';
  }

  // Max WhatsApp limit mode (10s duration + ~995 KB ceiling)
  if (/(?:^|\s)(!max|max|maximo|máximo)(?=\s|$)/i.test(lower)) {
    opts.maxLimit = true;
  }

  // Fit mode flags
  if (/\b(blur|difuminado|borroso|fondo)\b/i.test(lower)) {
    opts.fit = 'blur';
  } else if (/\b(fit|contain|completo|entero|borde|pad)\b/i.test(lower)) {
    opts.fit = 'contain';
  } else if (/\b(crop|recortar|recorte|llenar|fill|cuadrado)\b/i.test(lower)) {
    opts.fit = 'crop';
  }

  // Crop anchor
  if (/\b(arriba|top)\b/i.test(lower)) opts.anchor = 'top';
  else if (/\b(abajo|bottom)\b/i.test(lower)) opts.anchor = 'bottom';
  else if (/\b(izq|izquierda|left)\b/i.test(lower)) opts.anchor = 'left';
  else if (/\b(der|derecha|right)\b/i.test(lower)) opts.anchor = 'right';

  // Mirror
  if (/\b(espejo|mirror|voltear|flip)\b/i.test(lower)) {
    opts.flip = true;
  }

  // Zoom: "zoom 1.5" or "x1.5"
  const zoomMatch = lower.match(/\bzoom\s*[:=]?\s*(\d+(?:\.\d+)?)\b|\bx(\d+(?:\.\d+)?)\b/);
  if (zoomMatch) {
    const z = Number.parseFloat(zoomMatch[1] ?? zoomMatch[2]);
    if (Number.isFinite(z)) opts.zoom = clamp(z, 1, 4);
  }

  // Volume: "vol 1.8", "volumen 2", "boost"
  const volMatch = lower.match(/\b(?:vol|volumen)\s*[:=]?\s*(\d+(?:\.\d+)?)\b/);
  if (volMatch) {
    const v = Number.parseFloat(volMatch[1]);
    if (Number.isFinite(v)) opts.volume = clamp(v, 0.1, 4);
  } else if (/\bboost\b/.test(lower)) {
    opts.volume = 2.0;
  }

  // Speed: "vel 1.5", "velocidad 0.8", "rapido", "lento"
  const speedMatch = lower.match(/\b(?:vel|velocidad|speed)\s*[:=]?\s*(\d+(?:\.\d+)?)\b/);
  if (speedMatch) {
    const s = Number.parseFloat(speedMatch[1]);
    if (Number.isFinite(s)) opts.speed = clamp(s, 0.5, 2.0);
  } else if (/\b(rapido|rápido|fast)\b/.test(lower)) {
    opts.speed = 1.4;
  } else if (/\b(lento|slow)\b/.test(lower)) {
    opts.speed = 0.75;
  }

  // FPS: "fps 12"
  const fpsMatch = lower.match(/\bfps\s*[:=]?\s*(\d+)\b/);
  if (fpsMatch) {
    const f = Number.parseInt(fpsMatch[1], 10);
    if (Number.isFinite(f)) opts.fps = clamp(f, 4, 24);
  }

  // Range: "0:03-0:08" or "3-8" or "3s-8s"
  const rangeMatch = working.match(
    /(?:^|\s)(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?s?)\s*[-–a]\s*(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?s?)(?=\s|$)/i
  );
  if (rangeMatch) {
    const start = parseTimeToken(rangeMatch[1]);
    const end = parseTimeToken(rangeMatch[2]);
    if (start !== undefined && end !== undefined && end > start) {
      opts.startSec = Math.max(0, start);
      opts.durationSec = clamp(end - start, 0.5, 10);
      return opts;
    }
  }

  // Explicit start & duration keywords
  const startKwMatch = lower.match(
    /\b(?:desde|inicio|start|ss)\s*[:=]?\s*(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?s?)\b/
  );
  if (startKwMatch) {
    const parsed = parseTimeToken(startKwMatch[1]);
    if (parsed !== undefined) opts.startSec = Math.max(0, parsed);
  }

  const durKwMatch = lower.match(
    /\b(?:dur|duracion|duración|t)\s*[:=]?\s*(\d+(?:\.\d+)?s?)\b/
  );
  if (durKwMatch) {
    const parsed = parseTimeToken(durKwMatch[1]);
    if (parsed !== undefined) opts.durationSec = clamp(parsed, 0.5, 10);
  }

  // Positional fallback: "0:03 5" or "0:03" or "6s" (avoid colliding with zoom/vol/vel/fps values)
  if (opts.startSec === undefined) {
    const cleaned = working
      .replace(/\b(?:zoom|vol|volumen|vel|velocidad|speed|fps)\s*[:=]?\s*\d+(?:\.\d+)?\b/gi, ' ')
      .replace(/\bx\d+(?:\.\d+)?\b/gi, ' ');

    const tsAndDur = cleaned.match(/(?:^|\s)(\d{1,2}:\d{2}(?:\.\d+)?)(?:\s+(\d+(?:\.\d+)?s?))?(?=\s|$)/i);
    if (tsAndDur) {
      const start = parseTimeToken(tsAndDur[1]);
      if (start !== undefined) opts.startSec = Math.max(0, start);
      if (tsAndDur[2] && opts.durationSec === undefined) {
        const dur = parseTimeToken(tsAndDur[2]);
        if (dur !== undefined) opts.durationSec = clamp(dur, 0.5, 10);
      }
    } else if (opts.durationSec === undefined) {
      const bareSec = cleaned.match(/(?:^|\s)(\d+(?:\.\d+)?)s(?=\s|$)/i);
      if (bareSec) {
        const dur = Number.parseFloat(bareSec[1]);
        if (Number.isFinite(dur)) opts.durationSec = clamp(dur, 0.5, 10);
      }
    }
  }

  return opts;
}
