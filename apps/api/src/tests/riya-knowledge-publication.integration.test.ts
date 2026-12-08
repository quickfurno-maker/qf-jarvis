import {
  applyVendorLaneMigration,
  readVendorLane,
  vendorSha,
} from '@qf-jarvis/postgres-knowledge-index/vendor-release';
import { runAnishaKnowledgeCommand } from '../anisha-release/knowledge-runner.js';
import { prepareAcceptedVendorFaq, findExactVendorFaq } from '../anisha-release/faq-contract.js';
/**
 * Real disposable PostgreSQL contract test. The shared harness refuses every nonloopback,
 * non-test-shaped or managed target before any pool, role or schema operation exists.
 * Only test setup migrates/provisions; the production command runner never does.
 * Vectors and model evaluation are deterministic fixtures: no provider or Core calls.
 */
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { createQuickFurnoWhatsAppProductionWorker } from '../quickfurno-whatsapp/production-worker.js';
import type { QuickFurnoWhatsAppProductionWorkerConfig } from '../quickfurno-whatsapp/production-worker-config.js';
import { createRiyaHybridWorkerPatch } from '../riya-release/worker-config.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  closeDatabasePool,
  createDatabaseConfig,
  createDatabasePool,
  defaultMigrationsDirectory,
  migrateWithPreflight,
  type DatabasePool,
} from '@qf-jarvis/event-backbone';
import { createHybridKnowledgeSearchRequest } from '@qf-jarvis/knowledge-index';
import { createDeterministicTestEmbeddingPort } from '@qf-jarvis/knowledge-index/testing';
import {
  applyKnowledgeIndexMigration,
  assertPostgresKnowledgeReleaseReady,
  createPostgresHybridCandidateStore,
} from '@qf-jarvis/postgres-knowledge-index';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { RIYA_OWNER_KNOWLEDGE_V1_REVISION } from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import {
  assertRiyaWorkerHoldFile,
  readRiyaKnowledgeSchemaChecksum,
} from '../riya-release/knowledge-cli.js';
import { RIYA_KNOWLEDGE_EMBEDDING_MODEL } from '../riya-release/knowledge-contract.js';
import { runRiyaKnowledgeCommand } from '../riya-release/knowledge-runner.js';
import { requireTestDatabaseUrl } from './durable-database-harness.js';
import { createRiyaModelReleaseTestFixture } from './fixtures/riya-model-release-fixture.js';

// This call fails rather than skips, and occurs before all destructive test setup.
const databaseUrl = requireTestDatabaseUrl();
const pools: DatabasePool[] = [];
let admin: DatabasePool;
let ingestor: DatabasePool;
let runtime: DatabasePool;
let holdDirectory: string;
let holdFile: string;
let schemaChecksum: string;
let vectorSchemaIdentifier: string;
let restorePublicVectorSchemaUsage = false;
const testRolePassword = 'qf_riya_knowledge_disposable_test_only';

function poolFor(role?: 'qf_jarvis_knowledge_ingestor' | 'qf_jarvis_runtime'): DatabasePool {
  const target = new URL(databaseUrl);
  if (role !== undefined) {
    target.username = role;
    target.password = testRolePassword;
  }
  const pool = createDatabasePool(
    createDatabaseConfig({
      connectionString: target.toString(),
      maxConnections: 1,
      applicationName: 'qf-riya-knowledge-integration',
      tls: { mode: 'disabled' },
    }),
  );
  pools.push(pool);
  return pool;
}

