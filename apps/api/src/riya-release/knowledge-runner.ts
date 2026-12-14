import type { DatabasePool } from '@qf-jarvis/event-backbone';
import {
  createHybridKnowledgeRetriever,
  type KnowledgeEmbeddingPort,
} from '@qf-jarvis/knowledge-index';
import { sha256Hex } from '@qf-jarvis/knowledge-ingestion';
import {
  evaluateOwnerRagQuality,
  prepareRagPromotion,
  prepareRagQualityPlan,
  type RagQualityAgent,
  type RagQualityCorpus,
} from '../knowledge-freshness/owner-rag-quality.js';
import {
  OWNER_RAG_MODEL,
  createOwnerRagCandidateStore,
  createPostgresHybridCandidateStore,
  ownerRagVersion,
  readOwnerRagSnapshot,
  promoteOwnerRagRelease,
  type OwnerRagBinding,
  buildStreamingKnowledgeRelease,
  createPostgresKnowledgeIndexWriter,
  type PostgresKnowledgeIndexWriter,
} from '@qf-jarvis/postgres-knowledge-index';

import {
  createRiyaOwnerKnowledgeV1,
  readRiyaOwnerKnowledgeV1Artifact,
  RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import { bindOpenAIV1SealForProduction } from '../quickfurno-whatsapp/openai-production-seal-binding.js';
import {
  knowledgeFailure,
  parseExpectedActiveRevision,
  RIYA_KNOWLEDGE_COMMANDS,
  RIYA_KNOWLEDGE_DIMENSION,
  RIYA_KNOWLEDGE_EMBEDDING_MODEL,
  validHeadSha,
  type RiyaKnowledgeCommand,
  type RiyaKnowledgeReceipt,
} from './knowledge-contract.js';
import { readRiyaKnowledgeSnapshot, verifyRiyaKnowledgeSnapshot } from './knowledge-state.js';
import {
  parseRiyaReleaseAcceptance,
  riyaReleaseJsonSha256,
  type RiyaReleaseAcceptance,
} from './model-contract.js';

export interface RiyaKnowledgeRequest {
  readonly command: RiyaKnowledgeCommand;
  readonly sourceHeadSha: string;
  readonly schemaChecksum: string;
  readonly artifact?: unknown;
  readonly acceptance?: unknown;
  readonly modelSeal?: unknown;
  readonly expectedActiveRevision?: string;
}
export interface RiyaKnowledgePorts {
  readonly pool: DatabasePool;
  readonly assertWorkerHold: () => void;
  readonly createEmbedding: () => KnowledgeEmbeddingPort;
  readonly createWriter?: (pool: DatabasePool) => PostgresKnowledgeIndexWriter;
  readonly now?: () => string;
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
    async activateRelease(revision) {
      hold();
      await writer.activateRelease(revision);
    },
    stageAndPublish() {
      return knowledgeFailure('knowledge-combined-publish-refused');
    },
  };
}

