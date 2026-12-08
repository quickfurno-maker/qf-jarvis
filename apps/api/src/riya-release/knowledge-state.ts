import { createHash } from 'node:crypto';

import type { DatabasePool } from '@qf-jarvis/event-backbone';
import {
  prepareKnowledgeBatch,
  type KnowledgeGovernanceEnvelope,
} from '@qf-jarvis/knowledge-ingestion';

import {
  createRiyaOwnerKnowledgeV1,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import {
  knowledgeFailure,
  RIYA_KNOWLEDGE_DIMENSION,
  RIYA_KNOWLEDGE_EMBEDDING_MODEL,
  RIYA_KNOWLEDGE_MIGRATION_FILE,
} from './knowledge-contract.js';

export interface RiyaKnowledgeSnapshot {
  readonly role: 'qf_jarvis_runtime' | 'qf_jarvis_knowledge_ingestor';
  readonly schemaChecksum: string;
  readonly activeRevision: string | null;
  readonly metadataPresent: boolean;
  readonly release: {
    readonly state: 'STAGING' | 'SEALED';
    readonly documentCount: number;
  } | null;
  readonly members: readonly Record<string, unknown>[];
  readonly documents: readonly Record<string, unknown>[];
}

/** A consistent, bounded, read-only snapshot. No schema creation or role switching. */
export async function readRiyaKnowledgeSnapshot(
  pool: DatabasePool,
  expectedSchemaChecksum: string,
  requireIngestor: boolean,
  documentIds: readonly string[],
): Promise<RiyaKnowledgeSnapshot> {
  if (!/^[0-9a-f]{64}$/u.test(expectedSchemaChecksum))
    knowledgeFailure('knowledge-schema-checksum-invalid');
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const roles = await client.query<{ role: string; superuser: boolean; bypass_rls: boolean }>(
      'SELECT current_user AS role, rolsuper AS superuser, rolbypassrls AS bypass_rls FROM pg_catalog.pg_roles WHERE rolname=current_user',
    );
    const role = roles.rows[0]?.role;
    if (
      roles.rows.length !== 1 ||
      roles.rows[0]?.superuser !== false ||
      roles.rows[0].bypass_rls ||
      (role !== 'qf_jarvis_knowledge_ingestor' && (requireIngestor || role !== 'qf_jarvis_runtime'))
    )
      knowledgeFailure('knowledge-database-role-refused');
    const migrations = await client.query<{ version: number; filename: string; checksum: string }>(
      'SELECT version, filename, checksum FROM qf_jarvis_knowledge.schema_migration ORDER BY version LIMIT 2',
    );
    const migration = migrations.rows[0];
    if (
      migrations.rows.length !== 1 ||
      migration?.version !== 1 ||
      migration.filename !== RIYA_KNOWLEDGE_MIGRATION_FILE ||
      migration.checksum !== expectedSchemaChecksum
    )
      knowledgeFailure('knowledge-schema-checksum-mismatch');
    const privileges = await client.query<{ schema_usage: boolean; privileges_ok: boolean }>(
      [
        "SELECT has_schema_privilege(current_user,'qf_jarvis_knowledge','USAGE') AS schema_usage,",
        'bool_and(has_table_privilege(current_user, relation, privilege)) AS privileges_ok FROM (VALUES',
        "('qf_jarvis_knowledge.schema_migration','SELECT',false),",
        "('qf_jarvis_knowledge.index_metadata','SELECT',false),",
        "('qf_jarvis_knowledge.document_version','SELECT',false),",
        "('qf_jarvis_knowledge.chunk','SELECT',false),",
        "('qf_jarvis_knowledge.release_document','SELECT',false),",
        "('qf_jarvis_knowledge.knowledge_release','SELECT',false),",
        "('qf_jarvis_knowledge.active_release','SELECT',false),",
        "('qf_jarvis_knowledge.index_metadata','INSERT',true),",
        "('qf_jarvis_knowledge.document_version','INSERT',true),",
        "('qf_jarvis_knowledge.chunk','INSERT',true),",
        "('qf_jarvis_knowledge.release_document','INSERT',true),",
        "('qf_jarvis_knowledge.knowledge_release','INSERT',true),",
        "('qf_jarvis_knowledge.knowledge_release','UPDATE',true),",
        "('qf_jarvis_knowledge.active_release','INSERT',true),",
        "('qf_jarvis_knowledge.active_release','UPDATE',true)",
        ') AS required(relation,privilege,writer_only) WHERE NOT writer_only OR $1::boolean',
      ].join(' '),
      [role === 'qf_jarvis_knowledge_ingestor'],
    );
    if (
      privileges.rows.length !== 1 ||
      privileges.rows[0]?.schema_usage !== true ||
      !privileges.rows[0].privileges_ok
    ) {
      knowledgeFailure('knowledge-database-privileges-refused');
    }
    const dimensions = await client.query<{ dimension: number; type_name: string }>(
      "SELECT a.atttypmod AS dimension, t.typname AS type_name FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid=a.atttypid WHERE a.attrelid='qf_jarvis_knowledge.chunk'::regclass AND a.attname='embedding' AND NOT a.attisdropped",
    );
    if (
      dimensions.rows.length !== 1 ||
      dimensions.rows[0]?.dimension !== RIYA_KNOWLEDGE_DIMENSION ||
      dimensions.rows[0].type_name !== 'vector'
    )
      knowledgeFailure('knowledge-embedding-dimension-mismatch');
    // Match the serving store's unqualified vector cast/operator without reading any corpus row.
    // Migration SET LOCAL search_path does not guarantee visibility in this role's later sessions.
    try {
      await client.query(
        'SELECT (c.embedding <=> NULL::vector)::float8 AS cosine_distance FROM qf_jarvis_knowledge.chunk c LIMIT 0',
      );
    } catch {
      knowledgeFailure('knowledge-vector-resolution-refused');
    }
    const metadata = await client.query<{
      embedding_dimension: number;
      embedding_model_ref: string;
    }>(
      'SELECT embedding_dimension, embedding_model_ref FROM qf_jarvis_knowledge.index_metadata WHERE singleton=true LIMIT 2',
    );
    if (
      metadata.rows.length > 1 ||
      (metadata.rows.length === 1 &&
        (metadata.rows[0]?.embedding_dimension !== RIYA_KNOWLEDGE_DIMENSION ||
          metadata.rows[0].embedding_model_ref !== RIYA_KNOWLEDGE_EMBEDDING_MODEL))
    )
      knowledgeFailure('knowledge-embedding-model-mismatch');
    const active = await client.query<{ revision: string }>(
      'SELECT revision FROM qf_jarvis_knowledge.active_release WHERE singleton=true LIMIT 2',
    );
    if (active.rows.length > 1) knowledgeFailure('knowledge-active-revision-invalid');
    const releases = await client.query<{
      release_state: string;
      document_count: number;
      embedding_model_ref: string;
    }>(
      'SELECT release_state, document_count, embedding_model_ref FROM qf_jarvis_knowledge.knowledge_release WHERE revision=$1 LIMIT 2',
      [RIYA_OWNER_KNOWLEDGE_V1_REVISION],
    );
    const release = releases.rows[0];
    if (
      releases.rows.length > 1 ||
      (release !== undefined &&
        (metadata.rows.length !== 1 ||
          release.embedding_model_ref !== RIYA_KNOWLEDGE_EMBEDDING_MODEL ||
          !['STAGING', 'SEALED'].includes(release.release_state) ||
          !Number.isSafeInteger(release.document_count) ||
          release.document_count < 0))
    )
      knowledgeFailure('knowledge-release-invalid');
    const members = await client.query<Record<string, unknown>>(
      'SELECT knowledge_id, version FROM qf_jarvis_knowledge.release_document WHERE revision=$1 ORDER BY knowledge_id LIMIT 12',
      [RIYA_OWNER_KNOWLEDGE_V1_REVISION],
    );
    const documents =
      documentIds.length === 0
        ? []
        : (
            await client.query<Record<string, unknown>>(
              [
                'SELECT d.*, c.chunk_id, c.chunk_index, c.heading_path, c.source_start, c.source_end,',
                'c.content AS chunk_content, c.content_digest AS chunk_content_digest, c.embedding_model_ref AS chunk_model',
                'FROM qf_jarvis_knowledge.document_version d LEFT JOIN qf_jarvis_knowledge.chunk c',
                'ON c.knowledge_id=d.knowledge_id AND c.version=d.version',
                'WHERE d.knowledge_id=ANY($1::text[]) AND d.version=1 ORDER BY d.knowledge_id,c.chunk_index LIMIT 12',
              ].join(' '),
              [[...documentIds]],
            )
          ).rows;
    await client.query('COMMIT');
    return {
      role: role,
      schemaChecksum: expectedSchemaChecksum,
      activeRevision: active.rows[0]?.revision ?? null,
      metadataPresent: metadata.rows.length === 1,
      release:
        release === undefined
          ? null
          : {
              state: release.release_state as 'STAGING' | 'SEALED',
              documentCount: release.document_count,
            },
      members: members.rows,
      documents,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function iso(value: unknown): string | null {
  if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value.toISOString() : null;
  if (typeof value === 'string' && Number.isFinite(Date.parse(value)))
    return new Date(value).toISOString();
  return null;
}
function governanceDigest(g: KnowledgeGovernanceEnvelope): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        g.knowledgeId,
        g.version,
        g.topic,
        g.sourceType,
        g.authorityTier,
        g.contentFormat,
        g.sourceRef,
        g.sourceRevision,
        g.owner,
        g.approvedBy ?? null,
        g.approvedAt ?? null,
        g.effectiveFrom,
        g.expiresAt ?? null,
        g.classification,
        g.lifecycleState,
        g.permissions.tenantScope,
        [...g.permissions.allowedAgentScopes],
        [...g.permissions.allowedPurposes],
        g.supersededBy?.knowledgeId ?? null,
        g.supersededBy?.version ?? null,
        g.subjectRef ?? null,
      ]),
      'utf8',
    )
    .digest('hex');
}

