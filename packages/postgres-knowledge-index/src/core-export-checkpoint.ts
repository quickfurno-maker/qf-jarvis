import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export interface CoreExportWire {
  readonly raw: string;
  readonly keyId: string;
  readonly signature: string;
}
export interface CoreExportCheckpoint {
  read(): Promise<CoreExportWire | null>;
  compareAndSet(expectedWireDigest: string | null, next: CoreExportWire): Promise<boolean>;
}

const LOCK_KEY = 8_174_221_516;
const hex = /^[0-9a-f]{64}$/u;

function refuse(): never {
  throw new Error('core-export-checkpoint-refused');
}
function digest(wire: CoreExportWire): string {
  if (
    Buffer.byteLength(wire.raw, 'utf8') > 512 * 1024 ||
    wire.raw.length === 0 ||
    !/^[A-Za-z0-9._:-]{1,128}$/u.test(wire.keyId) ||
    !/^[A-Za-z0-9_-]{86}$/u.test(wire.signature)
  )
    refuse();
  return createHash('sha256')
    .update(JSON.stringify({ raw: wire.raw, keyId: wire.keyId, signature: wire.signature }))
    .digest('hex');
}
async function assertRole(client: PoolClient, write: boolean): Promise<void> {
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
    refuse();
}
async function read(client: PoolClient): Promise<CoreExportWire | null> {
  const result = await client.query<CoreExportWire & { wireDigest: string }>(
    'SELECT raw,key_id AS "keyId",signature,wire_digest AS "wireDigest" FROM qf_jarvis_knowledge.core_export_checkpoint WHERE singleton=true',
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  const wire = { raw: row.raw, keyId: row.keyId, signature: row.signature };
  if (result.rows.length !== 1 || digest(wire) !== row.wireDigest) refuse();
  return Object.freeze(wire);
}
async function transaction<T>(pool: Pool, write: boolean, work: (c: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  let healthy = true;
  try {
    await client.query(write ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await assertRole(client, write);
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch {
    try {
      await client.query('ROLLBACK');
    } catch {
      healthy = false;
    }
    return refuse();
  } finally {
    client.release(!healthy);
  }
}

/** Public signed snapshot persistence only. No release pointer or model data.
 * The lease and the conditional write use the same borrowed transaction, never
 * a process-local mutex. Losing the connection loses the entire transaction.
 * Signature and monotonic revision checks belong to the caller's signed consumer.
 */
export function createPostgresCoreExportStore(pool: Pool) {
  return Object.freeze({
    read: () => transaction(pool, false, read),
    withCheckpoint<T>(work: (checkpoint: CoreExportCheckpoint) => Promise<T>): Promise<T | null> {
      return transaction(pool, true, async (client) => {
        const locked = await client.query<{ acquired: boolean }>(
          'SELECT pg_try_advisory_xact_lock($1::bigint) AS acquired',
          [LOCK_KEY],
        );
        if (locked.rows[0]?.acquired !== true) return null;
        let open = true;
        const ensureOpen = () => {
          if (!open) refuse();
        };
        try {
          return await work({
            read() {
              ensureOpen();
              return read(client);
            },
            async compareAndSet(expectedWireDigest, next) {
              ensureOpen();
              if (expectedWireDigest !== null && !hex.test(expectedWireDigest)) refuse();
              const values = [next.raw, next.keyId, next.signature, digest(next)];
              const saved =
                expectedWireDigest === null
                  ? await client.query(
                      'INSERT INTO qf_jarvis_knowledge.core_export_checkpoint(singleton,raw,key_id,signature,wire_digest) VALUES(true,$1,$2,$3,$4) ON CONFLICT(singleton) DO NOTHING',
                      values,
                    )
                  : await client.query(
                      'UPDATE qf_jarvis_knowledge.core_export_checkpoint SET raw=$1,key_id=$2,signature=$3,wire_digest=$4 WHERE singleton=true AND wire_digest=$5',
                      [...values, expectedWireDigest],
                    );
              return saved.rowCount === 1;
            },
          });
        } finally {
          open = false;
        }
      });
    },
  });
}