beforeAll(async () => {
  admin = poolFor();
  await admin.query('SELECT 1');
  await admin.query('CREATE EXTENSION IF NOT EXISTS vector');
  await admin.query(
    [
      'DO $$ BEGIN',
      "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='qf_jarvis_knowledge_ingestor') THEN CREATE ROLE qf_jarvis_knowledge_ingestor; END IF;",
      "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='qf_jarvis_runtime') THEN CREATE ROLE qf_jarvis_runtime; END IF;",
      'END $$;',
    ].join(' '),
  );
  // Fixed synthetic credentials only, on the guarded disposable test database.
  await admin.query(
    "ALTER ROLE qf_jarvis_knowledge_ingestor LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD 'qf_riya_knowledge_disposable_test_only'",
  );
  await admin.query(
    "ALTER ROLE qf_jarvis_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD 'qf_riya_knowledge_disposable_test_only'",
  );
  const extension = await admin.query<{ schema_identifier: string; public_usage: boolean }>(
    [
      "SELECT pg_catalog.format('%I', n.nspname) AS schema_identifier,",
      'EXISTS (SELECT 1 FROM pg_catalog.aclexplode(COALESCE(n.nspacl,',
      "pg_catalog.acldefault('n', n.nspowner))) acl",
      "WHERE acl.grantee=0 AND acl.privilege_type='USAGE') AS public_usage",
      'FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace',
      "WHERE e.extname='vector'",
    ].join(' '),
  );
  expect(extension.rows).toHaveLength(1);
  const vectorSchema = extension.rows[0];
  if (vectorSchema === undefined) throw new Error('test-vector-schema-missing');
  vectorSchemaIdentifier = vectorSchema.schema_identifier;
  restorePublicVectorSchemaUsage = vectorSchema.public_usage;
  // Other integration fixtures recreate public without PUBLIC USAGE. Reproduce that
  // baseline even when this suite runs alone, then provision only the two actual roles.
  // The identifier is quoted by PostgreSQL; the role names are fixed test identities.
  await admin.query(`REVOKE USAGE ON SCHEMA ${vectorSchemaIdentifier} FROM PUBLIC`);
  await admin.query(
    `GRANT USAGE ON SCHEMA ${vectorSchemaIdentifier} TO qf_jarvis_knowledge_ingestor, qf_jarvis_runtime`,
  );
  ingestor = poolFor('qf_jarvis_knowledge_ingestor');
  runtime = poolFor('qf_jarvis_runtime');
  holdDirectory = mkdtempSync(join(tmpdir(), 'qf-riya-knowledge-integration-'));
  holdFile = join(holdDirectory, 'DISABLE_MODEL');
  writeFileSync(holdFile, '', { flag: 'wx' });
}, 60_000);

beforeEach(async () => {
  await admin.query('DROP SCHEMA IF EXISTS qf_jarvis_knowledge CASCADE');
  const migration = await applyKnowledgeIndexMigration(admin);
  schemaChecksum = readRiyaKnowledgeSchemaChecksum();
  expect(migration).toMatchObject({ applied: true, version: 1, checksum: schemaChecksum });
}, 60_000);

afterAll(async () => {
  try {
    if (pools.length > 0)
      await pools[0]?.query('DROP SCHEMA IF EXISTS qf_jarvis_knowledge CASCADE');
  } finally {
    try {
      if (typeof vectorSchemaIdentifier === 'string' && restorePublicVectorSchemaUsage)
        await admin.query(`GRANT USAGE ON SCHEMA ${vectorSchemaIdentifier} TO PUBLIC`);
    } finally {
      await Promise.all(pools.map(closeDatabasePool));
      if (typeof holdDirectory === 'string')
        rmSync(holdDirectory, { recursive: true, force: true });
    }
  }
});

function ports(pool: DatabasePool) {
  const vectors = createDeterministicTestEmbeddingPort('HOSTED');
  const embed = vi.fn((texts: readonly string[]) => vectors.embed(texts));
  const createEmbedding = vi.fn(() => ({
    ...vectors,
    modelRef: RIYA_KNOWLEDGE_EMBEDDING_MODEL,
    embed,
  }));
  return {
    pool,
    createEmbedding,
    embed,
    now: () => '2026-12-08T08:30:00.000Z',
    assertWorkerHold: () => {
      assertRiyaWorkerHoldFile(holdFile);
    },
  };
}

