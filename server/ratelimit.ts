/** Token bucket: `capacity` burst, refills `perSecond` tokens per second. */
export class Bucket {
  private tokens: number;
  private last: number;
  constructor(private capacity: number, private perSecond: number, private now: () => number = Date.now) {
    this.tokens = capacity;
    this.last = now();
  }
  take(n = 1): boolean {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) / 1000) * this.perSecond);
    this.last = t;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}

/** Keyed buckets (e.g. per IP or per player) with simple cleanup. */
export class KeyedLimiter {
  private m = new Map<string, Bucket>();
  constructor(private capacity: number, private perSecond: number, private now: () => number = Date.now) {}
  take(key: string): boolean {
    let b = this.m.get(key);
    if (!b) {
      if (this.m.size > 10000) this.m.clear();
      b = new Bucket(this.capacity, this.perSecond, this.now);
      this.m.set(key, b);
    }
    return b.take();
  }
}
