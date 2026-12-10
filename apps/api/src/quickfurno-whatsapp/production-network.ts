import { boundedNodeHttpPost } from '@qf-jarvis/cross-system-scale-contract';

import type { CoreToolsPost } from '../core-tools-v1-client/caller.js';
import type { CoreWirePost } from './vendor-support-core.js';
import type { AgniCaseHttpPost } from './agni-case-escalation.js';
import type { QuickFurnoWhatsAppHttpPost } from './quickfurno-http.js';

export type QuickFurnoWorkerAvailabilityHttpPost = (
  url: string,
  init: Readonly<{
    method: 'POST';
    headers: Readonly<Record<string, string>>;
    body: string;
    signal: AbortSignal;
    redirect: 'error';
  }>,
) => Promise<{ readonly status: number; text(): Promise<string> }>;

/**
 * The one JF-7 direct HTTP seam.
 *
 * Callers provide the signed/bounded request, abort signal and fixed endpoint. This adapter performs
 * exactly one transport attempt, no redirect following, credential lookup, logging or response interpretation.
 */
export const quickFurnoWorkerHttpPost: QuickFurnoWhatsAppHttpPost = boundedNodeHttpPost;

export const quickFurnoWorkerAgniCaseHttpPost: AgniCaseHttpPost = boundedNodeHttpPost;

export const quickFurnoWorkerAvailabilityHttpPost: QuickFurnoWorkerAvailabilityHttpPost =
  boundedNodeHttpPost;

export const vendorSupportWorkerPost: CoreWirePost = async (url, init) => {
  const result = await boundedNodeHttpPost(url, init);
  return { status: result.status, raw: await result.text(), headers: result.headers ?? {} };
};

// Same bounded transport, with the exact v1 wire ceiling. No redirect or retry at this layer.
export const coreSelectionWorkerPost: CoreToolsPost = async (url, init) => {
  const result = await boundedNodeHttpPost(url, init, 524_288);
  return { status: result.status, raw: await result.text(), headers: result.headers ?? {} };
};
