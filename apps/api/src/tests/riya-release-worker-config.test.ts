import { describe, expect, it } from 'vitest';

import {
  createRiyaHybridWorkerPatch,
  prepareRiyaHybridWorkerConfig,
  runRiyaWorkerConfigCli,
} from '../riya-release/worker-config.js';
import { createRiyaModelReleaseTestFixture } from './fixtures/riya-model-release-fixture.js';

function baseConfig() {
  return {
    schemaVersion: 1,
    environment: 'production',
    serviceId: 'qf-jarvis.whatsapp-worker',
    revision: 'b'.repeat(40),
    deploymentMode: 'MULTI_REPLICA',
    openai: {
      sealFile: '/run/secrets/previous-model-seal.json',
      credentialReference: 'openai.qfj.production.v1',
      credentialFile: '/run/secrets/openai-production.key',
    },
    database: {
      connectionString: 'postgresql://qf_jarvis_runtime:synthetic@db.example.invalid/qf_jarvis',
      maxConnections: 5,
      tls: { mode: 'verify-full', caFile: '/run/secrets/postgres-ca.pem' },
    },
    quickfurno: {
      baseUrl: 'https://core.example.invalid/',
      keyId: 'qfj.prod.1',
      privateKeyFile: '/run/secrets/quickfurno-signing.key',
      timeoutMs: 5000,
    },
    knowledge: { mode: 'DISABLED' },
    concurrency: {
      globalMaxConcurrentTurns: 20,
      maxConcurrentByAgent: { RIYA: 20, ANISHA: 20, AAROHI: 10 },
      modelGateway: { maxConcurrent: 10, maxQueue: 10 },
    },
    turnStore: { mode: 'POSTGRES' },
    killSwitchFile: '/run/qfj-control/DISABLE_MODEL',
    operationalSnapshotFile: '/var/lib/qfj-observability/worker.json',
    runtimeId: 'qfj.whatsapp.production.v1',
    policyRevision: 'policy.quickfurno.production.v1',
    aosShadow: {
      mode: 'SHADOW',
      ownerAttentionObservationFile: '/var/lib/qfj-observability/owner-attention.json',
      marketCapacityObservationFile: '/var/lib/qfj-observability/market-capacity.json',
    },
  };
}

describe('Riya release worker config preparation, offline only', () => {
  it('changes only the approved fields and keeps private configuration in the candidate', async () => {
    const fixture = await createRiyaModelReleaseTestFixture();
    const base = baseConfig();
    const before = JSON.stringify(base);
    const result = prepareRiyaHybridWorkerConfig({
      base,
      sourceHeadSha: fixture.acceptance.sourceHeadSha,
      corpus: fixture.corpus,
      acceptance: fixture.acceptance,
      modelSeal: fixture.seal,
      now: fixture.now,
    });
    expect(JSON.stringify(base)).toBe(before);
    expect(result.config.agentLanes).toEqual(['RIYA', 'ANISHA']);
    expect(result.config.revision).toBe(fixture.acceptance.sourceHeadSha);
    expect(result.config.knowledge.mode).toBe('HYBRID');
    expect(result.config.knowledge.revision).toBe(fixture.acceptance.knowledgeRevision);
    expect(result.config.knowledge.agents.RIYA.topicFilters).toHaveLength(11);
    expect(result.config.knowledge.semanticCache.mode).toBe('DISABLED');
    expect(result.config.database).toEqual(base.database);
    expect(result.config.quickfurno).toEqual(base.quickfurno);
    expect(result.config.concurrency).toEqual(base.concurrency);
    expect(result.config.aosShadow).toEqual(base.aosShadow);
    expect(result.config.openai.credentialFile).toBe(base.openai.credentialFile);
    expect(result.config.openai.credentialReference).toBe(base.openai.credentialReference);
    expect(JSON.stringify(result.receipt)).not.toContain('synthetic');
    expect(result.receipt.activation).toBe('NOT_PERFORMED');
  });

  it('does not accept a mismatched source, review, corpus or model seal', async () => {
    const fixture = await createRiyaModelReleaseTestFixture();
    const input = {
      base: baseConfig(),
      sourceHeadSha: fixture.acceptance.sourceHeadSha,
      corpus: fixture.corpus,
      acceptance: fixture.acceptance,
      modelSeal: fixture.seal,
      now: fixture.now,
    };
    for (const override of [
      { sourceHeadSha: 'c'.repeat(40) },
      { acceptance: { ...fixture.acceptance, decision: 'REVIEW_REQUIRED' } },
      { corpus: [] },
      { modelSeal: {} },
    ]) {
      expect(() => prepareRiyaHybridWorkerConfig({ ...input, ...override })).toThrow();
    }
  });

  it('refuses unknown base keys, wrong environment and capacity that depends on Aarohi', async () => {
    const fixture = await createRiyaModelReleaseTestFixture();
    const base = baseConfig();
    const input = {
      base,
      sourceHeadSha: fixture.acceptance.sourceHeadSha,
      corpus: fixture.corpus,
      acceptance: fixture.acceptance,
      modelSeal: fixture.seal,
      now: fixture.now,
    };
    for (const changedBase of [
      { ...base, unexpected: true },
      { ...base, environment: 'staging' },
      {
        ...base,
        concurrency: {
          ...base.concurrency,
          globalMaxConcurrentTurns: 50,
          modelGateway: { maxConcurrent: 20, maxQueue: 30 },
        },
      },
    ]) {
      expect(() => prepareRiyaHybridWorkerConfig({ ...input, base: changedBase })).toThrow();
    }
  });

  it('publishes a non-secret patch without inventing an ACCEPT or enabling another lane', async () => {
    const fixture = await createRiyaModelReleaseTestFixture();
    const patch = createRiyaHybridWorkerPatch(fixture.acceptance.sourceHeadSha, fixture.corpus);
    expect(patch.agentLanes).toEqual(['RIYA', 'ANISHA']);
    expect(patch.knowledge.agents.ANISHA.topicFilters).toEqual(['anisha.vendor.support']);
    expect(patch.knowledge.agents.AAROHI.topicFilters).toEqual(['aarohi.disabled']);
    expect(JSON.stringify(patch)).not.toContain('ACCEPT');
  });

  it('rejects malformed CLI options before reading private files', () => {
    for (const args of [
      [],
      ['--unknown', 'value'],
      ['--head-sha', 'a'.repeat(40), '--head-sha', 'b'.repeat(40)],
    ]) {
      expect(() => {
        runRiyaWorkerConfigCli(args);
      }).toThrow();
    }
  });
});
