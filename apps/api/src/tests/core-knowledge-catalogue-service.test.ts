import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import type { CoreToolsPost } from '../core-tools-v1-client/caller.js';
import {
  coreKnowledgeExportCheckpointDigest,
  coreKnowledgeExportSigningInput,
  type CoreKnowledgeExportCheckpoint,
  type CoreKnowledgeExportWire,
} from '../knowledge-freshness/core-knowledge-export.js';
import {
  CORE_KNOWLEDGE_CATALOGUE_POLL_MS,
  createCoreKnowledgeCatalogueService,
  type CoreCatalogueStore,
} from '../knowledge-freshness/core-knowledge-catalogue-service.js';

function fixture() {
  const request = generateKeyPairSync('ed25519');
  const response = generateKeyPairSync('ed25519');
  let clock = Date.parse('2026-12-14T00:00:00.000Z');
  let revision = 1;
  let wire: CoreKnowledgeExportWire | null = null;
  const post = vi.fn<CoreToolsPost>(() => {
    const raw = JSON.stringify({
      protocol: 'qfj.core-knowledge-export.v1',
      version: 1,
      tenantId: 'quickfurno',
      caller: 'quickfurno-core',
      audience: 'qf-jarvis',
      revision,
      issuedAt: new Date(clock).toISOString(),
      expiresAt: new Date(clock + 86_400_000).toISOString(),
      content: {
        sectionRevisions: {
          categories: revision,
          areas: revision,
          packs: revision,
          prices: revision,
          leadRules: 1,
          refundClaims: 1,
          signupSteps: 1,
          otherPolicies: 1,
        },
        packs: [
          {
            packId: 'fixture-pack',
            name: 'Pack ' + String(revision),
            leads: revision,
            pricePaise: 123456 + revision,
            oncePerVendor: true,
            deliveryDays: null,
          },
        ],
        categories: [{ name: 'Category ' + String(revision), subcategories: ['Option'] }],
        cities: ['City ' + String(revision)],
        areas: [{ name: 'Area ' + String(revision), city: 'City ' + String(revision), zone: null }],
        policies: [],
      },
    });
    const signature = sign(
      null,
      Buffer.from(coreKnowledgeExportSigningInput(raw, 'fixture-response')),
      response.privateKey,
    ).toString('base64url');
    return Promise.resolve({
      status: 200,
      raw: JSON.stringify({ raw, keyId: 'fixture-response', signature }),
      headers: {},
    });
  });
  const read = vi.fn(() => Promise.resolve(wire));
  const store: CoreCatalogueStore = {
    read,
    withCheckpoint<T>(work: (checkpoint: CoreKnowledgeExportCheckpoint) => Promise<T>) {
      return work({
        read,
        compareAndSet(expected, next) {
          if (expected !== (wire === null ? null : coreKnowledgeExportCheckpointDigest(wire)))
            return Promise.resolve(false);
          wire = next;
          return Promise.resolve(true);
        },
      });
    },
  };
  return {
    source: {
      environment: 'production' as const,
      baseUrl: 'https://quickfurno.in/',
      requestKey: { keyId: 'fixture-request', key: request.privateKey },
      responseKeys: [{ keyId: 'fixture-response', key: response.publicKey }],
      otherRoleKeys: [],
      clock: () => clock,
      post,
    },
    store,
    post,
    read,
    change() {
      revision++;
      clock += CORE_KNOWLEDGE_CATALOGUE_POLL_MS;
    },
    expire() {
      clock += 60_000;
    },
  };
}

describe('disabled scheduled signed catalogue refresh', () => {
  it('does nothing by default, even when explicitly called', async () => {
    const f = fixture();
    const service = createCoreKnowledgeCatalogueService(f);
    expect(await service.run(new AbortController().signal)).toBe('OFF');
    expect(await service.refresh()).toBe('OFF');
    expect(await service.readLiveCatalogue('RIYA')).toBeNull();
    expect(f.post).not.toHaveBeenCalled();
    expect(f.read).not.toHaveBeenCalled();
  });

  it('polls sequentially, observes changed signed catalogue and stops on abort', async () => {
    const f = fixture();
    const stop = new AbortController();
    const pause = vi.fn((ms: number) => {
      expect(ms).toBe(CORE_KNOWLEDGE_CATALOGUE_POLL_MS);
      if (f.post.mock.calls.length === 1) f.change();
      else stop.abort();
      return Promise.resolve();
    });
    const service = createCoreKnowledgeCatalogueService({ ...f, enabled: true, pause });
    expect(await service.run(stop.signal)).toBe('STOPPED');
    expect(f.post).toHaveBeenCalledTimes(2);
    expect((await service.readLiveCatalogue('RIYA'))?.cities).toEqual(['City 2']);
    expect((await service.readLiveCatalogue('ANISHA'))?.packs[0]?.name).toBe('Pack 2');
    expect((await service.readLivePackPrices('AAROHI'))?.packs[0]?.pricePaise).toBe(123458);
    f.expire();
    expect(await service.readLiveCatalogue('RIYA')).toBeNull();
    expect(await service.readLivePackPrices('ANISHA')).toBeNull();
  });

  it('clears the real cadence timer on abort and refuses a second loop', async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    try {
      const f = fixture();
      const service = createCoreKnowledgeCatalogueService({ ...f, enabled: true });
      const run = service.run(stop.signal);
      await vi.advanceTimersByTimeAsync(0);
      expect(f.post).toHaveBeenCalledTimes(1);
      expect(await service.run(stop.signal)).toBe('LOCKED');
      expect(vi.getTimerCount()).toBe(1);
      stop.abort();
      expect(await run).toBe('STOPPED');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      stop.abort();
      vi.useRealTimers();
    }
  });

  it('does not call Core when the durable refresh lease is busy', async () => {
    const f = fixture();
    const service = createCoreKnowledgeCatalogueService({
      ...f,
      enabled: true,
      store: { read: f.read, withCheckpoint: () => Promise.resolve(null) },
    });
    expect(await service.refresh()).toBe('LOCKED');
    expect(f.post).not.toHaveBeenCalled();
  });
});
