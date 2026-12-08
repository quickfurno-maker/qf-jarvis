import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Pool, PoolClient } from 'pg';

export const VENDOR_FAQ_COUNT = 20;
export const VENDOR_EMBEDDING_MODEL = 'text-embedding-3-small';
export const VENDOR_CHUNKING = Object.freeze({
  targetChars: 4000,
  maxChars: 4000,
  overlapChars: 0,
  maxChunksPerDocument: 1,
});
const revisionPattern = /^knowledge\.quickfurno\.anisha\.owner\.v1\.[0-9]{8}$/u;
const sha256Pattern = /^[0-9a-f]{64}$/u;
const headPattern = /^[0-9a-f]{40}$/u;
const idPattern = /^anisha\.quickfurno\.v1\.faq\.[a-z0-9][a-z0-9.-]{0,95}$/u;
const migrationFile = new URL(
  './vendor-migrations/0001_vendor_active_release.sql',
  import.meta.url,
);
const baseFile = new URL('./migrations/0001_hybrid_knowledge_index.sql', import.meta.url);
const migrationLock = 8_174_221_517;
const activationLock = 8_174_221_518;
export interface VendorFaqRecord {
  readonly id: string;
  readonly text: string;
}
export interface VendorReleaseBinding {
  readonly revision: string;
  readonly sourceHeadSha: string;
  readonly corpusSha256: string;
  readonly storedSha256: string;
  readonly sealSha256: string;
  readonly approvedAt: string;
}
export interface VendorReleaseSnapshot {
  readonly role: 'qf_jarvis_runtime' | 'qf_jarvis_knowledge_ingestor';
  readonly schemaChecksum: string;
  readonly riyaActiveRevision: string | null;
  readonly active: VendorReleaseBinding | null;
  readonly releaseState: 'ABSENT' | 'STAGING' | 'SEALED';
  readonly documentCount: number;
  readonly approvedAt: string | null;
  readonly records: readonly VendorFaqRecord[];
}
export function vendorSha(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
export function vendorStoredDigest(records: readonly VendorFaqRecord[]): string {
  return vendorSha(
    JSON.stringify(
      [...records]
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map(({ id, text }) => ({ id, text })),
    ),
  );
}
function fail(code: string): never {
  throw new Error('vendor-knowledge-' + code);
}
function canonicalInstant(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}
function validateBinding(value: VendorReleaseBinding): void {
  if (
    !revisionPattern.test(value.revision) ||
    !headPattern.test(value.sourceHeadSha) ||
    !sha256Pattern.test(value.corpusSha256) ||
    !sha256Pattern.test(value.storedSha256) ||
    !sha256Pattern.test(value.sealSha256) ||
    canonicalInstant(value.approvedAt) !== value.approvedAt ||
    Date.parse(value.approvedAt) > Date.now()
  )
    fail('binding-invalid');
}
async function checksums() {
  return {
    base: vendorSha(await readFile(baseFile, 'utf8')),
    vendor: vendorSha(await readFile(migrationFile, 'utf8')),
  };
}
async function assertBase(client: PoolClient, base: string): Promise<void> {
  const rows = await client.query<{ version: number; filename: string; checksum: string }>(
    'SELECT version,filename,checksum FROM qf_jarvis_knowledge.schema_migration ORDER BY version LIMIT 2',
  );
  if (
    rows.rows.length !== 1 ||
    rows.rows[0]?.version !== 1 ||
    rows.rows[0].filename !== '0001_hybrid_knowledge_index.sql' ||
    rows.rows[0].checksum !== base
  )
    fail('base-schema-mismatch');
}
/** Explicit administrator migration. Not imported by the serving worker and never auto-applied. */
export async function applyVendorLaneMigration(
  pool: Pool,
): Promise<{ readonly applied: boolean; readonly checksum: string }> {
  const sum = await checksums();
  const sql = await readFile(migrationFile, 'utf8');
  if (vendorSha(sql) !== sum.vendor) fail('migration-changed');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [migrationLock]);
    await assertBase(client, sum.base);
    const exists = await client.query<{ ledger: string | null; pointer: string | null }>(
      "SELECT to_regclass('qf_jarvis_knowledge.vendor_lane_migration')::text AS ledger,to_regclass('qf_jarvis_knowledge.vendor_active_release')::text AS pointer",
    );
    const one = exists.rows[0];
    if (one === undefined || (one.ledger === null) !== (one.pointer === null))
      fail('migration-partial');
    if (one.ledger !== null) {
      await assertVendorLedger(client, sum.vendor);
      await client.query('COMMIT');
      return { applied: false, checksum: sum.vendor };
    }
    await client.query(sql);
    await client.query(
      'INSERT INTO qf_jarvis_knowledge.vendor_lane_migration(singleton,checksum) VALUES(true,$1)',
      [sum.vendor],
    );
    await client.query('COMMIT');
    return { applied: true, checksum: sum.vendor };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
async function assertVendorLedger(client: PoolClient, checksum: string): Promise<void> {
  const rows = await client.query<{ checksum: string }>(
    'SELECT checksum FROM qf_jarvis_knowledge.vendor_lane_migration WHERE singleton=true LIMIT 2',
  );
  if (rows.rows.length !== 1 || rows.rows[0]?.checksum !== checksum) fail('vendor-schema-mismatch');
}
async function checkRole(
  client: PoolClient,
  writes: boolean,
): Promise<VendorReleaseSnapshot['role']> {
  const result = await client.query<{ role: string; superuser: boolean; bypass_rls: boolean }>(
    'SELECT current_user AS role,rolsuper AS superuser,rolbypassrls AS bypass_rls FROM pg_catalog.pg_roles WHERE rolname=current_user',
  );
  const role = result.rows[0];
  if (
    result.rows.length !== 1 ||
    role?.superuser !== false ||
    role.bypass_rls ||
    (role.role !== 'qf_jarvis_knowledge_ingestor' && (writes || role.role !== 'qf_jarvis_runtime'))
  )
    fail('role-refused');
  const grants = await client.query<{
    schema_usage: boolean;
    reads: boolean;
    pointer_insert: boolean;
    pointer_update: boolean;
    pointer_delete: boolean;
    ledger_write: boolean;
  }>(
    "SELECT has_schema_privilege(current_user,'qf_jarvis_knowledge','USAGE') AS schema_usage," +
      " (SELECT bool_and(has_table_privilege(current_user,x,'SELECT')) FROM unnest(ARRAY['qf_jarvis_knowledge.vendor_lane_migration','qf_jarvis_knowledge.vendor_active_release','qf_jarvis_knowledge.active_release','qf_jarvis_knowledge.knowledge_release','qf_jarvis_knowledge.document_version','qf_jarvis_knowledge.chunk','qf_jarvis_knowledge.release_document','qf_jarvis_knowledge.index_metadata']) AS x) AS reads," +
      " has_table_privilege(current_user,'qf_jarvis_knowledge.vendor_active_release','INSERT') AS pointer_insert," +
      " has_table_privilege(current_user,'qf_jarvis_knowledge.vendor_active_release','UPDATE') AS pointer_update," +
      " has_table_privilege(current_user,'qf_jarvis_knowledge.vendor_active_release','DELETE') AS pointer_delete," +
      " has_table_privilege(current_user,'qf_jarvis_knowledge.vendor_lane_migration','INSERT,UPDATE,DELETE') AS ledger_write",
  );
  const g = grants.rows[0];
  if (
    g?.schema_usage !== true ||
    !g.reads ||
    g.pointer_delete ||
    g.ledger_write ||
    (role.role === 'qf_jarvis_runtime' && (g.pointer_insert || g.pointer_update)) ||
    (role.role === 'qf_jarvis_knowledge_ingestor' && (!g.pointer_insert || !g.pointer_update))
  )
    fail('privileges-refused');
  const publication = await client.query<{
    inserts: boolean;
    release_update: boolean;
    runtime_writes: boolean;
  }>(
    "SELECT (SELECT bool_and(has_table_privilege(current_user,x,'INSERT')) FROM unnest(ARRAY['qf_jarvis_knowledge.index_metadata','qf_jarvis_knowledge.document_version','qf_jarvis_knowledge.chunk','qf_jarvis_knowledge.knowledge_release','qf_jarvis_knowledge.release_document']) AS x) AS inserts," +
      " has_table_privilege(current_user,'qf_jarvis_knowledge.knowledge_release','UPDATE') AS release_update," +
      " (SELECT bool_or(has_table_privilege(current_user,x,'INSERT,UPDATE,DELETE')) FROM unnest(ARRAY['qf_jarvis_knowledge.index_metadata','qf_jarvis_knowledge.document_version','qf_jarvis_knowledge.chunk','qf_jarvis_knowledge.knowledge_release','qf_jarvis_knowledge.release_document','qf_jarvis_knowledge.active_release']) AS x) AS runtime_writes",
  );
  const grantsForPublication = publication.rows[0];
  if (
    grantsForPublication === undefined ||
    (role.role === 'qf_jarvis_runtime'
      ? grantsForPublication.runtime_writes
      : !grantsForPublication.inserts || !grantsForPublication.release_update)
  )
    fail('publication-privileges-refused');
  try {
    await client.query(
      'SELECT (c.embedding <=> NULL::vector)::float8 FROM qf_jarvis_knowledge.chunk c LIMIT 0',
    );
  } catch {
    fail('vector-resolution-refused');
  }
  const meta = await client.query<{ embedding_dimension: number; embedding_model_ref: string }>(
    'SELECT embedding_dimension,embedding_model_ref FROM qf_jarvis_knowledge.index_metadata WHERE singleton=true LIMIT 2',
  );
  if (
    meta.rows.length !== 1 ||
    meta.rows[0]?.embedding_dimension !== 1536 ||
    meta.rows[0].embedding_model_ref !== VENDOR_EMBEDDING_MODEL
  )
    fail('embedding-model-mismatch');
  return role.role;
}
interface PointerRow {
  revision: string;
  source_sha: string;
  corpus_sha256: string;
  stored_sha256: string;
  seal_sha256: string;
  approved_at: Date;
}
interface FaqRow {
  knowledge_id: string;
  version: number;
  topic: string;
  source_layer: string;
  source_type: string;
  authority_tier: string;
  content_format: string;
  source_ref: string;
  source_revision: string;
  owner_ref: string;
  approved_by: string | null;
  approved_at: Date | null;
  effective_from: Date;
  expires_at: Date | null;
  classification: string;
  lifecycle_state: string;
  tenant_scope: string;
  allowed_agent_scopes: string[];
  allowed_purposes: string[];
  subject_ref: string | null;
  superseded_by_knowledge_id: string | null;
  chunk_count: number;
  content_digest: string;
  chunk_content: string | null;
  chunk_digest: string | null;
  chunk_model: string | null;
  chunk_index: number | null;
}
async function snapshot(
  client: PoolClient,
  revision: string | undefined,
  writes: boolean,
  sum: Awaited<ReturnType<typeof checksums>>,
): Promise<VendorReleaseSnapshot> {
  const role = await checkRole(client, writes);
  await assertBase(client, sum.base);
  await assertVendorLedger(client, sum.vendor);
  const riya = await client.query<{ revision: string }>(
    'SELECT revision FROM qf_jarvis_knowledge.active_release WHERE singleton=true LIMIT 2',
  );
  if (riya.rows.length > 1) fail('riya-pointer-invalid');
  const activeRows = await client.query<PointerRow>(
    'SELECT revision,source_sha,corpus_sha256,stored_sha256,seal_sha256,approved_at FROM qf_jarvis_knowledge.vendor_active_release WHERE singleton=true LIMIT 2',
  );
  if (activeRows.rows.length > 1) fail('pointer-invalid');
  const p = activeRows.rows[0];
  const active =
    p === undefined
      ? null
      : {
          revision: p.revision,
          sourceHeadSha: p.source_sha,
          corpusSha256: p.corpus_sha256,
          storedSha256: p.stored_sha256,
          sealSha256: p.seal_sha256,
          approvedAt: canonicalInstant(p.approved_at),
        };
  if (active !== null) validateBinding(active);
  const target = revision ?? active?.revision;
  if (target !== undefined && !revisionPattern.test(target)) fail('revision-invalid');
  let releaseState: VendorReleaseSnapshot['releaseState'] = 'ABSENT';
  let documentCount = 0;
  const records: VendorFaqRecord[] = [];
  let approvedAt: string | null = null;
  if (target !== undefined) {
    const release = await client.query<{
      release_state: string;
      document_count: number;
      embedding_model_ref: string;
    }>(
      'SELECT release_state,document_count,embedding_model_ref FROM qf_jarvis_knowledge.knowledge_release WHERE revision=$1 LIMIT 2',
      [target],
    );
    const r = release.rows[0];
    if (
      release.rows.length > 1 ||
      (r !== undefined &&
        (!['STAGING', 'SEALED'].includes(r.release_state) ||
          r.embedding_model_ref !== VENDOR_EMBEDDING_MODEL))
    )
      fail('release-invalid');
    if (r !== undefined) {
      releaseState = r.release_state as 'STAGING' | 'SEALED';
      documentCount = r.document_count;
    }
    const docs = await client.query<FaqRow>(
      'SELECT d.*,c.content AS chunk_content,c.content_digest AS chunk_digest,c.embedding_model_ref AS chunk_model,c.chunk_index ' +
        'FROM qf_jarvis_knowledge.release_document rd JOIN qf_jarvis_knowledge.document_version d ON (rd.knowledge_id,rd.version)=(d.knowledge_id,d.version) ' +
        'LEFT JOIN qf_jarvis_knowledge.chunk c ON (c.knowledge_id,c.version)=(d.knowledge_id,d.version) WHERE rd.revision=$1 ORDER BY d.knowledge_id,c.chunk_index LIMIT 21',
      [target],
    );
    const ids = new Set<string>();
    for (const row of docs.rows) {
      if (
        !idPattern.test(row.knowledge_id) ||
        ids.has(row.knowledge_id) ||
        row.version !== 1 ||
        row.topic !== 'anisha.vendor.support' ||
        row.source_layer !== 'POLICY_FAQ' ||
        row.source_type !== 'FAQ' ||
        row.authority_tier !== 'APPROVED_BUSINESS_RULE' ||
        row.content_format !== 'PLAIN_TEXT' ||
        row.owner_ref !== 'quickfurno' ||
        row.source_revision !== target ||
        row.source_ref !== 'owner.quickfurno.' + target ||
        row.tenant_scope !== 'quickfurno' ||
        JSON.stringify(row.allowed_agent_scopes) !== '["VENDOR"]' ||
        JSON.stringify(row.allowed_purposes) !== '["VENDOR_RESPONSE"]' ||
        row.subject_ref !== null ||
        row.superseded_by_knowledge_id !== null ||
        row.approved_by !== 'owner.quickfurno' ||
        row.approved_at === null ||
        canonicalInstant(row.approved_at) !== canonicalInstant(row.effective_from) ||
        row.approved_at.getTime() > Date.now() ||
        row.expires_at !== null ||
        row.classification !== 'HOSTED_ALLOWED' ||
        row.lifecycle_state !== 'ACTIVE' ||
        row.chunk_count !== 1 ||
        row.chunk_index !== 0 ||
        row.chunk_model !== VENDOR_EMBEDDING_MODEL ||
        row.chunk_content === null ||
        row.chunk_digest !== vendorSha(row.chunk_content) ||
        row.content_digest !== row.chunk_digest
      )
        fail('document-refused');
      const rowApproval = canonicalInstant(row.approved_at);
      if (
        (approvedAt !== null && rowApproval !== approvedAt) ||
        (active?.revision === target && rowApproval !== active.approvedAt)
      )
        fail('approval-mismatch');
      approvedAt = rowApproval;
      ids.add(row.knowledge_id);
      records.push({ id: row.knowledge_id, text: row.chunk_content });
    }
    if (
      records.length > VENDOR_FAQ_COUNT ||
      (releaseState === 'SEALED' &&
        (documentCount !== VENDOR_FAQ_COUNT || records.length !== VENDOR_FAQ_COUNT)) ||
      (releaseState === 'ABSENT' && records.length !== 0)
    )
      fail('membership-mismatch');
    if (
      active?.revision === target &&
      (releaseState !== 'SEALED' || vendorStoredDigest(records) !== active.storedSha256)
    )
      fail('active-content-mismatch');
  }
  return {
    role,
    schemaChecksum: sum.vendor,
    riyaActiveRevision: riya.rows[0]?.revision ?? null,
    active,
    releaseState,
    documentCount,
    approvedAt,
    records,
  };
}
export async function readVendorLane(
  pool: Pool,
  revision?: string,
  writes = false,
): Promise<VendorReleaseSnapshot> {
  const sum = await checksums();
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const result = await snapshot(client, revision, writes, sum);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
/** A single transactional compare-and-swap. Never calls the original active_release writer. */
export async function activateVendorLane(
  pool: Pool,
  binding: VendorReleaseBinding,
  expectedPrior: string | null,
  expectedRecords: readonly VendorFaqRecord[],
  hold: () => void,
): Promise<void> {
  validateBinding(binding);
  if (expectedPrior !== null && !revisionPattern.test(expectedPrior))
    fail('expected-prior-invalid');
  if (
    expectedRecords.length !== VENDOR_FAQ_COUNT ||
    vendorStoredDigest(expectedRecords) !== binding.storedSha256
  )
    fail('content-mismatch');
  hold();
  const sum = await checksums();
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await client.query('SELECT pg_advisory_xact_lock($1)', [activationLock]);
    const before = await snapshot(client, binding.revision, true, sum);
    if (
      (before.active?.revision ?? null) !== expectedPrior ||
      before.releaseState !== 'SEALED' ||
      vendorStoredDigest(before.records) !== binding.storedSha256 ||
      before.approvedAt !== binding.approvedAt
    )
      fail('activation-precondition-refused');
    hold();
    await client.query(
      'INSERT INTO qf_jarvis_knowledge.vendor_active_release(singleton,revision,source_sha,corpus_sha256,stored_sha256,seal_sha256,approved_at) VALUES(true,$1,$2,$3,$4,$5,$6) ' +
        'ON CONFLICT(singleton) DO UPDATE SET revision=EXCLUDED.revision,source_sha=EXCLUDED.source_sha,corpus_sha256=EXCLUDED.corpus_sha256,stored_sha256=EXCLUDED.stored_sha256,seal_sha256=EXCLUDED.seal_sha256,approved_at=EXCLUDED.approved_at',
      [
        binding.revision,
        binding.sourceHeadSha,
        binding.corpusSha256,
        binding.storedSha256,
        binding.sealSha256,
        binding.approvedAt,
      ],
    );
    const after = await snapshot(client, binding.revision, true, sum);
    if (
      after.riyaActiveRevision !== before.riyaActiveRevision ||
      JSON.stringify(after.active) !== JSON.stringify(binding)
    )
      fail('activation-verification-refused');
    hold();
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Rank all sealed vendor rows in a read-only, pin-checked snapshot. */
export async function rankSealedVendorFaqs(
  pool: Pool,
  pin: Omit<VendorReleaseBinding, 'approvedAt'>,
  query: readonly number[],
): Promise<readonly { id: string; cosine: number }[]> {
  if (
    query.length !== 1536 ||
    query.some((x) => !Number.isFinite(x)) ||
    !query.some((x) => x !== 0)
  )
    fail('semantic-vector-invalid');
  const sum = await checksums();
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '2000ms'");
    const snap = await snapshot(client, undefined, false, sum);
    const active = snap.active;
    if (
      snap.role !== 'qf_jarvis_runtime' ||
      snap.releaseState !== 'SEALED' ||
      snap.documentCount !== VENDOR_FAQ_COUNT ||
      active?.revision !== pin.revision ||
      active.sourceHeadSha !== pin.sourceHeadSha ||
      active.corpusSha256 !== pin.corpusSha256 ||
      active.storedSha256 !== pin.storedSha256 ||
      active.sealSha256 !== pin.sealSha256
    )
      fail('semantic-pin-mismatch');
    const ranked = await client.query<{ id: string; cosine: number }>(
      'SELECT d.knowledge_id AS id,(1-(c.embedding <=> $1::vector))::float8 AS cosine ' +
        'FROM qf_jarvis_knowledge.release_document rd JOIN qf_jarvis_knowledge.document_version d ON (d.knowledge_id,d.version)=(rd.knowledge_id,rd.version) ' +
        'JOIN qf_jarvis_knowledge.chunk c ON (c.knowledge_id,c.version)=(d.knowledge_id,d.version) ' +
        'WHERE rd.revision=$2 AND c.chunk_index=0 AND c.embedding_model_ref=$3 LIMIT 21',
      [JSON.stringify(query), active.revision, VENDOR_EMBEDDING_MODEL],
    );
    const expected = new Set(snap.records.map((r) => r.id));
    if (
      ranked.rows.length !== VENDOR_FAQ_COUNT ||
      new Set(ranked.rows.map((r) => r.id)).size !== VENDOR_FAQ_COUNT ||
      ranked.rows.some(
        (r) => !expected.has(r.id) || !Number.isFinite(r.cosine) || r.cosine < -1 || r.cosine > 1,
      )
    )
      fail('semantic-rank-invalid');
    await client.query('COMMIT');
    return ranked.rows;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
