import {
  createCoreKnowledgeExportConsumer,
  createCoreKnowledgeExportSource,
  type CoreKnowledgeExportCheckpoint,
} from './core-knowledge-export.js';

export const CORE_KNOWLEDGE_CATALOGUE_DEFAULT_ENABLED = false;
export const CORE_KNOWLEDGE_CATALOGUE_POLL_MS = 30_000;

type ConsumerInput = Parameters<typeof createCoreKnowledgeExportConsumer>[0];
type SourceInput = Parameters<typeof createCoreKnowledgeExportSource>[0];
type RefreshResult = 'OFF' | 'ACCEPTED' | 'UNCHANGED' | 'HOLD' | 'LOCKED';

export interface CoreCatalogueStore {
  read: CoreKnowledgeExportCheckpoint['read'];
  withCheckpoint<T>(
    work: (checkpoint: CoreKnowledgeExportCheckpoint) => Promise<T>,
  ): Promise<T | null>;
}

function waitForNextPoll(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    const onAbort = () => {
      done();
    };
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      resolve();
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Explicit source/read-side composition. No background work starts on creation.
 * The short refresh cycle is separate from the potentially slow policy release review.
 * The supplied store must hold its exclusive cross-process lock and CAS on the same
 * durable transaction. No active release pointer, embedding or model is involved.
 */
export function createCoreKnowledgeCatalogueService(input: {
  readonly enabled?: boolean;
  readonly source: Omit<SourceInput, 'enabled'>;
  readonly store: CoreCatalogueStore;
  readonly pause?: (ms: number, signal: AbortSignal) => Promise<unknown>;
}) {
  const enabled = input.enabled === true;
  const source = createCoreKnowledgeExportSource({ ...input.source, enabled });
  const base: Omit<ConsumerInput, 'checkpoint'> = {
    enabled,
    keys: input.source.responseKeys,
    clock: input.source.clock,
    source: source ?? { readCurrent: () => Promise.reject(new Error('core-catalogue-off')) },
  };
  const reader = createCoreKnowledgeExportConsumer({
    ...base,
    checkpoint: {
      read: () => input.store.read(),
      compareAndSet: () => Promise.resolve(false),
    },
  });
  let running = false;
  async function pollOnce(): Promise<RefreshResult> {
    if (!enabled) return 'OFF';
    try {
      const result = await input.store.withCheckpoint((checkpoint) =>
        createCoreKnowledgeExportConsumer({ ...base, checkpoint }).sync(),
      );
      return result ?? 'LOCKED';
    } catch {
      return 'HOLD';
    }
  }
  return Object.freeze({
    refresh: pollOnce,
    readLiveCatalogue: reader.readLiveCatalogue,
    readLivePackPrices: reader.readLivePackPrices,
    async run(signal: AbortSignal): Promise<'OFF' | 'STOPPED' | 'LOCKED' | 'HOLD'> {
      if (!enabled) return 'OFF';
      if (running) return 'LOCKED';
      running = true;
      const stopped = () => signal.aborted;
      try {
        while (!stopped()) {
          await pollOnce();
          if (stopped()) break;
          await (input.pause ?? waitForNextPoll)(CORE_KNOWLEDGE_CATALOGUE_POLL_MS, signal);
        }
        return 'STOPPED';
      } catch {
        return signal.aborted ? 'STOPPED' : 'HOLD';
      } finally {
        running = false;
      }
    },
  });
}