/** Explicit one-shot operator commands; publication never activates or starts a worker. */
export async function runRiyaKnowledgeCommand(
  request: RiyaKnowledgeRequest,
  ports: RiyaKnowledgePorts,
): Promise<RiyaKnowledgeReceipt> {
  const now = ports.now ?? (() => new Date().toISOString());
  if (!RIYA_KNOWLEDGE_COMMANDS.includes(request.command) || !validHeadSha(request.sourceHeadSha)) {
    knowledgeFailure('knowledge-command-invalid');
  }
  const writes = request.command === 'publish' || request.command === 'activate';
  const records =
    request.command === 'preflight' ? [] : readRiyaOwnerKnowledgeV1Artifact(request.artifact);
  let acceptance: RiyaReleaseAcceptance | undefined;
  if (writes || request.acceptance !== undefined) {
    try {
      acceptance = parseRiyaReleaseAcceptance(request.acceptance, request.sourceHeadSha, now());
    } catch {
      knowledgeFailure('knowledge-acceptance-invalid');
    }
  }
  let expectedActive: string | null = null;
  if (request.command === 'activate') {
    expectedActive = parseExpectedActiveRevision(request.expectedActiveRevision);
    const bound = bindOpenAIV1SealForProduction(
      request.modelSeal,
      request.sourceHeadSha,
      RIYA_OWNER_KNOWLEDGE_V1_REVISION,
    );
    if (!bound.ok) knowledgeFailure('knowledge-model-seal-refused');
  }
  if (writes) ports.assertWorkerHold();
  const ids = records.map((record) => record.id);
  const before = await readRiyaKnowledgeSnapshot(ports.pool, request.schemaChecksum, writes, ids);
  let after = before;
  let result: RiyaKnowledgeReceipt['result'] = 'PREFLIGHT_OK';
  let verified = { documents: before.members.length, chunks: 0, approvedAt: null as string | null };
  if (request.command !== 'preflight') {
    verified = verifyRiyaKnowledgeSnapshot(
      before,
      request.artifact,
      acceptance?.acceptedAt,
      request.command !== 'publish',
      now(),
    );
  }
  if (request.command === 'verify') result = 'VERIFIED';
  if (request.command === 'publish') {
    if (acceptance === undefined) knowledgeFailure('knowledge-acceptance-invalid');
    if (before.release?.state === 'SEALED') {
      result = 'ALREADY_SEALED';
    } else {
      ports.assertWorkerHold();
      const embedding = ports.createEmbedding();
      if (
        embedding.modelRef !== RIYA_KNOWLEDGE_EMBEDDING_MODEL ||
        embedding.dimension !== RIYA_KNOWLEDGE_DIMENSION ||
        embedding.executionClass !== 'HOSTED'
      )
        knowledgeFailure('knowledge-embedding-model-mismatch');
      const writer = guardedWriter(
        (ports.createWriter ?? createPostgresKnowledgeIndexWriter)(ports.pool),
        ports.assertWorkerHold,
      );
      const published = await buildStreamingKnowledgeRelease({
        revision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
        sources: createRiyaOwnerKnowledgeV1(acceptance.acceptedAt, request.artifact),
        embedding: {
          modelRef: embedding.modelRef,
          dimension: embedding.dimension,
          executionClass: embedding.executionClass,
          async embed(texts) {
            ports.assertWorkerHold();
            return embedding.embed(texts);
          },
        },
        writer,
        maxDocumentsPerStage: 11,
        maxSourceCharsPerStage: 2_000_000,
        activateAfterSeal: false,
      });
      if (
        published.activated ||
        published.sourceDocumentsRead !== 11 ||
        published.documentsPublished !== 11 ||
        published.chunksStaged !== 11
      ) {
        knowledgeFailure('knowledge-publication-result-invalid');
      }
      after = await readRiyaKnowledgeSnapshot(ports.pool, request.schemaChecksum, true, ids);
      verified = verifyRiyaKnowledgeSnapshot(
        after,
        request.artifact,
        acceptance.acceptedAt,
        true,
        now(),
      );
      if (after.activeRevision !== before.activeRevision)
        knowledgeFailure('knowledge-active-revision-changed-during-publish');
      result = 'PUBLISHED_INACTIVE';
    }
  }
  if (request.command === 'activate') {
    if (before.activeRevision !== expectedActive)
      knowledgeFailure('knowledge-active-revision-precondition-failed');
    ports.assertWorkerHold();
    // The operator must be exclusive: the existing writer does not provide a CAS activation API.
    if (before.activeRevision !== RIYA_OWNER_KNOWLEDGE_V1_REVISION) {
      const writer = guardedWriter(
        (ports.createWriter ?? createPostgresKnowledgeIndexWriter)(ports.pool),
        ports.assertWorkerHold,
      );
      await writer.activateRelease(RIYA_OWNER_KNOWLEDGE_V1_REVISION);
    }
    after = await readRiyaKnowledgeSnapshot(ports.pool, request.schemaChecksum, true, ids);
    verified = verifyRiyaKnowledgeSnapshot(
      after,
      request.artifact,
      acceptance?.acceptedAt,
      true,
      now(),
    );
    if (after.activeRevision !== RIYA_OWNER_KNOWLEDGE_V1_REVISION)
      knowledgeFailure('knowledge-activation-verification-failed');
    result = 'ACTIVATED';
  }
  if (writes) ports.assertWorkerHold();
  return {
    schemaVersion: 1,
    command: request.command,
    result,
    sourceHeadSha: request.sourceHeadSha,
    knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
    corpusSha256: RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
    embeddingModelRef: RIYA_KNOWLEDGE_EMBEDDING_MODEL,
    embeddingDimension: RIYA_KNOWLEDGE_DIMENSION,
    schemaChecksum: after.schemaChecksum,
    databaseRole: after.role,
    activeRevisionBefore: before.activeRevision,
    activeRevisionAfter: after.activeRevision,
    releaseState: after.release?.state ?? 'ABSENT',
    documents: verified.documents,
    chunks: verified.chunks,
    acceptedAt: verified.approvedAt,
    acceptanceSha256: acceptance === undefined ? null : riyaReleaseJsonSha256(acceptance),
    completedAt: now(),
    workerHoldRequired: writes,
    workerStarted: false,
  };
}

