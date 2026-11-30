/**
 * Utilities for normalizing international phone numbers and WhatsApp JIDs (PN & LID).
 */

export function normalizePhoneDigits(input: string): string {
  const withoutJid = input.split('@')[0]?.split(':')[0] ?? '';
  return withoutJid.replace(/\D/g, '');
}

/**
 * Generates equivalent digit forms for matching WhatsApp JIDs.
 * Handles Mexico mobile JIDs where WhatsApp may emit 521XXXXXXXXXX for +52XXXXXXXXXX.
 */
export function getPhoneMatchVariants(rawDigits: string): string[] {
  const digits = normalizePhoneDigits(rawDigits);
  if (!digits) return [];

  const variants = new Set<string>([digits]);
  if (digits.startsWith('521') && digits.length === 13) {
    variants.add(`52${digits.slice(3)}`);
  } else if (digits.startsWith('52') && !digits.startsWith('521') && digits.length === 12) {
    variants.add(`521${digits.slice(2)}`);
  }

  return [...variants];
}

export function phonesMatch(a: string, b: string): boolean {
  const variantsA = getPhoneMatchVariants(a);
  if (variantsA.length === 0) return false;
  const variantsB = new Set(getPhoneMatchVariants(b));
  return variantsA.some((v) => variantsB.has(v));
}

export function formatPhoneDisplay(digits: string): string {
  const clean = normalizePhoneDigits(digits);
  return clean ? `+${clean}` : digits;
}

export function toPnJid(digits: string): string {
  return `${normalizePhoneDigits(digits)}@s.whatsapp.net`;
}

export function isLidJid(jid?: string | null): boolean {
  return Boolean(jid && jid.endsWith('@lid'));
}

export function isPnJid(jid?: string | null): boolean {
  return Boolean(jid && jid.endsWith('@s.whatsapp.net'));
}

export function isGroupJid(jid?: string | null): boolean {
  return Boolean(jid && jid.endsWith('@g.us'));
}

export function extractPhonesFromVCard(vcard: string): string[] {
  const results: string[] = [];
  const lines = vcard.split(/\r?\n/);
  for (const line of lines) {
    if (!/^TEL/i.test(line)) continue;
    const valuePart = line.split(':').slice(1).join(':');
    const waidMatch = line.match(/waid=(\d+)/i);
    if (waidMatch?.[1]) {
      results.push(waidMatch[1]);
    }
    const digits = normalizePhoneDigits(valuePart);
    if (digits.length >= 8) {
      results.push(digits);
    }
  }
  return [...new Set(results)];
}
