import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizePhoneDigits, phonesMatch } from '../utils/phone.js';

export interface AllowedUser {
  phone: string;
  label?: string;
  addedBy: string;
  addedAt: string;
}

export interface UserPackPreference {
  packName?: string;
  author?: string;
}

interface AllowlistStoreData {
  adminPhone: string;
  allowed: AllowedUser[];
  lidToPhone: Record<string, string>;
  packPrefs: Record<string, UserPackPreference>;
}

export class AllowlistStore {
  private readonly filePath: string;
  private data: AllowlistStoreData;
  private writeQueue: Promise<void> = Promise.resolve();

  private constructor(filePath: string, data: AllowlistStoreData) {
    this.filePath = filePath;
    this.data = data;
  }

  static async load(dataDir: string, adminPhone: string, botPhone: string): Promise<AllowlistStore> {
    await fs.mkdir(dataDir, { recursive: true });
    const filePath = path.join(dataDir, 'allowlist.json');
    const normalizedAdmin = normalizePhoneDigits(adminPhone);
    const normalizedBot = normalizePhoneDigits(botPhone);

    let parsed: Partial<AllowlistStoreData> = {};
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      parsed = JSON.parse(raw) as Partial<AllowlistStoreData>;
    } catch {
      // File does not exist yet or cannot be read; initialize clean store.
    }

    const data: AllowlistStoreData = {
      adminPhone: normalizedAdmin,
      allowed: Array.isArray(parsed.allowed) ? parsed.allowed : [],
      lidToPhone: parsed.lidToPhone && typeof parsed.lidToPhone === 'object' ? parsed.lidToPhone : {},
      packPrefs: parsed.packPrefs && typeof parsed.packPrefs === 'object' ? parsed.packPrefs : {},
    };

    const store = new AllowlistStore(filePath, data);
    let dirty = !parsed.allowed || parsed.adminPhone !== normalizedAdmin;

    if (parsed.adminPhone && parsed.adminPhone !== normalizedAdmin) {
      data.allowed = data.allowed.filter(
        (entry) => !(entry.addedBy === 'system' && entry.label === 'Admin Principal' && phonesMatch(entry.phone, parsed.adminPhone!))
      );
      dirty = true;
    }

    if (!store.findEntry(normalizedAdmin)) {
      data.allowed.unshift({
        phone: normalizedAdmin,
        label: 'Admin Principal',
        addedBy: 'system',
        addedAt: new Date().toISOString(),
      });
      dirty = true;
    }

    if (normalizedBot && !store.findEntry(normalizedBot)) {
      data.allowed.push({
        phone: normalizedBot,
        label: 'Bot (Auto-chat)',
        addedBy: 'system',
        addedAt: new Date().toISOString(),
      });
      dirty = true;
    }

    if (dirty) {
      await store.save();
    }
    return store;
  }

  private findEntry(phone: string): AllowedUser | undefined {
    return this.data.allowed.find((entry) => phonesMatch(entry.phone, phone));
  }

  isAdmin(phone: string | null | undefined): boolean {
    if (!phone) return false;
    return phonesMatch(phone, this.data.adminPhone);
  }

  isAllowed(phone: string | null | undefined): boolean {
    if (!phone) return false;
    return this.isAdmin(phone) || Boolean(this.findEntry(phone));
  }

  listUsers(): AllowedUser[] {
    return [...this.data.allowed];
  }

  getAdminPhone(): string {
    return this.data.adminPhone;
  }

  async addUser(rawPhone: string, addedBy: string, label?: string): Promise<{ added: boolean; entry: AllowedUser }> {
    const phone = normalizePhoneDigits(rawPhone);
    if (phone.length < 8) {
      throw new Error('Número inválido. Incluye el código de país, por ejemplo: +573001234567');
    }

    const existing = this.findEntry(phone);
    if (existing) {
      if (label && !existing.label) {
        existing.label = label.trim();
        await this.save();
      }
      return { added: false, entry: existing };
    }

    const entry: AllowedUser = {
      phone,
      label: label?.trim() || undefined,
      addedBy: normalizePhoneDigits(addedBy) || addedBy,
      addedAt: new Date().toISOString(),
    };
    this.data.allowed.push(entry);
    await this.save();
    return { added: true, entry };
  }

  async removeUser(rawPhone: string): Promise<{ removed: boolean; reason?: string; phone: string }> {
    const phone = normalizePhoneDigits(rawPhone);
    if (this.isAdmin(phone)) {
      return { removed: false, reason: 'No puedes quitar al número administrador principal.', phone };
    }

    const index = this.data.allowed.findIndex((entry) => phonesMatch(entry.phone, phone));
    if (index === -1) {
      return { removed: false, reason: 'Ese número no estaba en la lista permitida.', phone };
    }

    const [removed] = this.data.allowed.splice(index, 1);
    await this.save();
    return { removed: true, phone: removed.phone };
  }

  getPhoneForLid(lidJid: string): string | undefined {
    const key = lidJid.split('@')[0]?.split(':')[0] ?? lidJid;
    return this.data.lidToPhone[key];
  }

  async rememberLidMapping(lidJid: string, phone: string): Promise<void> {
    const lidKey = lidJid.split('@')[0]?.split(':')[0] ?? '';
    const cleanPhone = normalizePhoneDigits(phone);
    if (!lidKey || !cleanPhone) return;
    if (this.data.lidToPhone[lidKey] === cleanPhone) return;
    this.data.lidToPhone[lidKey] = cleanPhone;
    await this.save();
  }

  getPackPreference(phone: string): UserPackPreference | undefined {
    const clean = normalizePhoneDigits(phone);
    for (const [key, pref] of Object.entries(this.data.packPrefs)) {
      if (phonesMatch(key, clean)) {
        return pref;
      }
    }
    return undefined;
  }

  async setPackPreference(phone: string, pref: UserPackPreference): Promise<void> {
    const clean = normalizePhoneDigits(phone);
    if (!clean) return;
    this.data.packPrefs[clean] = pref;
    await this.save();
  }

  private save(): Promise<void> {
    const run = this.writeQueue.then(async () => {
      const payload = JSON.stringify(this.data, null, 2);
      const tempPath = `${this.filePath}.${crypto.randomUUID()}.tmp`;
      try {
        await fs.writeFile(tempPath, payload, 'utf8');
        await fs.rename(tempPath, this.filePath);
      } catch (err) {
        await fs.rm(tempPath, { force: true }).catch(() => undefined);
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code === 'EPERM' || code === 'EBUSY') {
          await fs.writeFile(this.filePath, payload, 'utf8');
          return;
        }
        throw err;
      }
    });

    // Keep future writes working even if one write fails.
    this.writeQueue = run.catch(() => undefined);
    return run;
  }
}
