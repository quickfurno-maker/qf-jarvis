import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS,
  CORE_KNOWLEDGE_EXPORT_PATH,
  CORE_KNOWLEDGE_EXPORT_PROTOCOL,
  coreKnowledgeExportCheckpointDigest,
  coreKnowledgeExportRequestSigningInput,
  coreKnowledgeExportSigningInput,
  createCoreKnowledgeExportConsumer,
  createCoreKnowledgeExportSource,
  verifyCoreKnowledgeExport,
  type CoreKnowledgeExportWire,
  type KnowledgeExportAgent,
} from '../knowledge-freshness/core-knowledge-export.js';
import { createCoreAgentKnowledgeReleasePipeline } from '../knowledge-freshness/core-agent-release-pipeline.js';
import { inspectAgentKnowledgeCandidate } from '../knowledge-freshness/agent-release-candidates.js';
import type { KnowledgeCandidateBuildPort } from '../knowledge-freshness/create-knowledge-freshness-coordinator.js';
import type { CoreToolsPost } from '../core-tools-v1-client/caller.js';

const now = Date.parse('2026-12-12T03:00:00.000Z');
const head = 'a'.repeat(40);
const instant = (ms: number) => new Date(ms).toISOString();
const core = generateKeyPairSync('ed25519');
const jarvis = generateKeyPairSync('ed25519');
const keys = [{ keyId: 'fixture-export', key: core.publicKey }];
function body(revision = 1, issued = now) {
  return {
    protocol: CORE_KNOWLEDGE_EXPORT_PROTOCOL,
    version: 1,
    tenantId: 'quickfurno',
    caller: 'quickfurno-core',
    audience: 'qf-jarvis',
    revision,
    issuedAt: instant(issued),
    expiresAt: instant(issued + CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS),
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
          packId: 'fixture-intro',
          name: 'Intro 5',
          leads: 5,
          pricePaise: 123456,
          oncePerVendor: true,
          deliveryDays: null,
        },
      ],
      categories: [{ name: 'Fixture category', subcategories: ['Fixture subcategory'] }],
      cities: ['Fixture city'],
      areas: [{ name: 'Fixture area', city: 'Fixture city', zone: null }],
      policies: [
        {
          policyId: 'client-policy',
          agent: 'RIYA',
          section: 'leadRules',
          text: 'Core fixture client policy.',
        },
        {
          policyId: 'vendor-policy',
          agent: 'ANISHA',
          section: 'refundClaims',
          text: 'Core fixture vendor policy.',
        },
      ],
    },
  };
}
function signed(value: unknown): CoreKnowledgeExportWire {
  const raw = typeof value === 'string' ? value : JSON.stringify(value);
  return {
    raw,
    keyId: 'fixture-export',
    signature: sign(
      null,
      Buffer.from(coreKnowledgeExportSigningInput(raw, 'fixture-export')),
      core.privateKey,
    ).toString('base64url'),
  };
}
function fixture(enabled = true) {
  let clock = now;
  let current: CoreKnowledgeExportWire | null = null;
  let incoming: unknown = signed(body());
  const source = { readCurrent: vi.fn(() => Promise.resolve(incoming)) };
  const checkpoint = {
    read: vi.fn(() => Promise.resolve(current)),
    compareAndSet: vi.fn((expected: string | null, next: CoreKnowledgeExportWire) => {
      if (expected !== (current === null ? null : coreKnowledgeExportCheckpointDigest(current)))
        return Promise.resolve(false);
      current = next;
      return Promise.resolve(true);
    }),
  };
  const consumer = createCoreKnowledgeExportConsumer({
    enabled,
    keys,
    source,
    checkpoint,
    clock: () => clock,
  });
  return {
    consumer,
    source,
    checkpoint,
    setTime(ms: number) {
      clock = ms;
    },
    incoming(wire: unknown) {
      incoming = wire;
    },
  };
}
describe('WO-4B signed catalogue consumer', () => {
  it('does no work when OFF', async () => {
    const f = fixture(false);
    expect(await f.consumer.sync()).toBe('OFF');
    expect(await f.consumer.readCurrent()).toBeNull();
    expect(await f.consumer.readLivePackPrices('ANISHA')).toBeNull();
    expect(await f.consumer.readLivePackPrices('AAROHI')).toBeNull();
    expect(f.source.readCurrent).not.toHaveBeenCalled();
    expect(f.checkpoint.read).not.toHaveBeenCalled();
  });
  it('verifies signature, strict JSON, identity and maximum lifetime', () => {
    expect(verifyCoreKnowledgeExport(signed(body()), keys, now).revision).toBe(1);
    const good = signed(body());
    for (const bad of [
      { ...good, raw: good.raw.replace('123456', '999999') },
      { ...good, keyId: 'not-enrolled' },
      { ...good, signature: 'a'.repeat(86) },
      signed(JSON.stringify(body(), null, 2)),
      signed(good.raw.replace('"revision":1', '"revision":1,"revision":1')),
      signed({ ...body(), audience: 'other' }),
      signed({ ...body(), expiresAt: instant(now + CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS + 1) }),
      signed(body(1, now + 31_000)),
    ])
      expect(() => verifyCoreKnowledgeExport(bad, keys, now)).toThrow();
    expect(() =>
      verifyCoreKnowledgeExport(good, keys, now + CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS),
    ).toThrow();
    expect(() =>
      verifyCoreKnowledgeExport(good, [{ keyId: 'fixture-export', key: core.privateKey }], now),
    ).toThrow();
  });
  it('refuses a same-revision content change, rollback, equivocation and lost CAS', async () => {
    const f = fixture();
    expect(await f.consumer.sync()).toBe('ACCEPTED');
    expect(await f.consumer.sync()).toBe('UNCHANGED');
    const changed = body();
    const changedPack = changed.content.packs[0];
    if (!changedPack) throw new Error('fixture pack missing');
    changedPack.pricePaise = 999999;
    f.incoming(signed(changed));
    expect(await f.consumer.sync()).toBe('HOLD');
    expect((await f.consumer.readLivePackPrices('ANISHA'))?.packs[0]?.pricePaise).toBe(123456);
    f.incoming(signed(body(2)));
    expect(await f.consumer.sync()).toBe('HOLD'); // No revision change at the same issue time.
    f.setTime(now + 1);
    f.incoming(signed(body(2, now + 1)));
    f.checkpoint.compareAndSet.mockResolvedValueOnce(false);
    expect(await f.consumer.sync()).toBe('HOLD');
    expect(await f.consumer.sync()).toBe('ACCEPTED');
    f.incoming(signed(body(1)));
    expect(await f.consumer.sync()).toBe('HOLD');
    expect((await f.consumer.readCurrent())?.revision).toBe(2);
  });
  it('refuses changed sections without advancing their own revision', async () => {
    const f = fixture();
    expect(await f.consumer.sync()).toBe('ACCEPTED');
    f.setTime(now + 1);
    const changed = body(2, now + 1);
    const pack = changed.content.packs[0];
    if (!pack) throw new Error('fixture pack missing');
    pack.pricePaise = 234567;
    f.incoming(signed(changed));
    expect(await f.consumer.sync()).toBe('HOLD');
    changed.content.sectionRevisions.prices = 2;
    f.incoming(signed(changed));
    expect(await f.consumer.sync()).toBe('ACCEPTED');
    f.setTime(now + 2);
    const backwards = body(3, now + 2);
    f.incoming(signed(backwards));
    expect(await f.consumer.sync()).toBe('HOLD');
  });
  it('requires fresh prices independently of the longer policy export lifetime', async () => {
    const f = fixture();
    expect(await f.consumer.sync()).toBe('ACCEPTED');
    f.setTime(now + 60_000);
    expect(await f.consumer.readLivePackPrices('ANISHA')).toBeNull();
    expect(await f.consumer.readCurrent()).not.toBeNull();
  });
  it('expires all price authority but retains the rollback fence', async () => {
    const f = fixture();
    f.incoming(signed(body(3)));
    expect(await f.consumer.sync()).toBe('ACCEPTED');
    const anisha = await f.consumer.readLivePackPrices('ANISHA');
    const aarohi = await f.consumer.readLivePackPrices('AAROHI');
    expect(anisha?.packs[0]?.pricePaise).toBe(aarohi?.packs[0]?.pricePaise);
    expect(anisha?.packs[0]).not.toHaveProperty('deliveryDays');
    expect(aarohi?.packs[0]).not.toHaveProperty('deliveryDays');
    expect((await f.consumer.readLivePackPrices('AAROHI'))?.packs[0]?.pricePaise).toBe(123456);
    expect(await f.consumer.readLivePackPrices('RIYA')).toBeNull();
    f.setTime(now + CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS);
    expect(await f.consumer.readLivePackPrices('ANISHA')).toBeNull();
    expect(await f.consumer.readLivePackPrices('AAROHI')).toBeNull();
    expect(await f.consumer.readCurrent()).toBeNull();
    f.incoming(signed(body(2, now + CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS)));
    expect(await f.consumer.sync()).toBe('HOLD');
    f.incoming(signed(body(3, now + CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS)));
    expect(await f.consumer.sync()).toBe('ACCEPTED');
    expect((await f.consumer.readCurrent())?.revision).toBe(3);
  });
  it('rejects static prices in policy text, duplicate rows, private fields', () => {
    for (const text of ['Price is 349 rupees.', 'Pay ₹349.', 'Cost INR 349.']) {
      const b = body();
      const row = b.content.policies[0];
      if (!row) throw new Error('fixture policy missing');
      row.text = text;
      expect(() => verifyCoreKnowledgeExport(signed(b), keys, now)).toThrow();
    }
    const b = body();
    const row = b.content.packs[0];
    if (!row) throw new Error('fixture pack missing');
    b.content.packs.push(row);
    expect(() => verifyCoreKnowledgeExport(signed(b), keys, now)).toThrow();
    expect(() =>
      verifyCoreKnowledgeExport(signed({ ...body(), subjectId: 'private' }), keys, now),
    ).toThrow();
  });
  it('uses the fixed authenticated read endpoint and independent key role', async () => {
    const post = vi.fn<CoreToolsPost>((url, init) => {
      expect(url).toBe('https://quickfurno.in' + CORE_KNOWLEDGE_EXPORT_PATH);
      expect(init.redirect).toBe('error');
      const request = JSON.parse(init.body) as {
        caller: string;
        audience: string;
        deadlineAt: string;
      };
      expect(request.caller).toBe('qf-jarvis');
      expect(request.audience).toBe('quickfurno-core');
      expect(request.deadlineAt).toBe(instant(now + 5000));
      expect(
        verify(
          null,
          Buffer.from(coreKnowledgeExportRequestSigningInput(init.body, 'fixture-request')),
          jarvis.publicKey,
          Buffer.from(init.headers['x-qfj-signature'] ?? '', 'base64url'),
        ),
      ).toBe(true);
      return Promise.resolve({ status: 200, raw: JSON.stringify(signed(body())), headers: {} });
    });
    const config = {
      enabled: true,
      environment: 'production' as const,
      baseUrl: 'https://quickfurno.in/',
      requestKey: { keyId: 'fixture-request', key: jarvis.privateKey },
      responseKeys: keys,
      otherRoleKeys: [],
      clock: () => now,
      post,
    };
    expect(createCoreKnowledgeExportSource({ ...config, enabled: false })).toBeUndefined();
    expect(() =>
      createCoreKnowledgeExportSource({ ...config, baseUrl: 'https://other.test/' }),
    ).toThrow();
    expect(() =>
      createCoreKnowledgeExportSource({
        ...config,
        requestKey: { keyId: 'other-role', key: core.privateKey },
      }),
    ).toThrow();
    const source = createCoreKnowledgeExportSource(config);
    expect(await source?.readCurrent(new AbortController().signal)).toEqual(signed(body()));
    expect(post).toHaveBeenCalledTimes(1);
  });
});
function ownerCandidate(agent: KnowledgeExportAgent): unknown {
  return JSON.parse(
    readFileSync(
      new URL(
        '../../../../docs/operations/agent-knowledge/' +
          agent.toLowerCase() +
          '.REVIEW_REQUIRED.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ) as unknown;
}
describe('WO-4B inactive release pipeline', () => {
  it.each(['RIYA', 'ANISHA'] as const)(
    'builds only %s scope after exact independent acceptance and evaluation',
    async (agent) => {
      const f = fixture();
      expect(await f.consumer.sync()).toBe('ACCEPTED');
      const build = vi.fn<KnowledgeCandidateBuildPort['build']>((args) =>
        Promise.resolve({
          revision: args.revision,
          sourceDocumentsRead: args.documents.length,
          stageBatches: 1,
          chunksStaged: args.documents.length,
          documentsPublished: args.documents.length,
          activated: false,
        }),
      );
      const pipeline = createCoreAgentKnowledgeReleasePipeline({
        enabled: true,
        consumer: f.consumer,
        clock: () => now,
        builder: { build },
      });
      const candidate = ownerCandidate(agent);
      const args = { agent, sourceHeadSha: head, ownerCandidate: candidate };
      const review = await pipeline.prepare(args);
      if (!review) throw new Error('fixture review missing');
      const owner = inspectAgentKnowledgeCandidate(candidate);
      const common = {
        agent,
        sourceHeadSha: head,
        candidateDigest: review.candidateDigest,
        releaseRevision: review.releaseRevision,
      };
      const proofs = {
        verifiedOwnerAcceptance: {
          schemaVersion: 1,
          ownerRef: 'owner.quickfurno',
          decision: 'ACCEPT',
          agent,
          revision: owner.revision,
          corpusSha256: owner.corpusSha256,
          recordCount: owner.recordCount,
          sourceHeadSha: head,
          acceptedAt: instant(now),
          reviewRef: 'fixture-owner',
        },
        verifiedCombinedAcceptance: {
          ...common,
          ownerRef: 'owner.quickfurno',
          decision: 'ACCEPT',
          acceptedAt: instant(now),
          reviewRef: 'fixture-combined',
        },
        verifiedEvaluation: {
          ...common,
          decision: 'PASS',
          evaluatedAt: instant(now),
          evidenceRef: 'fixture-eval',
        },
      };
      await expect(
        pipeline.build({
          ...args,
          ...proofs,
          verifiedEvaluation: { ...proofs.verifiedEvaluation, candidateDigest: 'f'.repeat(64) },
        }),
      ).rejects.toThrow();
      expect(build).not.toHaveBeenCalled();
      const result = await pipeline.build({ ...args, ...proofs });
      expect(result.outcome).toBe('CANDIDATE_SEALED_INACTIVE');
      const documents = build.mock.calls[0]?.[0].documents;
      expect(documents).toHaveLength(owner.recordCount + 1);
      expect(
        documents?.every(
          (doc) =>
            doc.permissions.allowedAgentScopes.join(',') ===
            (agent === 'RIYA' ? 'CLIENT' : 'VENDOR'),
        ),
      ).toBe(true);
      expect(JSON.stringify(documents)).not.toContain('123456');
      expect(JSON.stringify(documents)).not.toContain(
        agent === 'RIYA' ? 'Core fixture vendor policy.' : 'Core fixture client policy.',
      );
      f.setTime(now + CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS);
      expect(await pipeline.build({ ...args, ...proofs })).toEqual({ outcome: 'HOLD' });
      expect(build).toHaveBeenCalledTimes(1);
    },
  );
  it('stays OFF without reading the export or staging', async () => {
    const f = fixture();
    const readCurrent = vi.fn(f.consumer.readCurrent),
      build = vi.fn<KnowledgeCandidateBuildPort['build']>();
    const pipeline = createCoreAgentKnowledgeReleasePipeline({
      consumer: { readCurrent },
      clock: () => now,
      builder: { build },
    });
    expect(
      await pipeline.prepare({ agent: 'ANISHA', sourceHeadSha: head, ownerCandidate: null }),
    ).toBeNull();
    expect(readCurrent).not.toHaveBeenCalled();
    expect(build).not.toHaveBeenCalled();
  });
});

it('retains signed deliveryDays in the checkpoint but never in vendor or prospect price projections', async () => {
  const f = fixture();
  const b = body();
  const pack = b.content.packs[0];
  if (!pack) throw new Error('missing fixture');
  const next = { ...b, content: { ...b.content, packs: [{ ...pack, deliveryDays: 12 }] } };
  f.incoming(signed(next));
  expect(await f.consumer.sync()).toBe('ACCEPTED');
  expect((await f.consumer.readCurrent())?.content.packs[0]?.deliveryDays).toBe(12);
  expect((await f.consumer.readLivePackPrices('ANISHA'))?.packs[0]).not.toHaveProperty(
    'deliveryDays',
  );
  expect((await f.consumer.readLivePackPrices('ANISHA'))?.packs[0]?.pricePaise).toBe(123456);
  expect((await f.consumer.readLivePackPrices('AAROHI'))?.packs[0]).not.toHaveProperty(
    'deliveryDays',
  );
});

it('follows admin catalogue changes through the signed checkpoint without static policy builds', async () => {
  const f = fixture();
  expect(await f.consumer.sync()).toBe('ACCEPTED');
  expect((await f.consumer.readLiveCatalogue('RIYA'))?.packs).toEqual([]);
  f.setTime(now + 1);
  const changed = body(2, now + 1);
  changed.content.categories = [{ name: 'New service', subcategories: ['New option'] }];
  changed.content.cities = ['New city'];
  changed.content.areas = [{ name: 'New area', city: 'New city', zone: null }];
  const pack = changed.content.packs[0];
  if (!pack) throw new Error('fixture pack missing');
  pack.name = 'New pack';
  pack.leads = 7;
  pack.pricePaise = 234567;
  changed.content.sectionRevisions = {
    ...changed.content.sectionRevisions,
    categories: 2,
    areas: 2,
    packs: 2,
    prices: 2,
  };
  f.incoming(signed(changed));
  expect(await f.consumer.sync()).toBe('ACCEPTED');
  for (const agent of ['RIYA', 'ANISHA', 'AAROHI'] as const) {
    const live = await f.consumer.readLiveCatalogue(agent);
    expect(live).toMatchObject({
      revision: 2,
      categories: changed.content.categories,
      cities: changed.content.cities,
      areas: changed.content.areas,
    });
    expect(live).not.toHaveProperty('policies');
    expect(JSON.stringify(live)).not.toContain('234567');
    expect(JSON.stringify(live)).not.toContain('deliveryDays');
  }
  expect((await f.consumer.readLiveCatalogue('ANISHA'))?.packs[0]).toMatchObject({
    name: 'New pack',
    leads: 7,
  });
  expect((await f.consumer.readLivePackPrices('AAROHI'))?.packs[0]?.pricePaise).toBe(234567);
  f.setTime(now + 60_001);
  expect(await f.consumer.readLiveCatalogue('RIYA')).toBeNull();
  expect(await f.consumer.readLivePackPrices('ANISHA')).toBeNull();
  expect(await f.consumer.readCurrent()).not.toBeNull();
});

it('refuses section revisions beyond the global revision and an unbound area', () => {
  const b = body();
  b.content.sectionRevisions.areas = 2;
  expect(() => verifyCoreKnowledgeExport(signed(b), keys, now)).toThrow();
  const area = body();
  area.content.areas = [{ name: 'Unknown area', city: 'Other city', zone: null }];
  expect(() => verifyCoreKnowledgeExport(signed(area), keys, now)).toThrow();
});

it('holds a policy candidate with obsolete blanket refund wording, not the public catalogue', async () => {
  const f = fixture();
  const b = body();
  const policy = b.content.policies.find((p) => p.agent === 'ANISHA');
  if (!policy) throw new Error('fixture policy missing');
  policy.text = 'Lead pack payments are nonrefundable.';
  f.incoming(signed(b));
  expect(await f.consumer.sync()).toBe('ACCEPTED');
  expect(await f.consumer.readLiveCatalogue('ANISHA')).not.toBeNull();
  const build = vi.fn<KnowledgeCandidateBuildPort['build']>();
  const pipeline = createCoreAgentKnowledgeReleasePipeline({
    enabled: true,
    consumer: f.consumer,
    clock: () => now,
    builder: { build },
  });
  await expect(
    pipeline.prepare({
      agent: 'ANISHA',
      sourceHeadSha: head,
      ownerCandidate: ownerCandidate('ANISHA'),
    }),
  ).rejects.toThrow('core-release-owner-policy-conflict');
  expect(build).not.toHaveBeenCalled();
});
