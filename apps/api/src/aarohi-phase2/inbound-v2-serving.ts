import { createHash, createPublicKey, randomUUID, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import type { CoreToolsPost } from '../core-tools-v1-client/caller.js';
import { runWithinDeadline } from '../core-tools-v1-client/deadline.js';
import {
  aarohiInboundBindingSchema,
  aarohiInboundTurnSchema,
  createAarohiInboundLane,
  verifyAarohiInboundSeal,
} from './inbound-v2.js';

export const AAROHI_CANARY_SERVING_DEFAULT_ENABLED = false;
const PROTOCOL = 'qfj.aarohi-inbound-canary.v1';
const PATH = '/api/internal/jarvis/aarohi-inbound/v1/';
const ORIGIN = 'https://quickfurno.in';
const MAX_BYTES = 128 * 1024;
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const instant = z.iso.datetime({ precision: 3 });
const keyId = z.string().regex(/^[A-Za-z0-9._:/-]{1,240}$/u);
const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const queueSchema = z.strictObject({
  binding: aarohiInboundBindingSchema.omit({ requestId: true }),
  senderNumberSha256: sha,
  receivedAt: instant,
});
type Queue = z.infer<typeof queueSchema>;
const operationSchema = z.enum(['result', 'material', 'commit']);
type Operation = z.infer<typeof operationSchema>;
const wireSchema = z.strictObject({
  raw: z.string().min(1).max(MAX_BYTES),
  keyId,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/u),
});
const receiptSchema = z.strictObject({
  idempotencyKey: sha,
  proposalSha256: sha,
  resultingRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  delivery: z.enum(['QUEUED', 'NO_REPLY']),
  teamActionId: sha.nullable(),
});
type Receipt = z.infer<typeof receiptSchema>;
const payloadSchema = z.discriminatedUnion('outcome', [
  z.strictObject({ outcome: z.literal('ABSENT') }),
  z.strictObject({ outcome: z.literal('PENDING') }),
  z.strictObject({ outcome: z.literal('REJECTED') }),
  z.strictObject({ outcome: z.literal('COMMITTED'), receipt: receiptSchema }),
  z.strictObject({ outcome: z.literal('MATERIAL'), wire: wireSchema }),
]);
const responseSchema = z.strictObject({
  protocol: z.literal(PROTOCOL),
  issuer: z.literal('quickfurno-core'),
  audience: z.literal('qf-jarvis'),
  operation: operationSchema,
  requestId: z.uuid(),
  idempotencyKey: sha,
  queue: queueSchema,
  issuedAt: instant,
  expiresAt: instant,
  payload: payloadSchema,
});
type LaneConfig = Extract<
  NonNullable<Parameters<typeof createAarohiInboundLane>[0]>,
  { enabled: true }
>;
export type AarohiCanaryOutcome =
  | 'OFF'
  | 'LEGACY'
  | 'REFUSED'
  | 'OPT_OUT'
  | 'ANISHA_REQUIRED'
  | 'LOCKED'
  | 'RETRYABLE'
  | 'INDETERMINATE'
  | 'QUEUED'
  | 'NO_REPLY';

/** The queue owner supplies a cross-process exclusive turn lease. A local
 * mutex is not sufficient; the Core commit remains the durable write fence. */
export interface AarohiCanaryLease {
  runExclusive(
    idempotencyKey: string,
    work: () => Promise<AarohiCanaryOutcome>,
  ): Promise<AarohiCanaryOutcome | null>;
}

export function aarohiCanaryRequestSigningInput(
  operation: Operation,
  raw: string,
  id: string,
): string {
  return [
    'qfj.aarohi-inbound-canary.request.sig.v1',
    'POST',
    PATH + operation,
    'qf-jarvis',
    'quickfurno-core',
    id,
    digest(raw),
  ].join('\n');
}
export function aarohiCanaryResponseSigningInput(
  operation: Operation,
  raw: string,
  id: string,
): string {
  return [
    'qfj.aarohi-inbound-canary.response.sig.v1',
    PATH + operation,
    'quickfurno-core',
    'qf-jarvis',
    id,
    digest(raw),
  ].join('\n');
}

/** Dedicated source-only canary processor. The signed material/result/commit
 * peer is a proposed contract, not a claim that a live endpoint is deployed.
 * No generic specialist fallback, sender, provider construction or startup. */
