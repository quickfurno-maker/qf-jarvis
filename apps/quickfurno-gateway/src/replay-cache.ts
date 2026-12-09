export interface ReplayGuard {
  claim(requestId: string, nowMs: number): boolean;
}

export class BoundedReplayCache implements ReplayGuard {
  readonly #entries = new Map<string, number>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
  ) {}

  claim(requestId: string, nowMs: number): boolean {
    for (const [id, expiresAt] of this.#entries) {
      if (expiresAt <= nowMs) this.#entries.delete(id);
    }
    const existing = this.#entries.get(requestId);
    if (existing !== undefined && existing > nowMs) return false;
    // A bounded cache must not evict a still-valid signed request. At capacity,
    // refuse new admissions until an existing entry expires.
    if (this.#entries.size >= this.maxEntries) return false;
    this.#entries.set(requestId, nowMs + this.ttlMs);
    return true;
  }
}