describe('Riya knowledge publication on real PostgreSQL and real restricted roles', () => {
  it('preflights, publishes exact eleven inactive, verifies as runtime and activates only with matching seal', async () => {
    const fixture = await createRiyaModelReleaseTestFixture();
    const common = { sourceHeadSha: fixture.acceptance.sourceHeadSha, schemaChecksum };
    const writerPorts = ports(ingestor);
    const readerPorts = ports(runtime);
    for (const pool of [ingestor, runtime]) {
      const privileges = await pool.query<{ usage: boolean; create_objects: boolean }>(
        [
          "SELECT has_schema_privilege(current_user, extnamespace, 'USAGE') AS usage,",
          "has_schema_privilege(current_user, extnamespace, 'CREATE') AS create_objects",
          "FROM pg_catalog.pg_extension WHERE extname='vector'",
        ].join(' '),
      );
      expect(privileges.rows).toEqual([{ usage: true, create_objects: false }]);
    }
    const preflight = await runRiyaKnowledgeCommand(
      { ...common, command: 'preflight' },
      writerPorts,
    );
    expect(preflight).toMatchObject({
      result: 'PREFLIGHT_OK',
      databaseRole: 'qf_jarvis_knowledge_ingestor',
      releaseState: 'ABSENT',
      activeRevisionAfter: null,
    });
    expect(writerPorts.createEmbedding).not.toHaveBeenCalled();
    expect(
      await runRiyaKnowledgeCommand({ ...common, command: 'preflight' }, readerPorts),
    ).toMatchObject({ databaseRole: 'qf_jarvis_runtime', result: 'PREFLIGHT_OK' });

    const request = { ...common, artifact: fixture.corpus, acceptance: fixture.acceptance };
    const published = await runRiyaKnowledgeCommand(
      { ...request, command: 'publish' },
      writerPorts,
    );
    expect(published).toMatchObject({
      result: 'PUBLISHED_INACTIVE',
      documents: 11,
      chunks: 11,
      activeRevisionBefore: null,
      activeRevisionAfter: null,
      workerStarted: false,
    });
    expect(writerPorts.embed).toHaveBeenCalledOnce();
    expect(writerPorts.embed.mock.calls[0]?.[0]).toHaveLength(11);
    const counts = await runtime.query<{
      documents: number;
      chunks: number;
      members: number;
      active: number;
    }>(
      'SELECT (SELECT count(*)::integer FROM qf_jarvis_knowledge.document_version) AS documents, (SELECT count(*)::integer FROM qf_jarvis_knowledge.chunk) AS chunks, (SELECT count(*)::integer FROM qf_jarvis_knowledge.release_document) AS members, (SELECT count(*)::integer FROM qf_jarvis_knowledge.active_release) AS active',
    );
    expect(counts.rows).toEqual([{ documents: 11, chunks: 11, members: 11, active: 0 }]);
    const verified = await runRiyaKnowledgeCommand({ ...request, command: 'verify' }, readerPorts);
    expect(verified).toMatchObject({
      result: 'VERIFIED',
      documents: 11,
      chunks: 11,
      databaseRole: 'qf_jarvis_runtime',
    });
    expect(readerPorts.createEmbedding).not.toHaveBeenCalled();

    await expect(
      runRiyaKnowledgeCommand(
        {
          ...request,
          command: 'activate',
          modelSeal: fixture.seal,
          expectedActiveRevision: 'knowledge.wrong.previous',
        },
        writerPorts,
      ),
    ).rejects.toThrow('knowledge-active-revision-precondition-failed');
    const activated = await runRiyaKnowledgeCommand(
      { ...request, command: 'activate', modelSeal: fixture.seal, expectedActiveRevision: 'NONE' },
      writerPorts,
    );
    expect(activated).toMatchObject({
      result: 'ACTIVATED',
      activeRevisionBefore: null,
      activeRevisionAfter: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      workerStarted: false,
    });
    await expect(
      assertPostgresKnowledgeReleaseReady(
        runtime,
        RIYA_OWNER_KNOWLEDGE_V1_REVISION,
        RIYA_KNOWLEDGE_EMBEDDING_MODEL,
      ),
    ).resolves.toBeUndefined();
    const queryText = 'free enquiry';
    const [queryVector] = await createDeterministicTestEmbeddingPort('HOSTED').embed([queryText]);
    if (queryVector === undefined) throw new Error('test-query-vector-missing');
    const candidates = await createPostgresHybridCandidateStore(
      runtime,
      RIYA_OWNER_KNOWLEDGE_V1_REVISION,
    ).search(
      createHybridKnowledgeSearchRequest({
        requestId: 'riya.owner-v1.integration',
        tenantId: 'quickfurno',
        agentScope: 'CLIENT',
        purpose: 'CLIENT_RESPONSE',
        dataClass: 'HOSTED_ALLOWED',
        asOf: fixture.now,
        queryText,
        topicFilters: ['riya.quickfurno.faq.free-enquiry'],
        candidatePool: 64,
        maxResults: 4,
        maxContentChars: 4096,
      }),
      queryVector,
      RIYA_KNOWLEDGE_EMBEDDING_MODEL,
    );
    expect(candidates.lexical).toHaveLength(1);
    expect(candidates.vector).toHaveLength(1);
    expect(
      await runRiyaKnowledgeCommand({ ...request, command: 'verify' }, readerPorts),
    ).toMatchObject({
      activeRevisionAfter: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      documents: 11,
      chunks: 11,
    });

    const beforeRepeat = writerPorts.createEmbedding.mock.calls.length;
    expect(
      await runRiyaKnowledgeCommand({ ...request, command: 'publish' }, writerPorts),
    ).toMatchObject({
      result: 'ALREADY_SEALED',
      activeRevisionAfter: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
    });
    expect(writerPorts.createEmbedding).toHaveBeenCalledTimes(beforeRepeat);
    expect(writerPorts.embed).toHaveBeenCalledOnce();
  }, 60_000);

  it('refuses hidden vector type/operator resolution for both actual roles and recovers after the session setting is restored', async () => {
    const fixture = await createRiyaModelReleaseTestFixture();
    const request = {
      command: 'preflight' as const,
      sourceHeadSha: fixture.acceptance.sourceHeadSha,
      schemaChecksum,
    };
    for (const pool of [runtime, ingestor]) {
      const checkedPorts = ports(pool);
      // Test-only session setting on a guarded disposable database, never a role/global change.
      await pool.query('SET search_path TO pg_catalog');
      try {
        await expect(runRiyaKnowledgeCommand(request, checkedPorts)).rejects.toThrow(
          'knowledge-vector-resolution-refused',
        );
        expect(checkedPorts.createEmbedding).not.toHaveBeenCalled();
      } finally {
        await pool.query('RESET search_path');
      }
      expect(await runRiyaKnowledgeCommand(request, checkedPorts)).toMatchObject({
        result: 'PREFLIGHT_OK',
      });
    }
  }, 60_000);

  it('refuses missing vector schema usage for both actual roles and recovers after the grant is restored', async () => {
    const fixture = await createRiyaModelReleaseTestFixture();
    const request = {
      command: 'preflight' as const,
      sourceHeadSha: fixture.acceptance.sourceHeadSha,
      schemaChecksum,
    };
    for (const [role, pool] of [
      ['qf_jarvis_runtime', runtime],
      ['qf_jarvis_knowledge_ingestor', ingestor],
    ] as const) {
      const checkedPorts = ports(pool);
      await admin.query(`REVOKE USAGE ON SCHEMA ${vectorSchemaIdentifier} FROM ${role}`);
      try {
        await expect(runRiyaKnowledgeCommand(request, checkedPorts)).rejects.toThrow(
          'knowledge-vector-resolution-refused',
        );
        expect(checkedPorts.createEmbedding).not.toHaveBeenCalled();
      } finally {
        await admin.query(`GRANT USAGE ON SCHEMA ${vectorSchemaIdentifier} TO ${role}`);
      }
      expect(await runRiyaKnowledgeCommand(request, checkedPorts)).toMatchObject({
        result: 'PREFLIGHT_OK',
      });
    }
  }, 60_000);

  it('refuses real runtime writes, privileged sessions, wrong checksum and missing ingestor grant before embeddings', async () => {
    const fixture = await createRiyaModelReleaseTestFixture();
    const common = { sourceHeadSha: fixture.acceptance.sourceHeadSha, schemaChecksum };
    const readerPorts = ports(runtime);
    const writerPorts = ports(ingestor);
    await expect(
      runRiyaKnowledgeCommand(
        { ...common, command: 'publish', artifact: fixture.corpus, acceptance: fixture.acceptance },
        readerPorts,
      ),
    ).rejects.toThrow('knowledge-database-role-refused');
    await expect(
      runRiyaKnowledgeCommand({ ...common, command: 'preflight' }, ports(admin)),
    ).rejects.toThrow('knowledge-database-role-refused');
    await expect(
      runRiyaKnowledgeCommand(
        { ...common, command: 'preflight', schemaChecksum: 'f'.repeat(64) },
        writerPorts,
      ),
    ).rejects.toThrow('knowledge-schema-checksum-mismatch');
    await admin.query(
      'REVOKE INSERT ON qf_jarvis_knowledge.chunk FROM qf_jarvis_knowledge_ingestor',
    );
    try {
      await expect(
        runRiyaKnowledgeCommand({ ...common, command: 'preflight' }, writerPorts),
      ).rejects.toThrow('knowledge-database-privileges-refused');
    } finally {
      await admin.query(
        'GRANT INSERT ON qf_jarvis_knowledge.chunk TO qf_jarvis_knowledge_ingestor',
      );
    }
    expect(readerPorts.createEmbedding).not.toHaveBeenCalled();
    expect(writerPorts.createEmbedding).not.toHaveBeenCalled();
    const releases = await runtime.query<{ count: number }>(
      'SELECT count(*)::integer AS count FROM qf_jarvis_knowledge.knowledge_release',
    );
    expect(releases.rows).toEqual([{ count: 0 }]);
  }, 60_000);
});

