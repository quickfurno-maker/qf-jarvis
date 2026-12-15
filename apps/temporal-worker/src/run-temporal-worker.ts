import type { JarvisTemporalWorkerConfig } from './create-temporal-worker.js';

/** Standalone Temporal startup is parked. The caller-side durable contract remains available. */
export function runJarvisTemporalWorker(_config: JarvisTemporalWorkerConfig): Promise<void> {
  return Promise.reject(new Error('QFJ_TEMPORAL_WORKER_PARKED'));
}
