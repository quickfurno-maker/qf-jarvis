import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { prepareCanaryConfig } from './prepare-anisha-v2-canary.mjs';

const head = 'a'.repeat(40);
const hashes = ['b'.repeat(64), 'c'.repeat(64)];
const revision = 'knowledge.quickfurno.riya.owner.v1.20261207';
const baseline = {
  schemaVersion: 1,
  revision: head,
  environment: 'production',
  serviceId: 'qf-jarvis.whatsapp-worker',
  agentLanes: ['RIYA', 'ANISHA'],
  knowledge: { mode: 'HYBRID', revision },
  policyRevision: 'policy.synthetic',
  openai: { sealFile: '/run/secrets/openai-v1-production-seal.json' },
  vendorSupport: { mode: 'TICKET_ONLY' },
  turnStore: { mode: 'POSTGRES' },
  database: {},
  anishaV2: { enabled: false },
};
const seal = { synthetic: true };
const sealBytes = Buffer.from(JSON.stringify(seal));
const packet = {
  sourceHeadSha: head,
  expectedKnowledgeRevision: revision,
  policyRevision: baseline.policyRevision,
  anishaV2: { enabled: true, seal },
  aarohiInbound: { enabled: false },
};
const prepare = (overrides = {}) => {
  const input = {
    baseline,
    packet,
    hashes,
    sealBytes,
    verified: { status: 'PASS' },
    head,
    ...overrides,
  };
  return prepareCanaryConfig(
    input.baseline,
    input.packet,
    input.hashes,
    input.sealBytes,
    input.verified,
    input.head,
  );
};

test('only overlays the scoped V2 worker configuration; baseline stays untouched', () => {
  const { anishaV2, ...other } = prepare();
  const { anishaV2: before, ...expected } = baseline;
  assert.deepEqual(other, expected);
  assert.deepEqual(before, { enabled: false });
  assert.deepEqual(anishaV2, {
    enabled: true,
    testNumberAllowlistEnabled: true,
    testNumberSha256: hashes,
    sealFile: '/run/secrets/anisha-v2-serving-seal.json',
    sealSha256: createHash('sha256').update(sealBytes).digest('hex'),
  });
});

test('refuses empty, malformed, duplicated and oversized owner scopes', () => {
  for (const invalid of [
    [],
    ['not-a-hash'],
    [hashes[0], hashes[0]],
    Array.from({ length: 21 }, (_, i) => i.toString(16).padStart(64, '0')),
  ])
    assert.throws(() => prepare({ hashes: invalid }));
});

test('refuses stale, unverified, changed, or broadened releases', () => {
  for (const overrides of [
    { head: 'd'.repeat(40) },
    { verified: { status: 'HOLD' } },
    { sealBytes: Buffer.from('{}') },
    { packet: { ...packet, aarohiInbound: { enabled: true } } },
    { packet: { ...packet, anishaV2: { ...packet.anishaV2, toolLoop: {} } } },
    { baseline: { ...baseline, agentLanes: ['RIYA', 'ANISHA', 'AAROHI'] } },
    { baseline: { ...baseline, knowledge: { mode: 'DISABLED' } } },
    { baseline: { ...baseline, coreToolsV1: { flags: { READ_VENDOR_JOURNEY: true } } } },
    { baseline: { ...baseline, anishaV2: { enabled: true } } },
    { baseline: { ...baseline, decisionIntelligence: { mode: 'ACTIVE' } } },
  ])
    assert.throws(() => prepare(overrides));
});
