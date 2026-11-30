import type { StickerCustomizationOptions } from '../media/optionsParser.js';

export interface PendingVisualDraft {
  webpBuffer: Buffer;
  isAnimated: boolean;
  durationSec: number;
  options: StickerCustomizationOptions;
  createdAt: number;
}

const DEFAULT_TTL_MS = 60 * 1000;

export class PendingMediaStore {
  private readonly drafts = new Map<string, PendingVisualDraft>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly ttlMs: number;

  constructor(ttlMs = DEFAULT_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  set(
    userKey: string,
    draft: Omit<PendingVisualDraft, 'createdAt'>,
    onExpire?: (expired: PendingVisualDraft) => void
  ): void {
    this.clearTimer(userKey);
    const entry: PendingVisualDraft = { ...draft, createdAt: Date.now() };
    this.drafts.set(userKey, entry);

    const timer = setTimeout(() => {
      this.timers.delete(userKey);
      const current = this.drafts.get(userKey);
      if (current === entry) {
        this.drafts.delete(userKey);
        onExpire?.(current);
      }
    }, this.ttlMs);
    timer.unref?.();
    this.timers.set(userKey, timer);
  }

  get(userKey: string): PendingVisualDraft | undefined {
    this.prune();
    return this.drafts.get(userKey);
  }

  consume(userKey: string): PendingVisualDraft | undefined {
    const draft = this.get(userKey);
    if (draft) {
      this.clearTimer(userKey);
      this.drafts.delete(userKey);
    }
    return draft;
  }

  clear(userKey: string): boolean {
    this.clearTimer(userKey);
    return this.drafts.delete(userKey);
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.drafts.clear();
  }

  private clearTimer(userKey: string): void {
    const existing = this.timers.get(userKey);
    if (existing) {
      clearTimeout(existing);
      this.timers.delete(userKey);
    }
  }

  private prune(): void {
    const now = Date.now();
    for (const [key, value] of this.drafts.entries()) {
      if (now - value.createdAt > this.ttlMs) {
        this.clearTimer(key);
        this.drafts.delete(key);
      }
    }
  }
}
