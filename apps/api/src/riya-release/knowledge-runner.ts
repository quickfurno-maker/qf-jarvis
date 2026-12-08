import type { DatabasePool } from '@qf-jarvis/event-backbone';
import type { KnowledgeEmbeddingPort } from '@qf-jarvis/knowledge-index';
import {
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
