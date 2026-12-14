import {
  OWNER_RAG_MODEL,
  readOwnerRagSnapshot,
  registerOwnerRagRelease,
  rollbackOwnerRagRelease,
  type OwnerRagAgent,
  buildStreamingKnowledgeRelease,
  createPostgresKnowledgeIndexWriter,
  type PostgresKnowledgeIndexWriter,
} from '@qf-jarvis/postgres-knowledge-index';
import {
  activateVendorLane,
  readVendorLane,
  VENDOR_CHUNKING,
  VENDOR_EMBEDDING_MODEL,
  VENDOR_FAQ_COUNT,
  vendorStoredDigest,
  type VendorReleaseSnapshot,
} from '@qf-jarvis/postgres-knowledge-index/vendor-release';
import type { KnowledgeEmbeddingPort } from '@qf-jarvis/knowledge-index';
import type { DatabasePool } from '@qf-jarvis/event-backbone';
import {
  OWNER_RAG_CHUNKING,
  diffOwnerRag,
  prepareOwnerRagInput,
  prepareOwnerRagRollback,
} from '../knowledge-freshness/owner-rag-input.js';
import {
  prepareAcceptedVendorFaq,
  evaluateAcceptedFaq,
  createReviewedFaqSeal,
  vendorReleaseBinding,
} from './faq-contract.js';

export type AnishaKnowledgeCommand =
  'preflight' | 'publish' | 'verify' | 'evaluate' | 'seal' | 'activate';