/** Derive the complete expected persisted projection from the real ingestion pipeline. */
export function expectedRiyaKnowledgeRows(
  artifact: unknown,
  approvedAt: string,
): readonly Record<string, unknown>[] {
  const batch = prepareKnowledgeBatch(createRiyaOwnerKnowledgeV1(approvedAt, artifact));
  if (
    batch.documents.length !== 11 ||
    batch.chunks.length !== 11 ||
    batch.duplicateSourceVersions !== 0
  ) {
    knowledgeFailure('knowledge-corpus-shape-invalid');
  }
  return batch.documents.map((document) => {
    const g = document.governance;
    const chunks = batch.chunks.filter(
      (chunk) => chunk.parentKnowledgeId === g.knowledgeId && chunk.parentVersion === g.version,
    );
    const chunk = chunks[0];
    if (chunks.length !== 1 || chunk === undefined)
      knowledgeFailure('knowledge-corpus-shape-invalid');
    return {
      knowledge_id: g.knowledgeId,
      version: g.version,
      topic: g.topic,
      source_layer: document.sourceLayer,
      source_type: g.sourceType,
      authority_tier: g.authorityTier,
      content_format: g.contentFormat,
      content_digest: document.contentDigest,
      governance_digest: governanceDigest(g),
      source_ref: g.sourceRef,
      source_revision: g.sourceRevision,
      owner_ref: g.owner,
      approved_by: g.approvedBy,
      approved_at: g.approvedAt,
      effective_from: g.effectiveFrom,
      expires_at: g.expiresAt ?? null,
      classification: g.classification,
      lifecycle_state: g.lifecycleState,
      tenant_scope: g.permissions.tenantScope,
      allowed_agent_scopes: [...g.permissions.allowedAgentScopes],
      allowed_purposes: [...g.permissions.allowedPurposes],
      superseded_by_knowledge_id: null,
      superseded_by_version: null,
      subject_ref: null,
      chunk_count: 1,
      chunk_id: chunk.chunkId,
      chunk_index: chunk.chunkIndex,
      heading_path: [...chunk.headingPath],
      source_start: chunk.sourceStart,
      source_end: chunk.sourceEnd,
      chunk_content: chunk.record.content,
      chunk_content_digest: chunk.record.contentDigest,
      chunk_model: RIYA_KNOWLEDGE_EMBEDDING_MODEL,
    };
  });
}

