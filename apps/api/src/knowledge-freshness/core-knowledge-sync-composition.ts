import { createCoreAgentKnowledgeReleasePipeline } from './core-agent-release-pipeline.js';
import { createCoreKnowledgeCatalogueService } from './core-knowledge-catalogue-service.js';
import { createCoreKnowledgeExportConsumer } from './core-knowledge-export.js';
import { createCoreKnowledgeSyncJob } from './core-knowledge-sync-job.js';

type CatalogueInput = Parameters<typeof createCoreKnowledgeCatalogueService>[0];
type PipelineInput = Parameters<typeof createCoreAgentKnowledgeReleasePipeline>[0];
type JobInput = Parameters<typeof createCoreKnowledgeSyncJob>[0];

export const CORE_KNOWLEDGE_SYNC_COMPOSITION_DEFAULT_ENABLED = false;

/** Source-only composition with two independent, default-OFF switches. The
 * short catalogue transaction is never held open during golden inference or
 * embedding. Policy preparation and final build reverify the same signed
 * checkpoint; no alternate source, checkpoint reset, or active-pointer port.
 * No timers, credentials, live provider or DB connections are created here. */
export function createCoreKnowledgeSyncComposition(input: {
  readonly catalogueEnabled?: boolean;
  readonly policySyncEnabled?: boolean;
  readonly source: CatalogueInput['source'];
  readonly store: CatalogueInput['store'];
  readonly builder: PipelineInput['builder'];
  readonly job: Omit<JobInput, 'enabled' | 'consumer' | 'pipeline'>;
}) {
  const catalogueEnabled = input.catalogueEnabled === true;
  const policySyncEnabled = input.policySyncEnabled === true;
  if (policySyncEnabled && !catalogueEnabled)
    throw new Error('core-policy-sync-requires-catalogue');
  const catalogue = createCoreKnowledgeCatalogueService({
    enabled: catalogueEnabled,
    source: input.source,
    store: input.store,
  });
  const reader = createCoreKnowledgeExportConsumer({
    enabled: policySyncEnabled,
    keys: input.source.responseKeys,
    clock: input.source.clock,
    source: { readCurrent: () => Promise.reject(new Error('core-sync-read-only-checkpoint')) },
    checkpoint: {
      read: () => input.store.read(),
      compareAndSet: () => Promise.resolve(false),
    },
  });
  const pipeline = createCoreAgentKnowledgeReleasePipeline({
    enabled: policySyncEnabled,
    consumer: reader,
    clock: input.source.clock,
    builder: input.builder,
  });
  const job = createCoreKnowledgeSyncJob({
    ...input.job,
    enabled: policySyncEnabled,
    pipeline,
    consumer: {
      async sync() {
        const refreshed = await catalogue.refresh();
        return refreshed === 'LOCKED' ? 'HOLD' : refreshed;
      },
    },
  });
  return Object.freeze({
    catalogue,
    syncPolicies: job.run,
  });
}
