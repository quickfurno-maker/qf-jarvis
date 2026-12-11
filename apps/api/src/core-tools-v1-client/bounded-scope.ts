import { z } from 'zod';
import {
  bindingSchema,
  registry,
  responseSchema,
  verifyJourneyProjection,
  MAX_DEADLINE_MS,
  type CoreToolBinding,
  type CoreToolResponse,
  type createCoreToolsClient,
} from '@qf-jarvis/core-tools-v1';
import { modelJourneyProjection } from '../anisha-release/conversation-v2.js';

export const CORE_TOOL_LOOP_DEFAULT_ENABLED = false;
export const MAX_CORE_TOOL_STEPS = 3;
export const coreLoopSelectionSchema = z.discriminatedUnion('toolId', [
  z.strictObject({
    toolId: z.literal('READ_VENDOR_JOURNEY'),
    parameters: registry.READ_VENDOR_JOURNEY.parameters,
  }),
  z.strictObject({
    toolId: z.literal('REQUEST_PACK_CARDS'),
    parameters: registry.REQUEST_PACK_CARDS.parameters,
  }),
  z.strictObject({
    toolId: z.literal('OPEN_SUPPORT_TICKET'),
    parameters: registry.OPEN_SUPPORT_TICKET.parameters,
  }),
  z.strictObject({
    toolId: z.literal('REQUEST_TEAM_CALLBACK'),
    parameters: registry.REQUEST_TEAM_CALLBACK.parameters,
  }),
  z.strictObject({
    toolId: z.literal('OPEN_LEAD_CLAIM'),
    parameters: registry.OPEN_LEAD_CLAIM.parameters,
  }),
  z.strictObject({
    toolId: z.literal('READ_CLIENT_ENQUIRY_STATUS'),
    parameters: registry.READ_CLIENT_ENQUIRY_STATUS.parameters,
  }),
  z.strictObject({
    toolId: z.literal('READ_CLIENT_CALL_WINDOW'),
    parameters: registry.READ_CLIENT_CALL_WINDOW.parameters,
  }),
]);
export type LoopToolId = z.infer<typeof coreLoopSelectionSchema>['toolId'];
type Refusal =
  'CLOSED' | 'BUDGET' | 'INVALID' | 'SCOPE' | 'DUPLICATE' | 'BUSY' | 'DEADLINE' | 'UNAVAILABLE';
export type CoreLoopResult =
  | { readonly outcome: 'REFUSED'; readonly code: Refusal }
  | { readonly outcome: 'PENDING'; readonly toolId: LoopToolId }
  | { readonly outcome: 'FACT'; readonly toolId: LoopToolId; readonly data: unknown };
const refuse = (code: Refusal): CoreLoopResult => ({ outcome: 'REFUSED', code });
const claimReason = z.enum(['NOT_REACHABLE', 'NOT_NEEDED']);
const claims = z
  .array(
    z.strictObject({
      assignmentRef: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u),
      reasons: z
        .array(claimReason)
        .min(1)
        .max(2)
        .refine((r) => new Set(r).size === r.length),
    }),
  )
  .max(25)
  .refine((rows) => new Set(rows.map((r) => r.assignmentRef)).size === rows.length);

export interface CoreLoopConfig {
  readonly enabled?: boolean;
  readonly flags: Readonly<Partial<Record<LoopToolId, boolean>>>;
  /** From an already authenticated signed Core turn, never model input. */
  readonly verifiedBinding: CoreToolBinding;
  readonly verifiedNumber?: boolean;
  /** A signed turn can contain only eligible own-assignment references. Core rechecks
   * ownership and the four-working-hour window on every proposal.
   */
  readonly eligibleAssignments?: unknown;
  readonly deadlineMs: number;
  readonly clock: () => number;
  /** Must be the existing signed Core client with the authorized bounded POST adapter. */
  readonly client: Pick<ReturnType<typeof createCoreToolsClient>, 'invoke'>;
}
export interface CoreLoopScope {
  readonly available: readonly LoopToolId[];
  readonly claimOptions: readonly {
    alias: string;
    reasons: readonly z.infer<typeof claimReason>[];
  }[];
  readonly deadlineMs: number;
  invoke(selection: unknown): Promise<CoreLoopResult>;
  close(): void;
}
const riyaIds: readonly LoopToolId[] = ['READ_CLIENT_ENQUIRY_STATUS', 'READ_CLIENT_CALL_WINDOW'];
const prospectIds: readonly LoopToolId[] = ['READ_VENDOR_JOURNEY', 'REQUEST_PACK_CARDS'];
const vendorIds: readonly LoopToolId[] = [
  ...prospectIds,
  'OPEN_SUPPORT_TICKET',
  'REQUEST_TEAM_CALLBACK',
  'OPEN_LEAD_CLAIM',
];