/** STAGING may contain a verified subset; SEALED must contain the exact eleven, once each. */
export function verifyRiyaKnowledgeSnapshot(
  snapshot: RiyaKnowledgeSnapshot,
  artifact: unknown,
  approvedAt: string | undefined,
  requireSealed: boolean,
  now: string,
): { readonly documents: number; readonly chunks: number; readonly approvedAt: string | null } {
  const firstApprovedAt = snapshot.documents[0]?.['approved_at'];
  const acceptedAt = approvedAt ?? iso(firstApprovedAt) ?? undefined;
  if (acceptedAt === undefined) {
    if (
      requireSealed ||
      snapshot.members.length !== 0 ||
      snapshot.documents.length !== 0 ||
      snapshot.release?.state === 'SEALED'
    ) {
      knowledgeFailure('knowledge-release-incomplete');
    }
    return { documents: 0, chunks: 0, approvedAt: null };
  }
  if (!Number.isFinite(Date.parse(now)) || Date.parse(acceptedAt) > Date.parse(now)) {
    knowledgeFailure('knowledge-approval-time-invalid');
  }
  const expected = expectedRiyaKnowledgeRows(artifact, acceptedAt);
  const byId = new Map(expected.map((row) => [row['knowledge_id'], row]));
  const seenDocuments = new Set<unknown>();
  for (const actual of snapshot.documents) {
    const target = byId.get(actual['knowledge_id']);
    if (target === undefined || seenDocuments.has(actual['knowledge_id']))
      knowledgeFailure('knowledge-document-mismatch');
    seenDocuments.add(actual['knowledge_id']);
    for (const [key, expectedValue] of Object.entries(target)) {
      const actualValue = ['approved_at', 'effective_from', 'expires_at'].includes(key)
        ? iso(actual[key])
        : actual[key];
      if (JSON.stringify(actualValue) !== JSON.stringify(expectedValue))
        knowledgeFailure('knowledge-document-mismatch');
    }
  }
  const seenMembers = new Set<unknown>();
  for (const member of snapshot.members) {
    if (
      !byId.has(member['knowledge_id']) ||
      member['version'] !== 1 ||
      seenMembers.has(member['knowledge_id']) ||
      !seenDocuments.has(member['knowledge_id'])
    )
      knowledgeFailure('knowledge-release-membership-mismatch');
    seenMembers.add(member['knowledge_id']);
  }
  const sealed = snapshot.release?.state === 'SEALED';
  if (
    (requireSealed && !sealed) ||
    (sealed &&
      (!snapshot.metadataPresent ||
        snapshot.release.documentCount !== 11 ||
        seenMembers.size !== 11 ||
        seenDocuments.size !== 11)) ||
    (snapshot.release === null && seenMembers.size !== 0)
  )
    knowledgeFailure('knowledge-release-incomplete');
  return { documents: seenMembers.size, chunks: seenMembers.size, approvedAt: acceptedAt };
}
