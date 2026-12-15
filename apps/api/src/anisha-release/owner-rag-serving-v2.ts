import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  createHybridKnowledgeRetriever,
  createHybridKnowledgeSearchRequest,
  type HybridKnowledgeRetrievalResult,
  type HybridKnowledgeSearchRequest,
  type KnowledgeEmbeddingPort,
} from '@qf-jarvis/knowledge-index';
import {
  createOwnerRagCandidateStore,
  ownerRagCorpusSha,
  ownerRagSha,
  ownerRagVersion,
  readOwnerRagSnapshot,
  OWNER_RAG_MODEL,
  OWNER_RAG_SCOPE,
  type OwnerRagBinding,
  type OwnerRagSnapshot,
} from '@qf-jarvis/postgres-knowledge-index';

const isAborted = (signal: AbortSignal) => signal.aborted;
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const ragId = z.string().regex(/^anisha\.quickfurno\.rag\.[a-z0-9.-]{1,100}$/u);
const policyId = z.string().regex(/^anisha\.quickfurno\.v2\.faq\.[a-z0-9.-]{1,100}$/u);
/** This pin is part of the independently reviewed V2 companion seal, never a
 * user-controlled or database-controlled policy mapping. An empty projection
 * explicitly marks an approved record as not safe for sentence projection. */
export const anishaOwnerRagPinSchema = z
  .strictObject({
    revision: z
      .string()
      .regex(/^knowledge\.quickfurno\.anisha\.rag\.owner\.v[1-9][0-9]{0,5}\.[0-9]{8}$/u),
    corpusSha256: sha,
    acceptanceSha256: sha,
    qualitySha256: sha,
    topK: z.number().int().min(1).max(16),
    mapping: z
      .array(
        z.strictObject({
          recordId: ragId,
          policyIds: z.array(policyId).max(8),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine(
    (pin) =>
      new Set(pin.mapping.map((row) => row.recordId)).size === pin.mapping.length &&
      pin.mapping.every((row) => new Set(row.policyIds).size === row.policyIds.length) &&
      pin.mapping.some((row) => row.policyIds.length > 0),
  );
export type AnishaOwnerRagPin = z.infer<typeof anishaOwnerRagPinSchema>;

function matches(
  snapshot: OwnerRagSnapshot,
  pin: AnishaOwnerRagPin,
  sourceHeadSha: string,
): snapshot is OwnerRagSnapshot & { binding: OwnerRagBinding } {
  const binding = snapshot.binding;
  const ids = new Set(snapshot.records.map((row) => row.id));
  return (
    snapshot.releaseState === 'SEALED' &&
    snapshot.pointer.current === pin.revision &&
    snapshot.pointer.qualitySha256 === pin.qualitySha256 &&
    binding !== null &&
    binding.agent === 'ANISHA' &&
    binding.revision === pin.revision &&
    binding.sourceHeadSha === sourceHeadSha &&
    binding.corpusSha256 === pin.corpusSha256 &&
    binding.acceptanceSha256 === pin.acceptanceSha256 &&
    binding.recordCount === snapshot.records.length &&
    ids.size === snapshot.records.length &&
    ownerRagCorpusSha(snapshot.records) === pin.corpusSha256 &&
    pin.mapping.length === ids.size &&
    pin.mapping.every((row) => ids.has(row.recordId))
  );
}

/** Read-only, no promotions, no new approval, no unreviewed text to the model.
 * Only the authenticated VENDOR runtime can use this lane. No cross-agent,
 * prospect, stale-pointer or semantic-cache fallback. */
export function createAnishaOwnerRagReader(input: {
  readonly pin: AnishaOwnerRagPin;
  readonly sourceHeadSha: string;
  readonly clock: () => number;
  readonly snapshot: () => Promise<OwnerRagSnapshot>;
  readonly retrieve: (
    binding: OwnerRagBinding,
    request: HybridKnowledgeSearchRequest,
  ) => Promise<HybridKnowledgeRetrievalResult>;
}) {
  const pin = anishaOwnerRagPinSchema.parse(input.pin);
  return async (message: string, signal: AbortSignal): Promise<readonly string[] | null> => {
    try {
      if (isAborted(signal) || !message || message.length > 600) return null;
      const before = await input.snapshot();
      if (isAborted(signal) || !matches(before, pin, input.sourceHeadSha)) return null;
      const result = await input.retrieve(
        before.binding,
        createHybridKnowledgeSearchRequest({
          requestId: 'anisha-rag.' + randomUUID(),
          tenantId: 'quickfurno',
          agentScope: OWNER_RAG_SCOPE.ANISHA.scope,
          purpose: OWNER_RAG_SCOPE.ANISHA.purpose,
          dataClass: 'HOSTED_ALLOWED',
          asOf: new Date(input.clock()).toISOString(),
          queryText: message,
          candidatePool: 64,
          maxResults: pin.topK,
          maxContentChars: 64000,
        }),
      );
      if (
        isAborted(signal) ||
        !result.ok ||
        result.hits.length === 0 ||
        result.hits.length > pin.topK
      )
        return null;
      const rows = new Map(before.records.map((row) => [row.id, row]));
      const mapping = new Map(pin.mapping.map((row) => [row.recordId, row.policyIds]));
      const version = ownerRagVersion('ANISHA', pin.revision);
      const seen = new Set<string>();
      const ids = new Set<string>();
      for (const hit of result.hits) {
        const row = rows.get(hit.parentKnowledgeId);
        const allowed = mapping.get(hit.parentKnowledgeId);
        if (
          row === undefined ||
          allowed === undefined ||
          seen.has(hit.parentKnowledgeId) ||
          hit.parentVersion !== version ||
          hit.content !== row.text ||
          hit.citation.knowledgeId !== hit.chunkId ||
          hit.citation.version !== 1 ||
          hit.citation.sourceRevision !== pin.revision ||
          hit.citation.sourceRef !== row.sourceRef ||
          hit.citation.contentDigest !== ownerRagSha(hit.content)
        )
          return null;
        seen.add(hit.parentKnowledgeId);
        for (const id of allowed) ids.add(id);
      }
      // The active store also rechecks the binding. Refuse a promotion or rollback
      // between the read and retrieval instead of answering with stale knowledge.
      const after = await input.snapshot();
      if (isAborted(signal) || !matches(after, pin, input.sourceHeadSha) || ids.size === 0)
        return null;
      return Object.freeze([...ids]);
    } catch {
      return null;
    }
  };
}
export function createPostgresAnishaOwnerRagReader(input: {
  readonly pin: AnishaOwnerRagPin;
  readonly sourceHeadSha: string;
  readonly clock: () => number;
  readonly pool: Parameters<typeof readOwnerRagSnapshot>[0];
  readonly embedding: KnowledgeEmbeddingPort;
}) {
  if (input.embedding.modelRef !== OWNER_RAG_MODEL || input.embedding.executionClass !== 'HOSTED')
    throw new Error('anisha-rag-embedding-refused');
  return createAnishaOwnerRagReader({
    pin: input.pin,
    sourceHeadSha: input.sourceHeadSha,
    clock: input.clock,
    snapshot: () => readOwnerRagSnapshot(input.pool, 'ANISHA'),
    retrieve: (binding, request) =>
      createHybridKnowledgeRetriever({
        embedding: input.embedding,
        store: createOwnerRagCandidateStore(input.pool, binding, 'ACTIVE'),
      }).retrieve(request),
  });
}