describe('Independent Anisha knowledge lifecycle (disposable DB, synthetic source/evaluation)', () => {
  it.each(['synthetic', 'accepted corpus'] as const)(
    'requires complete ACCEPT, publishes inactive, reviews and CAS-activates %s without changing Riya',
    async (variant) => {
      const fixture = await createRiyaModelReleaseTestFixture();
      const writer = ports(ingestor);
      const reader = ports(runtime);
      const common = {
        sourceHeadSha: fixture.acceptance.sourceHeadSha,
        schemaChecksum,
        artifact: fixture.corpus,
        acceptance: fixture.acceptance,
      };
      await runRiyaKnowledgeCommand({ ...common, command: 'publish' }, writer);
      await runRiyaKnowledgeCommand(
        { ...common, command: 'activate', modelSeal: fixture.seal, expectedActiveRevision: 'NONE' },
        writer,
      );
      expect(await applyVendorLaneMigration(admin)).toMatchObject({ applied: true });
      expect(await applyVendorLaneMigration(admin)).toMatchObject({ applied: false });
      const exact = JSON.parse(
        readFileSync(
          new URL('../../../../docs/operations/anisha-vendor-knowledge-v1.json', import.meta.url),
          'utf8',
        ),
      ) as { records: { id: string; text: string }[] };
      const corpus =
        variant === 'accepted corpus'
          ? exact.records.map(({ id, text }) => ({ id, text }))
          : Array.from({ length: 20 }, (_, i) => ({
              id: 'anisha.quickfurno.v1.faq.fixture-' + String(i + 1).padStart(2, '0'),
              text:
                'Synthetic question ' +
                String(i + 1) +
                '?\nSynthetic answer ' +
                String(i + 1) +
                '.',
            }));
      const a = {
        schemaVersion: 1,
        decision: 'ACCEPT',
        ownerRef: 'owner.quickfurno',
        reviewRef: 'fixture://synthetic-only',
        sourceHeadSha: common.sourceHeadSha,
        knowledgeRevision: 'knowledge.quickfurno.anisha.owner.v1.20261208',
        corpusSha256: vendorSha(JSON.stringify(corpus)),
        recordCount: 20,
        acceptedAt:
          variant === 'accepted corpus' ? '2026-12-08T13:58:00.000Z' : '2026-12-08T08:00:00.000Z',
      };
      const vendorNow = () =>
        variant === 'accepted corpus' ? '2026-12-08T14:01:00.000Z' : writer.now();
      if (variant === 'accepted corpus')
        expect(a.corpusSha256).toBe(
          '156077e18d9e485574814f607c6964af6b3a39e728e79e0d1dd5cac7f83b43af',
        );
      const req = { sourceHeadSha: common.sourceHeadSha, artifact: corpus, acceptance: a };
      const writerPorts = {
        pool: ingestor,
        assertHold: writer.assertWorkerHold,
        createEmbedding: writer.createEmbedding,
        now: vendorNow,
      };
      const readerPorts = {
        pool: runtime,
        assertHold: reader.assertWorkerHold,
        createEmbedding: reader.createEmbedding,
        now: vendorNow,
      };
      expect(
        await runAnishaKnowledgeCommand(
          { sourceHeadSha: req.sourceHeadSha, command: 'preflight' },
          readerPorts,
        ),
      ).toMatchObject({
        result: 'PREFLIGHT_OK',
        vendorActiveRevisionAfter: null,
        riyaActiveRevisionAfter: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      });
      const priorCalls = writer.createEmbedding.mock.calls.length;
      await expect(
        runAnishaKnowledgeCommand(
          { ...req, acceptance: { ...a, decision: 'REVIEW_REQUIRED' }, command: 'publish' },
          writerPorts,
        ),
      ).rejects.toThrow();
      expect(writer.createEmbedding).toHaveBeenCalledTimes(priorCalls);
      await expect(
        runAnishaKnowledgeCommand(
          { ...req, artifact: corpus.slice(0, 18), command: 'publish' },
          writerPorts,
        ),
      ).rejects.toThrow();
      expect(
        await runAnishaKnowledgeCommand({ ...req, command: 'publish' }, writerPorts),
      ).toMatchObject({
        result: 'PUBLISHED_INACTIVE',
        documents: 20,
        vendorActiveRevisionAfter: null,
        riyaActiveRevisionAfter: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      });
      expect(
        await runAnishaKnowledgeCommand({ ...req, command: 'verify' }, readerPorts),
      ).toMatchObject({ result: 'VERIFIED', documents: 20 });
      const evaluation = await runAnishaKnowledgeCommand(
        { ...req, command: 'evaluate' },
        readerPorts,
      );
      const evidence = evaluation.output;
      const review = {
        schemaVersion: 1,
        decision: 'ACCEPT',
        reviewerRef: 'fixture://reviewer',
        reviewRef: 'fixture://synthetic-review',
        sourceHeadSha: req.sourceHeadSha,
        knowledgeRevision: a.knowledgeRevision,
        corpusSha256: a.corpusSha256,
        evaluationSha256: vendorSha(JSON.stringify(evidence)),
        reviewedAt: vendorNow(),
      };
      const sealed = await runAnishaKnowledgeCommand(
        { ...req, command: 'seal', evidence, review },
        readerPorts,
      );
      const request = {
        ...req,
        command: 'activate' as const,
        evidence,
        review,
        seal: sealed.output,
        expectedPrior: null,
      };
      await expect(
        runAnishaKnowledgeCommand({ ...request, seal: {} }, writerPorts),
      ).rejects.toThrow('vendor-knowledge-seal-refused');
      await expect(runAnishaKnowledgeCommand(request, readerPorts)).rejects.toThrow(
        'vendor-knowledge-role-refused',
      );
      expect(await runAnishaKnowledgeCommand(request, writerPorts)).toMatchObject({
        result: 'ACTIVATED',
        vendorActiveRevisionAfter: a.knowledgeRevision,
        riyaActiveRevisionBefore: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
        riyaActiveRevisionAfter: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
        workerStarted: false,
      });
      await expect(runAnishaKnowledgeCommand(request, writerPorts)).rejects.toThrow(
        'vendor-knowledge-activation-precondition-refused',
      );
      const snapshot = await readVendorLane(runtime);
      expect(snapshot.records).toHaveLength(20);
      for (const record of corpus) {
        const sep = record.text.indexOf('\n');
        expect(findExactVendorFaq(snapshot.records, record.text.slice(0, sep))).toEqual({
          text: record.text.slice(sep + 1),
          citations: [record.id],
        });
      }
      expect(findExactVendorFaq(snapshot.records, 'unapproved text')).toBeNull();
      expect(prepareAcceptedVendorFaq(corpus, a, req.sourceHeadSha, vendorNow()).records).toEqual(
        snapshot.records,
      );
      expect(await runRiyaKnowledgeCommand({ ...common, command: 'verify' }, reader)).toMatchObject(
        {
          activeRevisionAfter: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
          documents: 11,
        },
      );
      expect(reader.createEmbedding).not.toHaveBeenCalled();
    },
    60_000,
  );
});