export interface AnishaKnowledgeRequest {
  readonly command: AnishaKnowledgeCommand;
  readonly sourceHeadSha: string;
  readonly artifact?: unknown;
  readonly acceptance?: unknown;
  readonly evidence?: unknown;
  readonly review?: unknown;
  readonly seal?: unknown;
  readonly expectedPrior?: string | null;
}
export interface AnishaKnowledgePorts {
  readonly pool: DatabasePool;
  readonly assertHold: () => void;
  readonly createEmbedding: () => KnowledgeEmbeddingPort;
  readonly now?: () => string;
}
function verifySnapshot(
  snapshot: VendorReleaseSnapshot,
  prepared: ReturnType<typeof prepareAcceptedVendorFaq>,
  sealed: boolean,
): void {
  const expected = new Map(prepared.records.map((r) => [r.id, r.text]));
  if (
    snapshot.records.some((r) => expected.get(r.id) !== r.text) ||
    (snapshot.records.length > 0 && snapshot.approvedAt !== prepared.acceptance.acceptedAt) ||
    (sealed &&
      (snapshot.releaseState !== 'SEALED' ||
        snapshot.documentCount !== VENDOR_FAQ_COUNT ||
        snapshot.records.length !== VENDOR_FAQ_COUNT ||
        vendorStoredDigest(snapshot.records) !== prepared.storedSha256))
  )
    throw new Error('vendor-knowledge-verification-refused');
}
function guardedWriter(
  writer: PostgresKnowledgeIndexWriter,
  hold: () => void,
): PostgresKnowledgeIndexWriter {
  return {
    embeddingCache: writer.embeddingCache,
    async beginRelease(revision, model) {
      hold();
      await writer.beginRelease(revision, model);
    },
    async stage(batch) {
      hold();
      return writer.stage(batch);
    },
    async addReleaseDocuments(revision, refs) {
      hold();
      await writer.addReleaseDocuments(revision, refs);
    },
    async sealRelease(revision) {
      hold();
      return writer.sealRelease(revision);
    },
    activateRelease() {
      throw new Error('vendor-knowledge-riya-pointer-refused');
    },
    stageAndPublish() {
      throw new Error('vendor-knowledge-combined-publication-refused');
    },
  };
}
export async function runAnishaKnowledgeCommand(
  request: AnishaKnowledgeRequest,
  ports: AnishaKnowledgePorts,
) {
  const now = ports.now ?? (() => new Date().toISOString());
  if (
    !['preflight', 'publish', 'verify', 'evaluate', 'seal', 'activate'].includes(request.command) ||
    !/^[0-9a-f]{40}$/u.test(request.sourceHeadSha)
  )
    throw new Error('vendor-knowledge-source-invalid');
  const writes = request.command === 'publish' || request.command === 'activate';
  if (writes) ports.assertHold();
  // The placeholder must fail before acquiring embedding or attempting mutation.
  const prepared =
    request.command === 'preflight'
      ? undefined
      : prepareAcceptedVendorFaq(
          request.artifact,
          request.acceptance,
          request.sourceHeadSha,
          now(),
        );
  const before = await readVendorLane(ports.pool, prepared?.acceptance.knowledgeRevision, writes);
  if (prepared !== undefined)
    verifySnapshot(before, prepared, !['publish'].includes(request.command));
  let after = before;
  let result = 'PREFLIGHT_OK';
  let output: unknown;
  if (request.command !== 'preflight' && prepared === undefined)
    throw new Error('vendor-knowledge-acceptance-required');
  if (request.command === 'publish' && prepared !== undefined) {
    if (before.releaseState === 'SEALED') result = 'ALREADY_SEALED';
    else {
      ports.assertHold();
      const embedding = ports.createEmbedding();
      if (
        embedding.modelRef !== VENDOR_EMBEDDING_MODEL ||
        embedding.dimension !== 1536 ||
        embedding.executionClass !== 'HOSTED'
      )
        throw new Error('vendor-knowledge-embedding-model-mismatch');
      const published = await buildStreamingKnowledgeRelease({
        revision: prepared.acceptance.knowledgeRevision,
        sources: prepared.sources,
        embedding: {
          modelRef: embedding.modelRef,
          dimension: embedding.dimension,
          executionClass: embedding.executionClass,
          async embed(texts) {
            ports.assertHold();
            return embedding.embed(texts);
          },
        },
        writer: guardedWriter(createPostgresKnowledgeIndexWriter(ports.pool), ports.assertHold),
        chunking: VENDOR_CHUNKING,
        maxDocumentsPerStage: VENDOR_FAQ_COUNT,
        activateAfterSeal: false,
      });
      if (
        published.activated ||
        published.documentsPublished !== VENDOR_FAQ_COUNT ||
        published.chunksStaged !== VENDOR_FAQ_COUNT
      )
        throw new Error('vendor-knowledge-publication-refused');
      after = await readVendorLane(ports.pool, prepared.acceptance.knowledgeRevision, true);
      result = 'PUBLISHED_INACTIVE';
    }
    verifySnapshot(after, prepared, true);
    if (after.active?.revision !== before.active?.revision)
      throw new Error('vendor-knowledge-unexpected-activation');
  }
  if (request.command === 'verify') result = 'VERIFIED';
  if (request.command === 'evaluate' && prepared !== undefined) {
    output = evaluateAcceptedFaq(prepared, now());
    result = 'FAQ_EVALUATED';
  }
  if (request.command === 'seal' && prepared !== undefined) {
    output = createReviewedFaqSeal(prepared, request.evidence, request.review, now());
    result = 'FAQ_SEALED';
  }
  if (request.command === 'activate' && prepared !== undefined) {
    if (request.expectedPrior === undefined)
      throw new Error('vendor-knowledge-expected-prior-required');
    const binding = vendorReleaseBinding(
      prepared,
      request.evidence,
      request.review,
      request.seal,
      now(),
    );
    await activateVendorLane(
      ports.pool,
      binding,
      request.expectedPrior,
      prepared.records,
      ports.assertHold,
    );
    after = await readVendorLane(ports.pool, prepared.acceptance.knowledgeRevision, true);
    verifySnapshot(after, prepared, true);
    result = 'ACTIVATED';
  }
  if (after.riyaActiveRevision !== before.riyaActiveRevision)
    throw new Error('vendor-knowledge-riya-pointer-changed');
  if (writes) ports.assertHold();
  return {
    protocol: 'qfj.anisha.knowledge-receipt.v1',
    command: request.command,
    result,
    sourceHeadSha: request.sourceHeadSha,
    vendorRevision: prepared?.acceptance.knowledgeRevision ?? null,
    corpusSha256: prepared?.acceptance.corpusSha256 ?? null,
    storedSha256: prepared?.storedSha256 ?? null,
    acceptanceSha256: prepared?.acceptanceSha256 ?? null,
    schemaChecksum: after.schemaChecksum,
    role: after.role,
    documents: after.records.length,
    riyaActiveRevisionBefore: before.riyaActiveRevision,
    riyaActiveRevisionAfter: after.riyaActiveRevision,
    vendorActiveRevisionBefore: before.active?.revision ?? null,
    vendorActiveRevisionAfter: after.active?.revision ?? null,
    releaseState: after.releaseState,
    workerStarted: false,
    completedAt: now(),
    ...(output === undefined ? {} : { output }),
  };
}

