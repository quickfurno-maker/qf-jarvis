import { readFileSync } from 'node:fs';
import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createCoreKnowledgeSyncComposition } from '../knowledge-freshness/core-knowledge-sync-composition.js';
import {
  coreKnowledgeExportCheckpointDigest,
  coreKnowledgeExportSigningInput,
  type CoreKnowledgeExportWire,
} from '../knowledge-freshness/core-knowledge-export.js';

type Input = Parameters<typeof createCoreKnowledgeSyncComposition>[0];
const now = Date.parse('2026-12-15T00:00:00.000Z');
const agents = ['RIYA', 'ANISHA', 'AAROHI'] as const;
const load = (file: string): unknown =>
  JSON.parse(readFileSync('docs/operations/agent-knowledge/' + file, 'utf8'));

function fixture() {
  const request = generateKeyPairSync('ed25519');
  const response = generateKeyPairSync('ed25519');
  let wire: CoreKnowledgeExportWire | null = null;
  const raw = JSON.stringify({
    protocol: 'qfj.core-knowledge-export.v1',
    version: 1,
    tenantId: 'quickfurno',
    caller: 'quickfurno-core',
    audience: 'qf-jarvis',
    revision: 1,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 86400000).toISOString(),
    content: {
      sectionRevisions: {
        categories: 1,
        areas: 1,
        packs: 1,
        prices: 1,
        leadRules: 1,
        refundClaims: 1,
        signupSteps: 1,
        otherPolicies: 1,
      },
      packs: [
        {
          packId: 'fixture-pack',
          name: 'Fixture pack',
          leads: 5,
          pricePaise: 174500,
          oncePerVendor: true,
          deliveryDays: null,
        },
      ],
      categories: [{ name: 'Fixture category', subcategories: ['Fixture'] }],
      cities: ['Fixture city'],
      areas: [{ name: 'Fixture area', city: 'Fixture city', zone: null }],
      policies: [],
    },
  });
  const signature = sign(
    null,
    Buffer.from(coreKnowledgeExportSigningInput(raw, 'fixture-response')),
    response.privateKey,
  ).toString('base64url');
  const read = vi.fn(() => Promise.resolve(wire));
  return {
    source: {
      environment: 'production',
      baseUrl: 'https://quickfurno.in/',
      requestKey: { keyId: 'fixture-request', key: request.privateKey },
      responseKeys: [{ keyId: 'fixture-response', key: response.publicKey }],
      otherRoleKeys: [],
      clock: () => now,
      post: vi.fn(() =>
        Promise.resolve({
          status: 200,
          raw: JSON.stringify({ raw, keyId: 'fixture-response', signature }),
          headers: {},
        }),
      ),
    },
    store: {
      read,
      withCheckpoint: (work) =>
        work({
          read,
          compareAndSet(expected, next) {
            if (expected !== (wire === null ? null : coreKnowledgeExportCheckpointDigest(wire)))
              return Promise.resolve(false);
            wire = next;
            return Promise.resolve(true);
          },
        }),
    },
    builder: { build: vi.fn(() => Promise.reject(new Error('fixture-builder-must-not-run'))) },
    job: {
      sourceHeadSha: 'a'.repeat(40),
      ownerCandidates: {
        RIYA: load('riya.v2.REVIEW_REQUIRED.json'),
        ANISHA: load('anisha.v2.REVIEW_REQUIRED.json'),
        AAROHI: load('aarohi.v3.REVIEW_REQUIRED.json'),
      },
      goldenCases: {
        RIYA: load('golden/riya.v1.json') as Input['job']['goldenCases']['RIYA'],
        ANISHA: load('golden/anisha.v1.json') as Input['job']['goldenCases']['ANISHA'],
        AAROHI: load('golden/aarohi.v1.json') as Input['job']['goldenCases']['AAROHI'],
      },
      lease: { runExclusive: (work) => work() },
      sealed: { hasExactInactiveSeal: vi.fn(() => Promise.resolve(false)) },
      approvals: { readVerified: vi.fn(() => Promise.resolve(null)) },
      golden: {
        runIsolated: vi.fn(() => Promise.reject(new Error('fixture-golden-must-not-run'))),
      },
    },
  } satisfies Input;
}
describe('three-agent signed export composition, synthetic signed fixture only', () => {
  it('does no IO by default', async () => {
    const f = fixture();
    const composed = createCoreKnowledgeSyncComposition(f);
    expect(await composed.syncPolicies()).toEqual({ outcome: 'OFF' });
    expect(await composed.catalogue.refresh()).toBe('OFF');
    expect(f.source.post).not.toHaveBeenCalled();
    expect(f.store.read).not.toHaveBeenCalled();
  });
  it('requires the separately enabled catalogue', () => {
    expect(() =>
      createCoreKnowledgeSyncComposition({ ...fixture(), policySyncEnabled: true }),
    ).toThrow();
  });
  it('allows catalogue-only refresh with no policy approval or build access', async () => {
    const f = fixture();
    const composed = createCoreKnowledgeSyncComposition({ ...f, catalogueEnabled: true });
    expect(await composed.catalogue.refresh()).toBe('ACCEPTED');
    expect(await composed.syncPolicies()).toEqual({ outcome: 'OFF' });
    expect(f.job.approvals.readVerified).not.toHaveBeenCalled();
    expect(f.builder.build).not.toHaveBeenCalled();
  });
  it('uses the same signed checkpoint and refuses to stage all three real candidate sets without approval', async () => {
    const f = fixture();
    const composed = createCoreKnowledgeSyncComposition({
      ...f,
      catalogueEnabled: true,
      policySyncEnabled: true,
    });
    expect(await composed.syncPolicies()).toEqual({
      outcome: 'CHECKED',
      agents: agents.map((agent) => ({ agent, outcome: 'REVIEW_REQUIRED' })),
    });
    expect(f.source.post).toHaveBeenCalledOnce();
    expect(f.job.approvals.readVerified).toHaveBeenCalledTimes(3);
    expect(f.job.golden.runIsolated).not.toHaveBeenCalled();
    expect(f.builder.build).not.toHaveBeenCalled();
  });
});