function redactReceipt(
  response: CoreToolResponse,
  binding: CoreToolBinding,
  id: LoopToolId,
  now: number,
): CoreLoopResult {
  const parsed = responseSchema.safeParse(response);
  if (!parsed.success) return refuse('UNAVAILABLE');
  const receipt = parsed.data;
  if (
    receipt.toolId !== id ||
    JSON.stringify(bindingSchema.parse(receipt.binding)) !== JSON.stringify(binding) ||
    receipt.outcome === 'ERROR' ||
    receipt.revision !== binding.expectedRevision
  )
    return refuse('UNAVAILABLE');
  if (receipt.outcome === 'PENDING')
    return registry[id].kind === 'PROPOSE'
      ? { outcome: 'PENDING', toolId: id }
      : refuse('UNAVAILABLE');
  if (registry[id].kind !== 'READ') return refuse('UNAVAILABLE');
  const projected = registry[id].data.safeParse(receipt.data);
  if (!projected.success) return refuse('UNAVAILABLE');
  const data = projected.data;
  if (data.readType === 'READ_VENDOR_JOURNEY') {
    const card = verifyJourneyProjection(data.journey, binding.expectedRevision, now);
    return card === null
      ? refuse('UNAVAILABLE')
      : { outcome: 'FACT', toolId: id, data: modelJourneyProjection(card) };
  }
  if (data.readType === 'READ_CLIENT_ENQUIRY_STATUS')
    return { outcome: 'FACT', toolId: id, data: { status: data.status } };
  return { outcome: 'FACT', toolId: id, data: { timeZone: data.timeZone, window: data.window } };
}

/** One closure per authenticated turn. Three attempts total (including malformed or
 * concurrent attempts); no retries and no model-selected subject, endpoint or deadline.
 * Exposes no receipts, identifiers, prices, keys or raw vendor records.
 */
export function createCoreLoopScope(config: CoreLoopConfig): CoreLoopScope | undefined {
  if (config.enabled !== true) return undefined;
  const parsed = bindingSchema.safeParse(config.verifiedBinding);
  const now = config.clock();
  const deadline = Math.min(config.deadlineMs, now + MAX_DEADLINE_MS);
  if (
    !parsed.success ||
    !Number.isSafeInteger(deadline) ||
    !Number.isSafeInteger(now) ||
    deadline <= now
  )
    return undefined;
  const binding = Object.freeze({
    ...parsed.data,
    subject: Object.freeze({ ...parsed.data.subject }),
  }) as CoreToolBinding;
  if (binding.channel !== 'WHATSAPP') return undefined;
  const assignments = claims.safeParse(config.eligibleAssignments ?? []);
  if (!assignments.success) return undefined;
  const isVendor = binding.actor === 'ANISHA' && binding.subject.kind === 'VENDOR';
  const allowed = binding.actor === 'RIYA' ? riyaIds : isVendor ? vendorIds : prospectIds;
  const aliases = new Map(
    (isVendor ? assignments.data : []).map((row, i) => ['claim_' + String(i + 1), row]),
  );
  const available = Object.freeze(
    allowed.filter(
      (id) =>
        config.flags[id] === true &&
        (id !== 'REQUEST_PACK_CARDS' || config.verifiedNumber === true) &&
        (id !== 'OPEN_LEAD_CLAIM' || aliases.size > 0),
    ),
  );
  if (available.length === 0) return undefined;
  const claimOptions = Object.freeze(
    available.includes('OPEN_LEAD_CLAIM')
      ? [...aliases].map(([alias, row]) =>
          Object.freeze({ alias, reasons: Object.freeze([...row.reasons]) }),
        )
      : [],
  );
  let attempts = 0;
  let busy = false;
  let closed = false;
  const isClosed = () => closed;
  const seen = new Set<string>();
  return Object.freeze({
    available,
    claimOptions,
    deadlineMs: deadline,
    close() {
      closed = true;
    },
    async invoke(input: unknown): Promise<CoreLoopResult> {
      if (closed) return refuse('CLOSED');
      if (attempts >= MAX_CORE_TOOL_STEPS) return refuse('BUDGET');
      attempts++;
      if (config.clock() >= deadline) {
        closed = true;
        return refuse('DEADLINE');
      }
      if (busy) return refuse('BUSY');
      const parsedSelection = coreLoopSelectionSchema.safeParse(input);
      if (!parsedSelection.success) return refuse('INVALID');
      const selected = parsedSelection.data;
      if (!available.includes(selected.toolId)) return refuse('SCOPE');
      let selection: unknown = selected;
      if (selected.toolId === 'OPEN_LEAD_CLAIM') {
        const eligible = aliases.get(selected.parameters.assignmentRef);
        if (!eligible?.reasons.includes(selected.parameters.reason)) return refuse('SCOPE');
        selection = {
          toolId: selected.toolId,
          parameters: { assignmentRef: eligible.assignmentRef, reason: selected.parameters.reason },
        };
      }
      const token = JSON.stringify(selection);
      if (seen.has(token)) return refuse('DUPLICATE');
      seen.add(token);
      busy = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const remaining = deadline - config.clock();
        if (remaining <= 0) {
          closed = true;
          return refuse('DEADLINE');
        }
        const result = await Promise.race([
          config.client.invoke(binding, selection, deadline),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(new Error('core-loop-deadline'));
            }, remaining);
          }),
        ]);
        if (isClosed() || config.clock() >= deadline) {
          closed = true;
          return refuse('DEADLINE');
        }
        return redactReceipt(result, binding, selected.toolId, config.clock());
      } catch {
        // No retry after any indeterminate signed proposal. Stop the entire scope.
        closed = true;
        return refuse('UNAVAILABLE');
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        busy = false;
      }
    },
  });
}