export interface OwnerRagRequest {
  readonly enabled?: boolean;
  readonly command: 'rag-dry-run' | 'rag-stage' | 'rag-rollback';
  readonly agent: OwnerRagAgent;
  readonly sourceHeadSha: string;
  readonly artifact?: unknown;
  readonly acceptance: unknown;
}
export async function runOwnerRagCommand(request: OwnerRagRequest, ports: AnishaKnowledgePorts) {
  if (request.enabled !== true) return { outcome: 'OFF' as const };
  const now = ports.now ?? (() => new Date().toISOString());
  if (request.command === 'rag-rollback') {
    const proof = prepareOwnerRagRollback({ ...request, now: now() });
    ports.assertHold();
    await rollbackOwnerRagRelease(
      ports.pool,
      request.agent,
      proof.current,
      proof.previous,
      ports.assertHold,
    );
    const after = await readOwnerRagSnapshot(ports.pool, request.agent);
    if (after.pointer.current !== proof.previous) throw new Error('owner-rag-rollback-refused');
    return {
      outcome: 'ROLLED_BACK' as const,
      agent: request.agent,
      pointer: after.pointer,
      workerStarted: false,
    };
  }
  if (request.command !== 'rag-dry-run' && request.command !== 'rag-stage')
    throw new Error('owner-rag-command-refused');
  const prepared = prepareOwnerRagInput({ ...request, artifact: request.artifact, now: now() });
  const before = await readOwnerRagSnapshot(ports.pool, request.agent);
  const diff = diffOwnerRag(before.records, prepared.records);
  if (request.command === 'rag-dry-run') {
    return {
      outcome: 'DRY_RUN' as const,
      binding: prepared.binding,
      pointer: before.pointer,
      diff,
      workerStarted: false,
    };
  }
  ports.assertHold();
  const target = await readOwnerRagSnapshot(
    ports.pool,
    request.agent,
    prepared.binding.revision,
    true,
  );
  if (target.binding === null && target.releaseState !== 'SEALED') {
    const embedding = ports.createEmbedding();
    if (
      embedding.modelRef !== OWNER_RAG_MODEL ||
      embedding.dimension !== 1536 ||
      embedding.executionClass !== 'HOSTED'
    )
      throw new Error('owner-rag-embedding-refused');
    const result = await buildStreamingKnowledgeRelease({
      revision: prepared.binding.revision,
      sources: prepared.documents,
      embedding: {
        modelRef: embedding.modelRef,
        dimension: embedding.dimension,
        executionClass: embedding.executionClass,
        async embed(texts) {
          ports.assertHold();
          return embedding.embed(texts);
        },
      },
      writer: guardedWriter(createPostgresKnowledgeIndexWriter(ports.pool), ports.assertHold),
      chunking: OWNER_RAG_CHUNKING,
      activateAfterSeal: false,
    });
    if (
      result.activated ||
      result.documentsPublished !== prepared.binding.recordCount ||
      result.chunksStaged !== prepared.binding.recordCount
    )
      throw new Error('owner-rag-stage-refused');
  }
  await registerOwnerRagRelease(ports.pool, prepared.binding, ports.assertHold);
  const after = await readOwnerRagSnapshot(ports.pool, request.agent, prepared.binding.revision);
  if (
    JSON.stringify(after.binding) !== JSON.stringify(prepared.binding) ||
    JSON.stringify(after.pointer) !== JSON.stringify(before.pointer)
  )
    throw new Error('owner-rag-stage-verification-refused');
  return {
    outcome: 'SEALED_INACTIVE' as const,
    binding: prepared.binding,
    pointer: after.pointer,
    diff,
    workerStarted: false,
  };
}