export function createAarohiCanaryServing(
  config:
    | Readonly<{ enabled?: false }>
    | Readonly<{
        enabled: true;
        lane: LaneConfig;
        requiredKnowledge: { readonly revision: string; readonly corpusSha256: string };
        requestKey: { readonly keyId: string; readonly key: KeyObject };
        lease: AarohiCanaryLease;
        post: CoreToolsPost;
      }> = {},
) {
  if (config.enabled !== true)
    return Object.freeze({
      process: (_queue: unknown): Promise<AarohiCanaryOutcome> => Promise.resolve('OFF'),
    });

  const settings = config.lane;
  const post = config.post;
  // The 12 Dec content-only seal is historic and still lacks operational/localized
  // review. Never treat it, or a new review-only FAQ draft, as serving approval.
  const sealed = verifyAarohiInboundSeal(settings.seal, settings.sealPolicy);
  if (
    !/^knowledge\.quickfurno\.aarohi\.owner\.v(?:[3-9]|[1-9][0-9]+)\.[0-9]{8}$/u.test(
      config.requiredKnowledge.revision,
    ) ||
    !sha.safeParse(config.requiredKnowledge.corpusSha256).success ||
    sealed.knowledgeRevision !== config.requiredKnowledge.revision ||
    sealed.corpusSha256 !== config.requiredKnowledge.corpusSha256
  )
    throw new Error('aarohi-canary-current-knowledge-refused');
  const request = config.requestKey;
  if (
    !keyId.safeParse(request.keyId).success ||
    request.key.type !== 'private' ||
    request.key.asymmetricKeyType !== 'ed25519'
  )
    throw new Error('aarohi-canary-request-key-refused');
  const publicRequest = createPublicKey(request.key);
  if (
    [...settings.keys, ...settings.otherRoleKeys].some(
      (key) => key.keyId === request.keyId || key.key.equals(publicRequest),
    )
  )
    throw new Error('aarohi-canary-key-role-refused');
  const lane = createAarohiInboundLane(settings);
  const clock = settings.clock;
  const keys = Object.freeze(settings.keys.map((key) => Object.freeze({ ...key })));

  async function call(
    operation: Operation,
    queue: Queue,
    idempotencyKey: string,
    deadlineMs: number,
    proposal?: unknown,
  ) {
    const now = clock();
    const deadline = Math.min(deadlineMs, now + 5000);
    const requestId = randomUUID();
    const raw = JSON.stringify({
      protocol: PROTOCOL,
      caller: 'qf-jarvis',
      audience: 'quickfurno-core',
      operation,
      requestId,
      idempotencyKey,
      queue,
      issuedAt: new Date(now).toISOString(),
      deadlineAt: new Date(deadline).toISOString(),
      ...(proposal === undefined ? {} : { proposal }),
    });
    const signature = sign(
      null,
      Buffer.from(aarohiCanaryRequestSigningInput(operation, raw, request.keyId)),
      request.key,
    ).toString('base64url');
    const result = await runWithinDeadline(clock, deadline, 5000, (signal) =>
      post(ORIGIN + PATH + operation, {
        method: 'POST',
        body: raw,
        redirect: 'error',
        signal,
        headers: {
          'content-type': 'application/json',
          'x-qfj-key-id': request.keyId,
          'x-qfj-signature': signature,
        },
      }),
    );
    if (result.status !== 200 || Buffer.byteLength(result.raw, 'utf8') > MAX_BYTES)
      throw new Error('aarohi-canary-response-refused');
    const wire = wireSchema.parse(JSON.parse(result.raw) as unknown);
    const key = keys.find((item) => item.keyId === wire.keyId);
    const sig = Buffer.from(wire.signature, 'base64url');
    if (
      key === undefined ||
      Buffer.byteLength(wire.raw, 'utf8') > MAX_BYTES ||
      sig.length !== 64 ||
      sig.toString('base64url') !== wire.signature ||
      !verify(
        null,
        Buffer.from(aarohiCanaryResponseSigningInput(operation, wire.raw, wire.keyId)),
        key.key,
        sig,
      )
    )
      throw new Error('aarohi-canary-response-signature-refused');
    const decoded: unknown = JSON.parse(wire.raw);
    if (JSON.stringify(decoded) !== wire.raw) throw new Error('aarohi-canary-noncanonical');
    const response = responseSchema.parse(decoded);
    const issued = Date.parse(response.issuedAt);
    const expires = Date.parse(response.expiresAt);
    if (
      response.operation !== operation ||
      response.requestId !== requestId ||
      response.idempotencyKey !== idempotencyKey ||
      JSON.stringify(response.queue) !== JSON.stringify(queue) ||
      issued < now - 1000 ||
      issued > clock() + 1000 ||
      expires <= issued ||
      expires <= clock() ||
      expires - issued > 5000 ||
      clock() >= deadline
    )
      throw new Error('aarohi-canary-response-binding-refused');
    return { requestId, payload: response.payload };
  }

  return Object.freeze({
    async process(rawQueue: unknown): Promise<AarohiCanaryOutcome> {
      const parsed = queueSchema.safeParse(rawQueue);
      if (!parsed.success) return 'REFUSED';
      const queue = parsed.data;
      if (queue.senderNumberSha256 !== settings.testNumberSha256) return 'LEGACY';
      const received = Date.parse(queue.receivedAt);
      if (!Number.isFinite(received) || received > clock() + 1000) return 'REFUSED';
      const deadline = received + 20_000;
      // Stable across fresh read nonces, retry and lost acknowledgements.
      const key = digest(PROTOCOL + '\n' + JSON.stringify(queue.binding));
      const teamActionId = digest(key + '\nteam-guidance');
      function complete(receipt: Receipt, proposalSha?: string): AarohiCanaryOutcome {
        if (
          receipt.idempotencyKey !== key ||
          receipt.resultingRevision < queue.binding.expectedRevision ||
          (receipt.teamActionId !== null && receipt.teamActionId !== teamActionId) ||
          (proposalSha !== undefined && receipt.proposalSha256 !== proposalSha)
        )
          return 'INDETERMINATE';
        return receipt.delivery === 'QUEUED' ? 'QUEUED' : 'NO_REPLY';
      }
      const reconcile = () => call('result', queue, key, clock() + 2500);
      try {
        const result = await config.lease.runExclusive(key, async () => {
          let prior: Awaited<ReturnType<typeof reconcile>>;
          try {
            prior = await reconcile();
          } catch {
            return 'RETRYABLE';
          }
          if (prior.payload.outcome === 'COMMITTED') return complete(prior.payload.receipt);
          if (prior.payload.outcome === 'PENDING') return 'RETRYABLE';
          if (prior.payload.outcome !== 'ABSENT' || clock() >= deadline - 3500) return 'REFUSED';

          let material: Awaited<ReturnType<typeof call>>;
          try {
            material = await call('material', queue, key, deadline - 3500);
          } catch {
            return 'RETRYABLE';
          }
          if (material.payload.outcome !== 'MATERIAL') return 'REFUSED';
          const inner = material.payload.wire;
          if (Buffer.byteLength(inner.raw, 'utf8') > 65536) return 'REFUSED';
          const turn = aarohiInboundTurnSchema.safeParse(JSON.parse(inner.raw) as unknown);
          if (
            !turn.success ||
            turn.data.receivedAt !== queue.receivedAt ||
            turn.data.senderNumberSha256 !== queue.senderNumberSha256
          )
            return 'REFUSED';
          // The existing planner verifies the inner independent signature, exact
          // material request ID, account, test hash, stage and Core authority.
          const decision = await lane.plan({
            expected: { ...queue.binding, requestId: material.requestId },
            wire: inner,
            deadlineMs: deadline,
          });
          if (decision.kind !== 'REPLY') return decision.kind;
          if (clock() >= deadline - 250) return 'REFUSED';
          const proposal = {
            proposalId: digest(key + '\nproposal'),
            idempotencyKey: key,
            reply: { kind: 'TEXT', text: decision.text },
            actions: decision.needsTeam
              ? [{ kind: 'REQUEST_TEAM_GUIDANCE', actionId: teamActionId, reason: 'UNRESOLVED' }]
              : [],
          };
          const proposalSha = digest(JSON.stringify(proposal));
          try {
            const committed = await call('commit', queue, key, deadline, {
              ...proposal,
              proposalSha256: proposalSha,
            });
            if (
              committed.payload.outcome !== 'COMMITTED' ||
              committed.payload.receipt.teamActionId !== (decision.needsTeam ? teamActionId : null)
            )
              return 'INDETERMINATE';
            return complete(committed.payload.receipt, proposalSha);
          } catch {
            // An uncertain mutation is reconciled by a read, never repeated.
            try {
              const after = await reconcile();
              if (after.payload.outcome === 'COMMITTED') {
                if (
                  after.payload.receipt.teamActionId !== (decision.needsTeam ? teamActionId : null)
                )
                  return 'INDETERMINATE';
                return complete(after.payload.receipt, proposalSha);
              }
            } catch {
              // No claim of success.
            }
            return 'INDETERMINATE';
          }
        });
        return result ?? 'LOCKED';
      } catch {
        return 'INDETERMINATE';
      }
    },
  });
}
