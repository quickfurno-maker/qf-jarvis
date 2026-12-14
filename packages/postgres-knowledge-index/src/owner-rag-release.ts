import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export type OwnerRagAgent = 'ANISHA' | 'AAROHI';
export const OWNER_RAG_MODEL = 'text-embedding-3-small';
export const OWNER_RAG_SCOPE = Object.freeze({
  ANISHA: { scope: 'VENDOR', purpose: 'VENDOR_RESPONSE' },
  AAROHI: { scope: 'PROSPECT', purpose: 'PROSPECT_RESPONSE' },
} as const);
export interface OwnerRagRecord {
  readonly id: string;
  readonly text: string;
  readonly sourceRef: string;
}
export interface OwnerRagBinding {
  readonly agent: OwnerRagAgent;
  readonly revision: string;
  readonly sourceHeadSha: string;
  readonly corpusSha256: string;
  readonly acceptanceSha256: string;
  readonly approvedAt: string;
  readonly recordCount: number;
}
export interface OwnerRagPointer {
  readonly current: string | null;
  readonly previous: string | null;
  readonly qualitySha256: string | null;
  readonly previousQualitySha256: string | null;
}
export interface OwnerRagSnapshot {
  readonly pointer: OwnerRagPointer;
  readonly binding: OwnerRagBinding | null;
  readonly records: readonly OwnerRagRecord[];
  readonly releaseState: 'ABSENT' | 'STAGING' | 'SEALED';
}
export const ownerRagSha = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');
export function ownerRagCorpusSha(records: readonly OwnerRagRecord[]): string {
  return ownerRagSha(
    JSON.stringify(
      [...records]
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map(({ id, text, sourceRef }) => ({ id, text, sourceRef })),
    ),
  );
}
const hex = /^[0-9a-f]{64}$/u;
function fail(): never {
  throw new Error('owner-rag-release-refused');
}
export function ownerRagVersion(agent: OwnerRagAgent, revision: string): number {
  const pattern =
    /^knowledge\.quickfurno\.(anisha|aarohi)\.rag\.owner\.v([1-9][0-9]{0,5})\.[0-9]{8}$/u;
  const match = pattern.exec(revision);
  if (match?.[1] !== agent.toLowerCase() || match[2] === undefined) return fail();
  return Number(match[2]);
}
function validate(binding: OwnerRagBinding): void {
  ownerRagVersion(binding.agent, binding.revision);
  if (
    !/^[0-9a-f]{40}$/u.test(binding.sourceHeadSha) ||
    !hex.test(binding.corpusSha256) ||
    !hex.test(binding.acceptanceSha256) ||
    !Number.isInteger(binding.recordCount) ||
    binding.recordCount < 1 ||
    binding.recordCount > 100 ||
    !Number.isFinite(Date.parse(binding.approvedAt)) ||
    new Date(binding.approvedAt).toISOString() !== binding.approvedAt
  )
    fail();
}
async function role(client: PoolClient, write: boolean): Promise<void> {
  const result = await client.query<{ role: string; superuser: boolean; bypass: boolean }>(
    'SELECT current_user AS role,rolsuper AS superuser,rolbypassrls AS bypass FROM pg_catalog.pg_roles WHERE rolname=current_user',
  );
  const row = result.rows[0];
  if (
    result.rows.length !== 1 ||
    row === undefined ||
    row.superuser ||
    row.bypass ||
    (write
      ? row.role !== 'qf_jarvis_knowledge_ingestor'
      : !['qf_jarvis_knowledge_ingestor', 'qf_jarvis_runtime'].includes(row.role))
  )
    fail();
}
async function transaction<T>(
  pool: Pool,
  write: boolean,
  run: (client: PoolClient) => Promise<T>,
  requireWriteRole = write,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query(write ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await role(client, requireWriteRole);
    const value = await run(client);
    await client.query('COMMIT');
    return value;
  } catch {
    await client.query('ROLLBACK').catch(() => undefined);
    return fail();
  } finally {
    client.release();
  }
}
async function pointer(client: PoolClient, agent: OwnerRagAgent): Promise<OwnerRagPointer> {
  const result = await client.query<OwnerRagPointer>(
    'SELECT current_revision AS "current",previous_revision AS "previous",quality_sha256 AS "qualitySha256",previous_quality_sha256 AS "previousQualitySha256" FROM qf_jarvis_knowledge.owner_rag_pointer WHERE agent=$1',
    [agent],
  );
  return (
    result.rows[0] ?? {
      current: null,
      previous: null,
      qualitySha256: null,
      previousQualitySha256: null,
    }
  );
}
async function bindingFor(
  client: PoolClient,
  agent: OwnerRagAgent,
  revision: string,
): Promise<OwnerRagBinding | null> {
  ownerRagVersion(agent, revision);
  const result = await client.query<Omit<OwnerRagBinding, 'approvedAt'> & { approvedAt: Date }>(
    'SELECT agent,revision,source_sha AS "sourceHeadSha",corpus_sha256 AS "corpusSha256",acceptance_sha256 AS "acceptanceSha256",approved_at AS "approvedAt",record_count AS "recordCount" FROM qf_jarvis_knowledge.owner_rag_release WHERE agent=$1 AND revision=$2',
    [agent, revision],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  const binding = { ...row, approvedAt: row.approvedAt.toISOString() };
  validate(binding);
  return binding;
}
async function verifyRecords(
  client: PoolClient,
  binding: OwnerRagBinding,
): Promise<readonly OwnerRagRecord[]> {
  const version = ownerRagVersion(binding.agent, binding.revision);
  const rule = OWNER_RAG_SCOPE[binding.agent];
  const result = await client.query<{
    state: string;
    count: number;
    model: string;
    dimension: number;
    index_model: string;
  }>(
    'SELECT r.release_state AS state,r.document_count AS count,r.embedding_model_ref AS model,m.embedding_dimension AS dimension,m.embedding_model_ref AS index_model FROM qf_jarvis_knowledge.knowledge_release r CROSS JOIN qf_jarvis_knowledge.index_metadata m WHERE r.revision=$1 AND m.singleton=true',
    [binding.revision],
  );
  const release = result.rows[0];
  if (
    result.rows.length !== 1 ||
    release?.state !== 'SEALED' ||
    release.count !== binding.recordCount ||
    release.model !== OWNER_RAG_MODEL ||
    release.index_model !== OWNER_RAG_MODEL ||
    release.dimension !== 1536
  )
    fail();
  const docs = await client.query<OwnerRagRecord & { digest: string; chunkDigest: string }>(
    [
      'SELECT d.knowledge_id AS id,c.content AS text,d.source_ref AS "sourceRef",',
      'd.content_digest AS digest,c.content_digest AS "chunkDigest"',
      'FROM qf_jarvis_knowledge.release_document rd',
      'JOIN qf_jarvis_knowledge.document_version d USING(knowledge_id,version)',
      'JOIN qf_jarvis_knowledge.chunk c USING(knowledge_id,version)',
      'WHERE rd.revision=$1 AND d.source_revision=$1 AND d.version=$2',
      'AND d.allowed_agent_scopes=ARRAY[$3]::text[] AND d.allowed_purposes=ARRAY[$4]::text[]',
      'AND d.approved_at=$5::timestamptz AND d.effective_from=d.approved_at',
      "AND d.owner_ref='quickfurno' AND d.approved_by='owner.quickfurno'",
      "AND d.tenant_scope='quickfurno' AND d.classification='HOSTED_ALLOWED'",
      "AND d.lifecycle_state='ACTIVE' AND d.source_layer='POLICY_FAQ' AND d.source_type='FAQ'",
      "AND d.authority_tier='APPROVED_BUSINESS_RULE' AND d.content_format='PLAIN_TEXT'",
      'AND d.subject_ref IS NULL AND d.expires_at IS NULL AND d.superseded_by_knowledge_id IS NULL',
      "AND d.chunk_count=1 AND c.chunk_index=0 AND c.embedding_model_ref='text-embedding-3-small'",
      'ORDER BY d.knowledge_id LIMIT 101',
    ].join(' '),
    [binding.revision, version, rule.scope, rule.purpose, binding.approvedAt],
  );
  const records = docs.rows.map(({ id, text, sourceRef, digest, chunkDigest }) => {
    if (
      !id.startsWith(binding.agent.toLowerCase() + '.quickfurno.rag.') ||
      digest !== ownerRagSha(text) ||
      chunkDigest !== digest
    )
      fail();
    return { id, text, sourceRef };
  });
  if (
    records.length !== binding.recordCount ||
    new Set(records.map((row) => row.id)).size !== records.length ||
    ownerRagCorpusSha(records) !== binding.corpusSha256
  )
    fail();
  return records;
}
export async function readOwnerRagSnapshot(
  pool: Pool,
  agent: OwnerRagAgent,
  revision?: string,
  requireWriteRole = false,
): Promise<OwnerRagSnapshot> {
  return transaction(
    pool,
    false,
    async (client) => {
      const lane = await pointer(client, agent);
      const target = revision ?? lane.current;
      const binding = target === null ? null : await bindingFor(client, agent, target);
      if (target !== null && binding === null && revision === undefined) fail();
      const records = binding === null ? [] : await verifyRecords(client, binding);
      let releaseState: OwnerRagSnapshot['releaseState'] = 'ABSENT';
      if (target !== null) {
        const state = await client.query<{ release_state: 'STAGING' | 'SEALED' }>(
          'SELECT release_state FROM qf_jarvis_knowledge.knowledge_release WHERE revision=$1',
          [target],
        );
        releaseState = state.rows[0]?.release_state ?? 'ABSENT';
      }
      return { pointer: lane, binding, records, releaseState };
    },
    requireWriteRole,
  );
}
/** Registration pins the verified inactive release and prevents pruning it. No serving pointer move. */
export async function registerOwnerRagRelease(
  pool: Pool,
  binding: OwnerRagBinding,
  hold: () => void,
): Promise<void> {
  validate(binding);
  hold();
  await transaction(pool, true, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      'owner-rag:' + binding.agent,
    ]);
    await verifyRecords(client, binding);
    const previous = await bindingFor(client, binding.agent, binding.revision);
    if (previous !== null) {
      if (JSON.stringify(previous) !== JSON.stringify(binding)) fail();
      return;
    }
    hold();
    await client.query(
      'INSERT INTO qf_jarvis_knowledge.owner_rag_release(agent,revision,source_sha,corpus_sha256,acceptance_sha256,approved_at,record_count) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        binding.agent,
        binding.revision,
        binding.sourceHeadSha,
        binding.corpusSha256,
        binding.acceptanceSha256,
        binding.approvedAt,
        binding.recordCount,
      ],
    );
    hold();
  });
}
/** Called only after the operator has independently verified the owner decision and quality report. */
export async function promoteOwnerRagRelease(
  pool: Pool,
  binding: OwnerRagBinding,
  expectedCurrent: string | null,
  qualitySha256: string,
  hold: () => void,
): Promise<void> {
  validate(binding);
  if (!hex.test(qualitySha256)) fail();
  hold();
  await transaction(pool, true, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      'owner-rag:' + binding.agent,
    ]);
    const lane = await pointer(client, binding.agent);
    const stored = await bindingFor(client, binding.agent, binding.revision);
    if (
      lane.current !== expectedCurrent ||
      stored === null ||
      JSON.stringify(stored) !== JSON.stringify(binding) ||
      lane.current === binding.revision
    )
      fail();
    await verifyRecords(client, binding);
    hold();
    await client.query(
      'INSERT INTO qf_jarvis_knowledge.owner_rag_pointer(agent,current_revision,previous_revision,quality_sha256,previous_quality_sha256) VALUES($1,$2,$3,$4,$5) ON CONFLICT(agent) DO UPDATE SET current_revision=EXCLUDED.current_revision,previous_revision=EXCLUDED.previous_revision,quality_sha256=EXCLUDED.quality_sha256,previous_quality_sha256=EXCLUDED.previous_quality_sha256',
      [binding.agent, binding.revision, lane.current, qualitySha256, lane.qualitySha256],
    );
    hold();
  });
}
/** One compare-and-swap to the previously quality-gated release (or initial inactive state). */
export async function rollbackOwnerRagRelease(
  pool: Pool,
  agent: OwnerRagAgent,
  expectedCurrent: string,
  expectedPrevious: string | null,
  hold: () => void,
): Promise<void> {
  hold();
  await transaction(pool, true, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      'owner-rag:' + agent,
    ]);
    const lane = await pointer(client, agent);
    if (lane.current !== expectedCurrent || lane.previous !== expectedPrevious) fail();
    if (lane.previous !== null) {
      const previous = await bindingFor(client, agent, lane.previous);
      if (previous === null || lane.previousQualitySha256 === null) fail();
      await verifyRecords(client, previous);
    }
    hold();
    await client.query(
      'UPDATE qf_jarvis_knowledge.owner_rag_pointer SET current_revision=$2,quality_sha256=$3,previous_revision=NULL,previous_quality_sha256=NULL WHERE agent=$1',
      [agent, lane.previous, lane.previousQualitySha256],
    );
    hold();
  });
}

/** Read-only, exact registered release validation in the same snapshot as retrieval. */
export async function assertOwnerRagSearchRevision(
  client: PoolClient,
  expected: OwnerRagBinding,
  activeOnly: boolean,
): Promise<void> {
  validate(expected);
  await role(client, false);
  const stored = await bindingFor(client, expected.agent, expected.revision);
  if (stored === null || JSON.stringify(stored) !== JSON.stringify(expected)) fail();
  if (activeOnly) {
    const lane = await pointer(client, expected.agent);
    if (lane.current !== expected.revision || lane.qualitySha256 === null) fail();
  }
  await verifyRecords(client, expected);
}
