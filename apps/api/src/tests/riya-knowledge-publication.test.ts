import { readFileSync } from 'node:fs';

import type { DatabasePool } from '@qf-jarvis/event-backbone';
import type { EmbeddedKnowledgeBatch } from '@qf-jarvis/knowledge-index';
import type { PostgresKnowledgeIndexWriter } from '@qf-jarvis/postgres-knowledge-index';
import { describe, expect, it, vi } from 'vitest';

import {
  RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import {
  runRiyaKnowledgeCommand,
  type RiyaKnowledgeRequest,
} from '../riya-release/knowledge-runner.js';
import { expectedRiyaKnowledgeRows } from '../riya-release/knowledge-state.js';
import { createRiyaModelReleaseTestFixture } from './fixtures/riya-model-release-fixture.js';

const head = 'a'.repeat(40);
const checksum = 'c'.repeat(64);
const approvedAt = '2026-12-08T08:00:00.000Z';
const now = '2026-12-08T08:30:00.000Z';
const artifact: unknown = JSON.parse(
  readFileSync(
    new URL('../../../../docs/operations/riya-owner-knowledge-v1.json', import.meta.url),
    'utf8',
  ),
);
// Synthetic fixtures, never owner decisions or production evidence.
const acceptance = {
  schemaVersion: 1,
  decision: 'ACCEPT',
  ownerRef: 'owner.quickfurno',
  acceptedAt: approvedAt,
  knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
  corpusSha256: RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  sourceHeadSha: head,
  reviewRef: 'test.fixture.only',
};
const request: RiyaKnowledgeRequest = {
  command: 'publish',
  sourceHeadSha: head,
  schemaChecksum: checksum,
  artifact,
  acceptance,
};
function harness() {
  const state = {
    role: 'qf_jarvis_knowledge_ingestor',
    checksum,
    dimension: 1536,
    metadata: false,
    model: 'text-embedding-3-small',
    active: 'knowledge.previous' as string | null,
    release: null as null | {
      release_state: string;
      document_count: number;
      embedding_model_ref: string;
    },
    members: [] as Record<string, unknown>[],
    documents: [] as Record<string, unknown>[],
    held: true,
    privileges: true,
    superuser: false,
    bypassRls: false,
    vectorVisible: true,
  };
  const query = vi.fn((sql: string) => {
    let rows: unknown[];
    if (/^BEGIN|^COMMIT|^ROLLBACK/u.test(sql)) rows = [];
    else if (sql.includes('AS role'))
      rows = [{ role: state.role, superuser: state.superuser, bypass_rls: state.bypassRls }];
    else if (sql.includes('has_table_privilege'))
      rows = [{ schema_usage: state.privileges, privileges_ok: state.privileges }];
    else if (sql.includes('schema_migration'))
      rows = [
        { version: 1, filename: '0001_hybrid_knowledge_index.sql', checksum: state.checksum },
      ];
    else if (sql.includes('pg_catalog.pg_attribute'))
      rows = [{ dimension: state.dimension, type_name: 'vector' }];
    else if (sql.includes('NULL::vector')) {
      if (!state.vectorVisible) return Promise.reject(new Error('fixture-vector-not-visible'));
      rows = [];
    } else if (sql.includes('index_metadata'))
      rows = state.metadata
        ? [{ embedding_dimension: 1536, embedding_model_ref: state.model }]
        : [];
    else if (sql.includes('active_release'))
      rows = state.active === null ? [] : [{ revision: state.active }];
    else if (sql.includes('knowledge_release'))
      rows = state.release === null ? [] : [state.release];
    else if (sql.includes('release_document')) rows = state.members;
    else if (sql.includes('document_version')) rows = state.documents;
    else throw new Error('unhandled-fixture-query');
    return Promise.resolve({ rows });
  });
  const releaseClient = vi.fn();
  const pool = {
    connect: vi.fn(() => Promise.resolve({ query, release: releaseClient })),
  } as unknown as DatabasePool;
  const stage = vi.fn((batch: EmbeddedKnowledgeBatch) => {
    expect(batch.source.documents).toHaveLength(11);
    expect(batch.chunks).toHaveLength(11);
    for (const item of batch.chunks) {
      expect(item.embedding).toHaveLength(1536);
      expect(item.chunk.record.permissions).toEqual({
        tenantScope: 'quickfurno',
        allowedAgentScopes: ['CLIENT'],
        allowedPurposes: ['CLIENT_RESPONSE'],
      });
    }
    state.documents = [...expectedRiyaKnowledgeRows(artifact, approvedAt)];
    return Promise.resolve({ documentsStaged: 11, chunksStaged: 11 });
  });
  const activate = vi.fn((revision: string) => {
    state.active = revision;
    return Promise.resolve();
  });
  const writer: PostgresKnowledgeIndexWriter = {
    embeddingCache: {
      read() {
        return Promise.resolve(
          new Map(
            state.documents.map((row) => [
              String(row['chunk_content_digest']),
              Array<number>(1536).fill(0.01),
            ]),
          ),
        );
      },
    },
    beginRelease() {
      state.metadata = true;
      state.release ??= {
        release_state: 'STAGING',
        document_count: 0,
        embedding_model_ref: state.model,
      };
      return Promise.resolve();
    },
    stage,
    addReleaseDocuments(_revision, refs) {
      state.members = refs.map((ref) => ({ knowledge_id: ref.knowledgeId, version: ref.version }));
      return Promise.resolve();
    },
    sealRelease(revision) {
      state.release = {
        release_state: 'SEALED',
        document_count: state.members.length,
        embedding_model_ref: state.model,
      };
      return Promise.resolve({ revision, documentCount: state.members.length });
    },
    activateRelease: activate,
    stageAndPublish() {
      throw new Error('combined-publish-must-not-run');
    },
  };
  const embed = vi.fn((texts: readonly string[]) =>
    Promise.resolve(texts.map(() => Array<number>(1536).fill(0.01))),
  );
  const createEmbedding = vi.fn(() => ({
    modelRef: state.model,
    dimension: 1536,
    executionClass: 'HOSTED' as const,
    embed,
  }));
  const createWriter = vi.fn(() => writer);
  const assertWorkerHold = vi.fn(() => {
    if (!state.held) throw new Error('hold-absent');
  });
  const ports = { pool, assertWorkerHold, createEmbedding, createWriter, now: () => now };
  const setSealed = () => {
    state.metadata = true;
    state.documents = [...expectedRiyaKnowledgeRows(artifact, approvedAt)];
    state.members = state.documents.map((row) => ({
      knowledge_id: row['knowledge_id'],
      version: 1,
    }));
    state.release = {
      release_state: 'SEALED',
      document_count: 11,
      embedding_model_ref: state.model,
    };
  };
  return { state, query, releaseClient, stage, activate, embed, ports, setSealed };
}

describe('Riya knowledge operator commands, offline injected ports only', () => {
  it('preflights an empty index read-only without corpus, acceptance or embedding credential', async () => {
    const h = harness();
    h.state.role = 'qf_jarvis_runtime';
    h.state.active = null;
    const receipt = await runRiyaKnowledgeCommand(
      { command: 'preflight', sourceHeadSha: head, schemaChecksum: checksum },
      h.ports,
    );
    expect(receipt).toMatchObject({
      result: 'PREFLIGHT_OK',
      releaseState: 'ABSENT',
      databaseRole: 'qf_jarvis_runtime',
      workerStarted: false,
    });
    expect(h.ports.createEmbedding).not.toHaveBeenCalled();
    expect(h.ports.createWriter).not.toHaveBeenCalled();
    expect(h.ports.assertWorkerHold).not.toHaveBeenCalled();
    expect(h.query.mock.calls[0]?.[0]).toBe('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    expect(
      h.query.mock.calls.some(([sql]) =>
        /^(?:INSERT|UPDATE|DELETE|CREATE|ALTER|SET ROLE)\b/u.test(sql),
      ),
    ).toBe(false);
    expect(h.releaseClient).toHaveBeenCalledOnce();
  });

  it.each(['qf_jarvis_runtime', 'qf_jarvis_knowledge_ingestor'])(
    'refuses an inaccessible vector cast/operator as %s before embeddings or writes',
    async (role) => {
      const h = harness();
      h.state.role = role;
      h.state.vectorVisible = false;
      await expect(
        runRiyaKnowledgeCommand(
          { command: 'preflight', sourceHeadSha: head, schemaChecksum: checksum },
          h.ports,
        ),
      ).rejects.toThrow('knowledge-vector-resolution-refused');
      expect(h.ports.createEmbedding).not.toHaveBeenCalled();
      expect(h.ports.createWriter).not.toHaveBeenCalled();
      expect(h.query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
      expect(h.releaseClient).toHaveBeenCalledOnce();
    },
  );

  it('uses real ingestion and streaming publication for the exact eleven, leaving the old pointer intact', async () => {
    const h = harness();
    const receipt = await runRiyaKnowledgeCommand(request, h.ports);
    expect(receipt).toMatchObject({
      result: 'PUBLISHED_INACTIVE',
      documents: 11,
      chunks: 11,
      acceptedAt: approvedAt,
      activeRevisionBefore: 'knowledge.previous',
      activeRevisionAfter: 'knowledge.previous',
      workerHoldRequired: true,
    });
    expect(h.embed).toHaveBeenCalledOnce();
    expect(h.embed.mock.calls[0]?.[0]).toHaveLength(11);
    expect(h.stage).toHaveBeenCalledOnce();
    expect(h.activate).not.toHaveBeenCalled();
    expect(receipt.acceptanceSha256).toMatch(/^[0-9a-f]{64}$/u);
  });

  it.each([
    undefined,
    { ...acceptance, decision: 'REVIEW_REQUIRED' },
    { ...acceptance, sourceHeadSha: 'b'.repeat(40) },
    { ...acceptance, corpusSha256: 'd'.repeat(64) },
    { ...acceptance, acceptedAt: '2026-12-09T08:00:00.000Z' },
  ])('refuses invalid acceptance before database/provider effects (%j)', async (invalid) => {
    const h = harness();
    await expect(
      runRiyaKnowledgeCommand({ ...request, acceptance: invalid }, h.ports),
    ).rejects.toThrow('knowledge-acceptance-invalid');
    expect(h.query).not.toHaveBeenCalled();
    expect(h.ports.createEmbedding).not.toHaveBeenCalled();
    expect(h.ports.createWriter).not.toHaveBeenCalled();
  });

  it('rejects altered corpus bytes before database or provider effects', async () => {
    const h = harness();
    await expect(runRiyaKnowledgeCommand({ ...request, artifact: [] }, h.ports)).rejects.toThrow();
    expect(h.query).not.toHaveBeenCalled();
    expect(h.ports.createEmbedding).not.toHaveBeenCalled();
  });

  it.each([
    'role',
    'checksum',
    'dimension',
    'model',
    'privileges',
    'superuser',
    'bypassRls',
  ] as const)(
    'fails %s preflight before constructing a writer or acquiring embedding credentials',
    async (field) => {
      const h = harness();
      if (field === 'role') h.state.role = 'qf_jarvis_runtime';
      if (field === 'checksum') h.state.checksum = 'd'.repeat(64);
      if (field === 'dimension') h.state.dimension = 768;
      if (field === 'privileges') h.state.privileges = false;
      if (field === 'superuser') h.state.superuser = true;
      if (field === 'bypassRls') h.state.bypassRls = true;
      if (field === 'model') {
        h.state.metadata = true;
        h.state.model = 'another-model';
      }
      await expect(runRiyaKnowledgeCommand(request, h.ports)).rejects.toThrow();
      expect(h.ports.createWriter).not.toHaveBeenCalled();
      expect(h.ports.createEmbedding).not.toHaveBeenCalled();
      expect(h.query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
      expect(h.releaseClient).toHaveBeenCalledOnce();
    },
  );

  it('requires a worker hold before database access and again after an embedding request', async () => {
    const missing = harness();
    missing.state.held = false;
    await expect(runRiyaKnowledgeCommand(request, missing.ports)).rejects.toThrow('hold-absent');
    expect(missing.query).not.toHaveBeenCalled();
    const removed = harness();
    removed.embed.mockImplementation((texts) => {
      removed.state.held = false;
      return Promise.resolve(texts.map(() => Array<number>(1536).fill(0.01)));
    });
    await expect(runRiyaKnowledgeCommand(request, removed.ports)).rejects.toThrow('hold-absent');
    expect(removed.stage).not.toHaveBeenCalled();
    expect(removed.activate).not.toHaveBeenCalled();
    expect(removed.state.active).toBe('knowledge.previous');
  });

  it.each([null, RIYA_OWNER_KNOWLEDGE_V1_REVISION])(
    'verifies an already sealed release and preserves activation (%s) without embedding or any writer',
    async (active) => {
      const h = harness();
      h.setSealed();
      h.state.active = active;
      const receipt = await runRiyaKnowledgeCommand(request, h.ports);
      expect(receipt).toMatchObject({
        result: 'ALREADY_SEALED',
        activeRevisionBefore: active,
        activeRevisionAfter: active,
        documents: 11,
      });
      expect(h.ports.createEmbedding).not.toHaveBeenCalled();
      expect(h.ports.createWriter).not.toHaveBeenCalled();
    },
  );

  it('resumes a valid staging subset with the original approval timestamp and reuses cached vectors', async () => {
    const h = harness();
    h.setSealed();
    if (h.state.release === null) throw new Error('fixture');
    h.state.release.release_state = 'STAGING';
    h.state.release.document_count = 0;
    h.state.documents = h.state.documents.slice(0, 3);
    h.state.members = h.state.members.slice(0, 3);
    const receipt = await runRiyaKnowledgeCommand(request, h.ports);
    expect(receipt.result).toBe('PUBLISHED_INACTIVE');
    expect(h.embed.mock.calls[0]?.[0]).toHaveLength(8);
    expect(h.activate).not.toHaveBeenCalled();
  });

  it('refuses staging records with changed approval governance before further embedding', async () => {
    const h = harness();
    h.setSealed();
    if (h.state.release === null) throw new Error('fixture');
    h.state.release.release_state = 'STAGING';
    h.state.documents = [...expectedRiyaKnowledgeRows(artifact, '2026-12-08T08:01:00.000Z')];
    await expect(runRiyaKnowledgeCommand(request, h.ports)).rejects.toThrow(
      'knowledge-document-mismatch',
    );
    expect(h.ports.createEmbedding).not.toHaveBeenCalled();
  });

  it.each(['membership', 'text', 'scope', 'model', 'missing', 'extra-chunk'] as const)(
    'read-only verify refuses %s corruption',
    async (corruption) => {
      const h = harness();
      h.setSealed();
      const first = h.state.documents[0];
      if (first === undefined) throw new Error('fixture');
      if (corruption === 'membership')
        h.state.members[0] = { knowledge_id: 'foreign.document', version: 1 };
      if (corruption === 'text') first['chunk_content'] = 'unapproved replacement';
      if (corruption === 'scope') first['allowed_agent_scopes'] = ['CLIENT', 'VENDOR'];
      if (corruption === 'model') first['chunk_model'] = 'other-model';
      if (corruption === 'missing') h.state.documents.pop();
      if (corruption === 'extra-chunk')
        h.state.documents.push({ ...first, chunk_id: 'extra.chunk' });
      await expect(
        runRiyaKnowledgeCommand(
          { command: 'verify', sourceHeadSha: head, schemaChecksum: checksum, artifact },
          h.ports,
        ),
      ).rejects.toThrow();
      expect(h.ports.createEmbedding).not.toHaveBeenCalled();
      expect(h.ports.createWriter).not.toHaveBeenCalled();
    },
  );

  it('read-only verify proves the eleven records without an owner acceptance file', async () => {
    const h = harness();
    h.setSealed();
    h.state.role = 'qf_jarvis_runtime';
    const receipt = await runRiyaKnowledgeCommand(
      { command: 'verify', sourceHeadSha: head, schemaChecksum: checksum, artifact },
      h.ports,
    );
    expect(receipt).toMatchObject({
      result: 'VERIFIED',
      acceptedAt: approvedAt,
      acceptanceSha256: null,
      documents: 11,
      chunks: 11,
    });
    expect(h.ports.createEmbedding).not.toHaveBeenCalled();
    expect(h.ports.createWriter).not.toHaveBeenCalled();
  });

  it('activates only separately, with matching seal, owner acceptance and the exact previous pointer', async () => {
    const fixture = await createRiyaModelReleaseTestFixture(head);
    const h = harness();
    h.setSealed();
    h.state.active = null;
    const receipt = await runRiyaKnowledgeCommand(
      { ...request, command: 'activate', modelSeal: fixture.seal, expectedActiveRevision: 'NONE' },
      h.ports,
    );
    expect(receipt).toMatchObject({
      result: 'ACTIVATED',
      activeRevisionBefore: null,
      activeRevisionAfter: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      workerStarted: false,
    });
    expect(h.activate).toHaveBeenCalledExactlyOnceWith(RIYA_OWNER_KNOWLEDGE_V1_REVISION);
    expect(h.ports.createEmbedding).not.toHaveBeenCalled();
  });

  it('refuses an activation with a changed pointer before constructing a writer', async () => {
    const fixture = await createRiyaModelReleaseTestFixture(head);
    const h = harness();
    h.setSealed();
    await expect(
      runRiyaKnowledgeCommand(
        {
          ...request,
          command: 'activate',
          modelSeal: fixture.seal,
          expectedActiveRevision: 'NONE',
        },
        h.ports,
      ),
    ).rejects.toThrow('knowledge-active-revision-precondition-failed');
    expect(h.ports.createWriter).not.toHaveBeenCalled();
  });

  it.each([undefined, {}, { sourceHeadSha: head }])(
    'refuses missing/invalid model seal before database effects (%j)',
    async (modelSeal) => {
      const h = harness();
      await expect(
        runRiyaKnowledgeCommand(
          { ...request, command: 'activate', modelSeal, expectedActiveRevision: 'NONE' },
          h.ports,
        ),
      ).rejects.toThrow('knowledge-model-seal-refused');
      expect(h.query).not.toHaveBeenCalled();
    },
  );
});
