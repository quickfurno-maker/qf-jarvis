import { chmod, open, mkdir, readFile, readdir, rename, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { WhatsAppTurnV1 } from './whatsapp-turn-protocol.js';
import { supportAdmissionSchema, type SupportAdmission } from './vendor-support-contract.js';

export interface DurableTraceContextV1 {
  readonly traceparent: string;
  readonly tracestate?: string;
}

export interface DurableTurnRecordV1 {
  readonly version: 1;
  readonly requestId?: string;
  readonly traceparent?: string;
  readonly tracestate?: string;
  readonly conversationId: string;
  readonly conversationRevision: number;
  readonly inboundMessageId: string;
  readonly receivedAt: string;
  readonly assignedActor: 'AAROHI' | 'ANISHA' | 'RIYA';
  readonly subjectType: 'unknown' | 'prospect' | 'client' | 'vendor';
  readonly turnPurpose?: 'lead_qualification';
  readonly qualificationRequestId?: string;
  readonly clientLeadId?: string;
  readonly acceptedAt: string;
  readonly vendorSupport?: SupportAdmission;
}

export type TurnAcceptResult =
  | { readonly outcome: 'accepted'; readonly record: DurableTurnRecordV1 }
  | { readonly outcome: 'duplicate'; readonly record: DurableTurnRecordV1 }
  | { readonly outcome: 'replay'; readonly record: DurableTurnRecordV1 }
  | { readonly outcome: 'conflict' };

export interface DurableTurnSpoolStats {
  readonly pending: number;
  readonly processing: number;
  readonly completed: number;
  readonly failed: number;
  readonly oldestPendingAgeMs: number | null;
}

export interface DurableTurnClaimSelection {
  readonly allowedActors?: readonly DurableTurnRecordV1['assignedActor'][];
  readonly excludedConversationIds?: readonly string[];
}

export interface DurableTurnSpool {
  accept(
    turn: WhatsAppTurnV1,
    acceptedAt: string,
    traceContext?: DurableTraceContextV1,
  ): Promise<TurnAcceptResult>;
  claimNext(selection?: DurableTurnClaimSelection): Promise<DurableTurnRecordV1 | null>;
  complete(inboundMessageId: string): Promise<void>;
  fail(inboundMessageId: string): Promise<void>;
  release(inboundMessageId: string): Promise<void>;
  recoverStale(maxAgeMs: number, nowMs: number): Promise<number>;
  snapshot(nowMs: number): Promise<DurableTurnSpoolStats>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const TRACEPARENT = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/u;
const SHARED_DIRECTORY_MODE = 0o770;
const SHARED_RECORD_MODE = 0o660;
const fileName = (id: string): string => `${id}.json`;

async function ensureSharedDirectory(path: string): Promise<void> {
  const created = await mkdir(path, { recursive: true, mode: SHARED_DIRECTORY_MODE });
  if (created !== undefined) await chmod(path, SHARED_DIRECTORY_MODE);
}
function traceContextValid(value: DurableTraceContextV1): boolean {
  const match = TRACEPARENT.exec(value.traceparent);
  return Boolean(
    match &&
    match[1] !== '00000000000000000000000000000000' &&
    match[2] !== '0000000000000000' &&
    (value.tracestate === undefined ||
      (Buffer.byteLength(value.tracestate, 'utf8') >= 1 &&
        Buffer.byteLength(value.tracestate, 'utf8') <= 512 &&
        !/[\r\n]/u.test(value.tracestate))),
  );
}
function stableRecord(
  turn: WhatsAppTurnV1,
  acceptedAt: string,
  traceContext?: DurableTraceContextV1,
): DurableTurnRecordV1 {
  if (traceContext !== undefined && !traceContextValid(traceContext)) {
    throw new Error('turn_spool_trace_context_invalid');
  }
  return Object.freeze({
    version: 1,
    requestId: turn.requestId,
    ...(traceContext === undefined
      ? {}
      : {
          traceparent: traceContext.traceparent,
          ...(traceContext.tracestate === undefined ? {} : { tracestate: traceContext.tracestate }),
        }),
    conversationId: turn.conversationId,
    conversationRevision: turn.conversationRevision,
    inboundMessageId: turn.inboundMessageId,
    receivedAt: turn.receivedAt,
    assignedActor: turn.assignedActor,
    subjectType: turn.subjectType,
    ...(turn.turnPurpose === 'lead_qualification'
      ? {
          turnPurpose: 'lead_qualification' as const,
          qualificationRequestId: turn.qualificationRequestId,
        }
      : {}),
    acceptedAt,
    ...(turn.clientLeadId === undefined ? {} : { clientLeadId: turn.clientLeadId }),
    ...(turn.vendorSupport === undefined ? {} : { vendorSupport: turn.vendorSupport }),
  });
}

function sameIdentity(a: DurableTurnRecordV1, b: DurableTurnRecordV1): boolean {
  return (
    a.conversationId === b.conversationId &&
    a.conversationRevision === b.conversationRevision &&
    a.inboundMessageId === b.inboundMessageId &&
    a.receivedAt === b.receivedAt &&
    a.assignedActor === b.assignedActor &&
    a.subjectType === b.subjectType &&
    a.turnPurpose === b.turnPurpose &&
    a.qualificationRequestId === b.qualificationRequestId &&
    a.clientLeadId === b.clientLeadId &&
    a.vendorSupport?.vendorId === b.vendorSupport?.vendorId &&
    a.vendorSupport?.channel === b.vendorSupport?.channel &&
    a.vendorSupport?.deadlineAt === b.vendorSupport?.deadlineAt
  );
}

function parseRecord(value: unknown): DurableTurnRecordV1 | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  const requiredKeys = new Set([
    'version',
    'conversationId',
    'conversationRevision',
    'inboundMessageId',
    'receivedAt',
    'assignedActor',
    'subjectType',
    'acceptedAt',
  ]);
  const allowedKeys = new Set([
    ...requiredKeys,
    'requestId',
    'traceparent',
    'tracestate',
    'turnPurpose',
    'qualificationRequestId',
    'clientLeadId',
    'vendorSupport',
  ]);
  const actualKeys = Object.keys(r);
  if (
    [...requiredKeys].some((key) => !Object.hasOwn(r, key)) ||
    actualKeys.some((key) => !allowedKeys.has(key))
  )
    return null;
  const version = r['version'];
  const requestId = r['requestId'];
  const traceparent = r['traceparent'];
  const tracestate = r['tracestate'];
  const conversationId = r['conversationId'];
  const conversationRevision = r['conversationRevision'];
  const inboundMessageId = r['inboundMessageId'];
  const receivedAt = r['receivedAt'];
  const assignedActor = r['assignedActor'];
  const subjectType = r['subjectType'];
  const turnPurpose = r['turnPurpose'];
  const qualificationRequestId = r['qualificationRequestId'];
  const clientLeadId = r['clientLeadId'];
  const acceptedAt = r['acceptedAt'];
  const support =
    r['vendorSupport'] === undefined
      ? undefined
      : supportAdmissionSchema.safeParse(r['vendorSupport']);
  if (
    version !== 1 ||
    (requestId !== undefined && (typeof requestId !== 'string' || !UUID.test(requestId))) ||
    (traceparent !== undefined &&
      (typeof traceparent !== 'string' ||
        !TRACEPARENT.test(traceparent) ||
        TRACEPARENT.exec(traceparent)?.[1] === '00000000000000000000000000000000' ||
        TRACEPARENT.exec(traceparent)?.[2] === '0000000000000000')) ||
    (tracestate !== undefined &&
      (traceparent === undefined ||
        typeof tracestate !== 'string' ||
        Buffer.byteLength(tracestate, 'utf8') < 1 ||
        Buffer.byteLength(tracestate, 'utf8') > 512 ||
        /[\r\n]/u.test(tracestate))) ||
    typeof conversationId !== 'string' ||
    !UUID.test(conversationId) ||
    typeof inboundMessageId !== 'string' ||
    !UUID.test(inboundMessageId) ||
    typeof conversationRevision !== 'number' ||
    !Number.isSafeInteger(conversationRevision) ||
    conversationRevision < 0 ||
    typeof receivedAt !== 'string' ||
    !Number.isFinite(Date.parse(receivedAt)) ||
    typeof acceptedAt !== 'string' ||
    !Number.isFinite(Date.parse(acceptedAt)) ||
    typeof assignedActor !== 'string' ||
    !['AAROHI', 'ANISHA', 'RIYA'].includes(assignedActor) ||
    typeof subjectType !== 'string' ||
    !['unknown', 'prospect', 'client', 'vendor'].includes(subjectType)
  )
    return null;
  if (
    turnPurpose !== undefined &&
    (turnPurpose !== 'lead_qualification' ||
      assignedActor !== 'RIYA' ||
      typeof qualificationRequestId !== 'string' ||
      !UUID.test(qualificationRequestId))
  )
    return null;
  if (turnPurpose === undefined && qualificationRequestId !== undefined) return null;
  if (
    Object.hasOwn(r, 'clientLeadId') &&
    (assignedActor !== 'RIYA' ||
      subjectType !== 'client' ||
      typeof clientLeadId !== 'string' ||
      !UUID.test(clientLeadId))
  )
    return null;
  if (
    support !== undefined &&
    (!support.success ||
      assignedActor !== 'ANISHA' ||
      subjectType !== 'vendor' ||
      turnPurpose !== undefined)
  )
    return null;
  return Object.freeze({
    version: 1,
    ...(requestId === undefined ? {} : { requestId }),
    ...(traceparent === undefined ? {} : { traceparent }),
    ...(tracestate === undefined ? {} : { tracestate }),
    conversationId,
    conversationRevision,
    inboundMessageId,
    receivedAt,
    assignedActor: assignedActor as DurableTurnRecordV1['assignedActor'],
    subjectType: subjectType as DurableTurnRecordV1['subjectType'],
    ...(turnPurpose === 'lead_qualification'
      ? {
          turnPurpose: 'lead_qualification' as const,
          qualificationRequestId: qualificationRequestId as string,
        }
      : {}),
    acceptedAt,
    ...(typeof clientLeadId === 'string' ? { clientLeadId } : {}),
    ...(support?.success === true ? { vendorSupport: support.data } : {}),
  });
}
async function readRecord(path: string): Promise<DurableTurnRecordV1 | null> {
  try {
    return parseRecord(JSON.parse(await readFile(path, 'utf8')));
  } catch {
    return null;
  }
}

export async function createFileDurableTurnSpool(root: string): Promise<DurableTurnSpool> {
  if (!isAbsolute(root)) throw new Error('turn_spool_invalid');
  const pending = join(root, 'pending');
  const processing = join(root, 'processing');
  const completed = join(root, 'completed');
  const failed = join(root, 'failed');
  await ensureSharedDirectory(pending);
  await ensureSharedDirectory(processing);
  await ensureSharedDirectory(completed);
  await ensureSharedDirectory(failed);

  const existingRecord = async (id: string): Promise<DurableTurnRecordV1 | null> => {
    for (const dir of [pending, processing, completed, failed]) {
      const record = await readRecord(join(dir, fileName(id)));
      if (record) return record;
    }
    return null;
  };

  return Object.freeze({
    async accept(
      turn: WhatsAppTurnV1,
      acceptedAt: string,
      traceContext?: DurableTraceContextV1,
    ): Promise<TurnAcceptResult> {
      const record = stableRecord(turn, acceptedAt, traceContext);
      const prior = await existingRecord(turn.inboundMessageId);
      if (prior) {
        const same = sameIdentity(prior, record);
        if (same && prior.requestId === turn.requestId) return { outcome: 'replay', record: prior };
        return same ? { outcome: 'duplicate', record: prior } : { outcome: 'conflict' };
      }
      const path = join(pending, fileName(turn.inboundMessageId));
      let handle;
      try {
        handle = await open(path, 'wx', SHARED_RECORD_MODE);
        await handle.chmod(SHARED_RECORD_MODE);
        await handle.writeFile(JSON.stringify(record), 'utf8');
        await handle.sync();
        return { outcome: 'accepted', record };
      } catch (error: unknown) {
        const code = (error as { code?: unknown }).code;
        if (code === 'EEXIST') {
          const converged = await existingRecord(turn.inboundMessageId);
          if (!converged) return { outcome: 'conflict' };
          const same = sameIdentity(converged, record);
          if (same && converged.requestId === turn.requestId) {
            return { outcome: 'replay', record: converged };
          }
          return same ? { outcome: 'duplicate', record: converged } : { outcome: 'conflict' };
        }
        throw error;
      } finally {
        await handle?.close().catch(() => undefined);
      }
    },

    async claimNext(
      selection: DurableTurnClaimSelection = {},
    ): Promise<DurableTurnRecordV1 | null> {
      const allowedActors =
        selection.allowedActors === undefined ? undefined : new Set(selection.allowedActors);
      const excludedConversations = new Set(selection.excludedConversationIds ?? []);
      const files = (await readdir(pending)).filter((name) => name.endsWith('.json'));
      const candidates: {
        readonly name: string;
        readonly record: DurableTurnRecordV1 | null;
      }[] = [];
      for (const name of files) {
        const record = await readRecord(join(pending, name));
        // A malformed record stays claimable so corruption cannot be hidden forever by an actor filter.
        if (
          record !== null &&
          ((allowedActors !== undefined && !allowedActors.has(record.assignedActor)) ||
            excludedConversations.has(record.conversationId))
        ) {
          continue;
        }
        candidates.push({ name, record });
      }
      candidates.sort((a, b) => {
        if (a.record === null && b.record === null) return a.name.localeCompare(b.name);
        if (a.record === null) return -1;
        if (b.record === null) return 1;
        const accepted = Date.parse(a.record.acceptedAt) - Date.parse(b.record.acceptedAt);
        if (accepted !== 0) return accepted;
        const received = Date.parse(a.record.receivedAt) - Date.parse(b.record.receivedAt);
        if (received !== 0) return received;
        const revision = a.record.conversationRevision - b.record.conversationRevision;
        return revision !== 0 ? revision : a.name.localeCompare(b.name);
      });
      for (const candidate of candidates) {
        const from = join(pending, candidate.name);
        const to = join(processing, candidate.name);
        try {
          await rename(from, to);
          const record = candidate.record ?? (await readRecord(to));
          if (!record) throw new Error('turn_spool_corrupt');
          return record;
        } catch (error: unknown) {
          const code = (error as { code?: unknown }).code;
          if (code === 'ENOENT' || code === 'EEXIST') continue;
          throw error;
        }
      }
      return null;
    },

    async complete(inboundMessageId: string): Promise<void> {
      await rename(
        join(processing, fileName(inboundMessageId)),
        join(completed, fileName(inboundMessageId)),
      );
    },

    async fail(inboundMessageId: string): Promise<void> {
      await rename(
        join(processing, fileName(inboundMessageId)),
        join(failed, fileName(inboundMessageId)),
      );
    },

    async release(inboundMessageId: string): Promise<void> {
      await rename(
        join(processing, fileName(inboundMessageId)),
        join(pending, fileName(inboundMessageId)),
      );
    },
    async recoverStale(maxAgeMs: number, nowMs: number): Promise<number> {
      if (!Number.isSafeInteger(maxAgeMs) || maxAgeMs < 1_000 || maxAgeMs > 24 * 60 * 60 * 1000) {
        throw new Error('turn_spool_invalid_recovery_window');
      }
      let recovered = 0;
      const files = (await readdir(processing)).filter((name) => name.endsWith('.json')).sort();
      for (const name of files) {
        const from = join(processing, name);
        try {
          const info = await stat(from);
          if (nowMs - info.mtimeMs <= maxAgeMs) continue;
          await rename(from, join(pending, name));
          recovered += 1;
        } catch (error: unknown) {
          if ((error as { code?: unknown }).code !== 'ENOENT') throw error;
        }
      }
      return recovered;
    },
    async snapshot(nowMs: number): Promise<DurableTurnSpoolStats> {
      if (!Number.isFinite(nowMs) || nowMs < 0) throw new Error('turn_spool_invalid_snapshot_time');
      const pendingFiles = (await readdir(pending)).filter((name) => name.endsWith('.json'));
      const [processingFiles, completedFiles, failedFiles] = await Promise.all([
        readdir(processing),
        readdir(completed),
        readdir(failed),
      ]);
      let oldestPendingAgeMs: number | null = null;
      for (const name of pendingFiles) {
        try {
          const info = await stat(join(pending, name));
          const age = Math.max(0, Math.floor(nowMs - info.mtimeMs));
          oldestPendingAgeMs =
            oldestPendingAgeMs === null ? age : Math.max(oldestPendingAgeMs, age);
        } catch (error: unknown) {
          if ((error as { code?: unknown }).code !== 'ENOENT') throw error;
        }
      }
      return Object.freeze({
        pending: pendingFiles.length,
        processing: processingFiles.filter((name) => name.endsWith('.json')).length,
        completed: completedFiles.filter((name) => name.endsWith('.json')).length,
        failed: failedFiles.filter((name) => name.endsWith('.json')).length,
        oldestPendingAgeMs,
      });
    },
  });
}
