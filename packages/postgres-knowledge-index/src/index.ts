export { POSTGRES_KNOWLEDGE_INDEX_ERROR_CODES, PostgresKnowledgeIndexError } from './errors.js';
export type { PostgresKnowledgeIndexErrorCode } from './errors.js';

export { createPostgresKnowledgeEmbeddingCache } from './embedding-cache.js';
export { applyKnowledgeIndexMigration } from './migration.js';
export type { KnowledgeIndexMigrationResult } from './migration.js';

export { createPostgresKnowledgeIndexWriter } from './writer.js';
export type {
  KnowledgeDocumentRef,
  KnowledgeIndexStageResult,
  KnowledgeIndexPublishResult,
  KnowledgeReleaseSealResult,
  PostgresKnowledgeIndexWriter,
} from './writer.js';

export {
  assertPostgresKnowledgeReleaseReady,
  createPostgresHybridCandidateStore,
  createOwnerRagCandidateStore,
} from './store.js';

export { pruneInactiveKnowledgeReleases } from './maintenance.js';
export type { KnowledgeReleasePruneResult } from './maintenance.js';

export { buildStreamingKnowledgeRelease } from './publisher.js';
export type {
  StreamingKnowledgeReleaseOptions,
  StreamingKnowledgeReleaseResult,
} from './publisher.js';

export {
  OWNER_RAG_MODEL,
  OWNER_RAG_SCOPE,
  ownerRagSha,
  ownerRagCorpusSha,
  ownerRagVersion,
  readOwnerRagSnapshot,
  registerOwnerRagRelease,
  promoteOwnerRagRelease,
  rollbackOwnerRagRelease,
} from './owner-rag-release.js';
export type {
  OwnerRagAgent,
  OwnerRagBinding,
  OwnerRagRecord,
  OwnerRagPointer,
  OwnerRagSnapshot,
} from './owner-rag-release.js';