export interface RagQualityRequest {
  readonly enabled?: boolean;
  readonly command: 'rag-evaluate' | 'rag-promote';
  readonly agent: RagQualityAgent;
  readonly sourceHeadSha: string;
  readonly revision: string;
  readonly schemaChecksum: string;
  readonly golden: unknown;
  readonly acceptance: unknown;
  readonly riyaArtifact?: unknown;
  readonly promotion?: unknown;
}
export async function runRagQualityCommand(request: RagQualityRequest, ports: RiyaKnowledgePorts) {
  if (request.enabled !== true) return { outcome: 'OFF' as const };
  const now = ports.now ?? (() => new Date().toISOString());
  const at = now();
  if (
    (request.command !== 'rag-evaluate' && request.command !== 'rag-promote') ||
    (request.agent === 'RIYA' && request.command !== 'rag-evaluate') ||
    !validHeadSha(request.sourceHeadSha)
  )
    throw new Error('owner-rag-quality-command-refused');
  ports.assertWorkerHold();
  let corpus: RagQualityCorpus;
  let binding: OwnerRagBinding | null = null;
  if (request.agent === 'RIYA') {
    if (request.revision !== RIYA_OWNER_KNOWLEDGE_V1_REVISION)
      throw new Error('owner-rag-riya-revision-refused');
    const records = readRiyaOwnerKnowledgeV1Artifact(request.riyaArtifact);
    const snapshot = await readRiyaKnowledgeSnapshot(
      ports.pool,
      request.schemaChecksum,
      false,
      records.map((record) => record.id),
    );
    const verified = verifyRiyaKnowledgeSnapshot(
      snapshot,
      request.riyaArtifact,
      undefined,
      true,
      at,
    );
    if (snapshot.activeRevision !== request.revision || verified.approvedAt === null)
      throw new Error('owner-rag-riya-active-refused');
    const documents = createRiyaOwnerKnowledgeV1(verified.approvedAt, request.riyaArtifact);
    corpus = {
      agent: 'RIYA',
      revision: request.revision,
      corpusSha256: RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
      version: 1,
      sourceRevision: 'owner-approved-2026-12-07.v1',
      records: documents.map((document) => {
        if (document.payload.kind !== 'TEXT') throw new Error('owner-rag-riya-document-refused');
        return {
          id: document.knowledgeId,
          text: document.payload.text,
          sourceRef: document.sourceRef,
        };
      }),
    };
  } else {
    const snapshot = await readOwnerRagSnapshot(ports.pool, request.agent, request.revision);
    binding = snapshot.binding;
    if (binding === null || binding.sourceHeadSha !== request.sourceHeadSha)
      throw new Error('owner-rag-quality-source-refused');
    corpus = {
      agent: request.agent,
      revision: binding.revision,
      corpusSha256: binding.corpusSha256,
      version: ownerRagVersion(binding.agent, binding.revision),
      sourceRevision: binding.revision,
      records: snapshot.records,
    };
  }
  const evaluationInput = {
    golden: request.golden,
    acceptance: request.acceptance,
    corpus,
    sourceHeadSha: request.sourceHeadSha,
    now: at,
  };
  const plan = prepareRagQualityPlan(evaluationInput);
  const proof =
    request.command === 'rag-promote'
      ? prepareRagPromotion({
          acceptance: request.promotion,
          corpus,
          sourceHeadSha: request.sourceHeadSha,
          planSha256: plan.planSha256,
          now: at,
        })
      : null;
  if (proof !== null && Date.parse(proof.acceptedAt) < Date.parse(plan.plan.acceptedAt))
    throw new Error('owner-rag-promotion-time-refused');
  ports.assertWorkerHold();
  const embedding = ports.createEmbedding();
  if (
    embedding.modelRef !== OWNER_RAG_MODEL ||
    embedding.dimension !== 1536 ||
    embedding.executionClass !== 'HOSTED'
  )
    throw new Error('owner-rag-quality-embedding-refused');
  const store =
    binding === null
      ? createPostgresHybridCandidateStore(ports.pool, request.revision)
      : createOwnerRagCandidateStore(ports.pool, binding, 'EVALUATION');
  const retriever = createHybridKnowledgeRetriever({ embedding, store });
  const report = await evaluateOwnerRagQuality({
    ...evaluationInput,
    async retrieve(query) {
      ports.assertWorkerHold();
      return retriever.retrieve(query);
    },
  });
  const reportSha256 = sha256Hex(JSON.stringify(report));
  if (!report.passed) return { outcome: 'QUALITY_REFUSED' as const, report, reportSha256 };
  if (proof !== null && binding !== null) {
    ports.assertWorkerHold();
    await promoteOwnerRagRelease(
      ports.pool,
      binding,
      proof.expectedCurrent,
      reportSha256,
      ports.assertWorkerHold,
    );
    const after = await readOwnerRagSnapshot(ports.pool, binding.agent);
    if (after.pointer.current !== binding.revision || after.pointer.qualitySha256 !== reportSha256)
      throw new Error('owner-rag-promotion-verification-refused');
    return {
      outcome: 'PROMOTED' as const,
      report,
      reportSha256,
      pointer: after.pointer,
      workerStarted: false,
    };
  }
  return { outcome: 'QUALITY_PASSED' as const, report, reportSha256, workerStarted: false };
}