describe('Release B held-to-armed production worker regression', () => {
  it('runs actual production composition with Riya HYBRID, no vendor support and only migrations through 0020', async () => {
    // This suite is guarded before any connection by requireTestDatabaseUrl. All
    // credential values, provider evidence and review records here are test-only.
    await admin.query('DROP SCHEMA IF EXISTS qf_jarvis CASCADE');
    const adminConfig = createDatabaseConfig({
      connectionString: databaseUrl,
      maxConnections: 1,
      applicationName: 'qf-armed-worker-test-admin',
      tls: { mode: 'disabled' },
    });
    await migrateWithPreflight(admin, adminConfig, defaultMigrationsDirectory(), {
      throughVersion: 20,
    });
    expect(
      (
        await admin.query<{ version: number }>(
          'SELECT version FROM qf_jarvis.schema_migration ORDER BY version DESC LIMIT 1',
        )
      ).rows,
    ).toEqual([{ version: 20 }]);
    expect(
      (
        await admin.query(
          "SELECT attname FROM pg_catalog.pg_attribute WHERE attrelid='qf_jarvis.quickfurno_turn_spool'::regclass AND attname IN ('support_vendor_id','support_channel','support_deadline_at') AND NOT attisdropped",
        )
      ).rows,
    ).toEqual([]);
    const fixture = await createRiyaModelReleaseTestFixture();
    const writer = ports(ingestor);
    const request = {
      sourceHeadSha: fixture.acceptance.sourceHeadSha,
      schemaChecksum,
      artifact: fixture.corpus,
      acceptance: fixture.acceptance,
    };
    await runRiyaKnowledgeCommand({ ...request, command: 'publish' }, writer);
    await runRiyaKnowledgeCommand(
      { ...request, command: 'activate', modelSeal: fixture.seal, expectedActiveRevision: 'NONE' },
      writer,
    );
    const root = mkdtempSync(join(tmpdir(), 'qf-armed-worker-'));
    const marker = join(root, 'DISABLE_MODEL');
    const snapshotFile = join(root, 'worker.json');
    const credential = join(root, 'fixture.key');
    writeFileSync(marker, '');
    writeFileSync(credential, 'synthetic-openai-test-credential-not-real', { mode: 0o600 });
    const roleUrl = new URL(databaseUrl);
    roleUrl.username = 'qf_jarvis_runtime';
    roleUrl.password = testRolePassword;
    const { privateKey } = generateKeyPairSync('ed25519');
    const patch = createRiyaHybridWorkerPatch(fixture.acceptance.sourceHeadSha, fixture.corpus);
    const config: QuickFurnoWhatsAppProductionWorkerConfig = {
      schemaVersion: 1,
      environment: 'production',
      serviceId: 'qf-jarvis.whatsapp-worker',
      revision: fixture.acceptance.sourceHeadSha,
      deploymentMode: 'MULTI_REPLICA',
      agentLanes: ['RIYA', 'ANISHA'],
      anishaCoreContextMode: 'DISABLED',
      anishaMemoryPurgeMode: 'DISABLED',
      anishaMemory: { mode: 'DISABLED' },
      modelProvider: {
        mode: 'OPENAI_LUNA_SOL',
        seal: fixture.seal,
        credentialReference: 'fixture.openai',
        credentialFile: credential,
      },
      database: createDatabaseConfig({
        connectionString: roleUrl.toString(),
        maxConnections: 2,
        applicationName: 'qf-armed-worker-test-runtime',
        tls: { mode: 'disabled' },
      }),
      quickfurno: {
        baseUrl: 'https://core.example.invalid/',
        keyId: 'fixture-signing',
        privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        timeoutMs: 1000,
      },
      aosShadow: { mode: 'DISABLED' },
      decisionIntelligence: { mode: 'DISABLED' },
      knowledge: {
        ...patch.knowledge,
        embedding: {
          ...patch.knowledge.embedding,
          bearerToken: 'synthetic-embedding-test-not-real',
        },
      },
      concurrency: {
        globalMaxConcurrentTurns: 2,
        maxConcurrentByAgent: { RIYA: 1, ANISHA: 1, AAROHI: 1 },
        modelGateway: { maxConcurrent: 2, maxQueue: 2 },
      },
      turnStore: { mode: 'POSTGRES' },
      killSwitchFile: marker,
      operationalSnapshotFile: snapshotFile,
      runtimeId: 'qfj.whatsapp.production.test',
      policyRevision: 'policy.quickfurno.production.v1',
      idlePollMs: 50,
      staleProcessingMs: 300000,
    };
    const controller = new AbortController();
    let worker: Awaited<ReturnType<typeof createQuickFurnoWhatsAppProductionWorker>> | undefined;
    let run: Promise<void> | undefined;
    try {
      worker = await createQuickFurnoWhatsAppProductionWorker(config);
      expect(worker.verifiedApprovalCount).toBe(6);
      expect(JSON.parse(readFileSync(snapshotFile, 'utf8'))).toMatchObject({
        state: 'DISABLED',
        spool: { pending: 0, failed: 0 },
      });
      let settled = false;
      let refusal: unknown;
      run = worker.run(controller.signal).then(
        () => {
          settled = true;
        },
        (error: unknown) => {
          settled = true;
          refusal = error;
        },
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(settled).toBe(false);
      unlinkSync(marker);
      // Repeated actual scheduler polls, not just a held startup or a mocked claim.
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (refusal !== undefined)
        throw refusal instanceof Error ? refusal : new Error('armed-worker-refused');
      expect(settled).toBe(false);
      expect(await worker.processOne()).toBe('idle');
      expect(
        (
          await runtime.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM qf_jarvis.quickfurno_turn_spool',
          )
        ).rows,
      ).toEqual([{ n: 0 }]);
    } finally {
      controller.abort();
      await run;
      await worker?.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);
});
