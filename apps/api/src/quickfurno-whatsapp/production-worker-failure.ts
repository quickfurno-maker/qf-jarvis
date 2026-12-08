/** Closed process-boundary diagnostics. Never serialize the exception or its arbitrary fields. */
export type WorkerFailureStage = 'CONFIG' | 'STARTUP' | 'RUN';
const SQL_STATES = new Set([
  '42703',
  '42P01',
  '42501',
  '42883',
  '22P02',
  '23502',
  '23503',
  '23505',
  '23514',
  '40001',
  '40P01',
  '55P03',
  '57014',
  '57P01',
  '08000',
  '08003',
  '08006',
  '53300',
]);
const CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);
const INTERNAL_CODES = new Map([
  ['turn_spool_support_migration_required', 'SPOOL_0021_REQUIRED'],
  ['turn_spool_support_schema_invalid', 'SPOOL_SCHEMA_INVALID'],
  ['turn_spool_transition_invalid', 'SPOOL_TRANSITION_INVALID'],
  ['turn_spool_corrupt', 'SPOOL_RECORD_INVALID'],
  ['production-worker-config-invalid', 'CONFIG_INVALID'],
  ['production-model-gateway-refused', 'MODEL_GATEWAY_REFUSED'],
  ['invalid-usage', 'INVALID_USAGE'],
]);
export function workerRefusalLine(stage: WorkerFailureStage, failure: unknown): string {
  let kind = 'UNKNOWN';
  let code = 'UNCLASSIFIED';
  try {
    if (failure instanceof Error) {
      const candidate: unknown = Object.getOwnPropertyDescriptor(failure, 'code')?.value;
      const message: unknown = Object.getOwnPropertyDescriptor(failure, 'message')?.value;
      const internal = typeof message === 'string' ? INTERNAL_CODES.get(message) : undefined;
      if (internal !== undefined) {
        kind = 'INVARIANT';
        code = internal;
      } else if (typeof candidate === 'string' && SQL_STATES.has(candidate)) {
        kind = 'DB_SQLSTATE';
        code = candidate;
      } else if (typeof candidate === 'string' && CONNECTION_CODES.has(candidate)) {
        kind = 'CONNECTION';
        code = candidate;
      } else if (failure instanceof TypeError) {
        kind = 'TYPE_ERROR';
      } else if (failure instanceof RangeError) {
        kind = 'RANGE_ERROR';
      } else {
        kind = 'ERROR';
      }
    }
  } catch {
    /* An error with hostile accessors is still classified only as UNKNOWN. */
  }
  return (
    'qfj-whatsapp-worker REFUSED stage=' +
    stage +
    ' errorClass=' +
    kind +
    ' errorCode=' +
    code +
    '\n'
  );
}
export const REFUSED_CLEANUP_DEADLINE_MS = 5000;
/** Only the CLI supplies the actual process exit callback. A referenced one-shot
 * watchdog makes fatal exit independent of a stalled pool or telemetry shutdown. */
export async function finishRefusedWorker(
  cleanup: () => Promise<void>,
  terminate: () => never,
): Promise<never> {
  const watchdog = setTimeout(terminate, REFUSED_CLEANUP_DEADLINE_MS);
  try {
    await cleanup();
  } catch {
    /* Fatal status is already fixed. No raw cleanup error is emitted. */
  } finally {
    clearTimeout(watchdog);
  }
  return terminate();
}
