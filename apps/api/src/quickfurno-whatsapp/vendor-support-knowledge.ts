import type { VendorReleaseSnapshot } from '@qf-jarvis/postgres-knowledge-index/vendor-release';
import { findExactVendorFaq, validateFaqRecords } from '../anisha-release/faq-contract.js';
import type { VendorSupportKnowledge } from './vendor-support-processor.js';

export interface VendorKnowledgePin {
  readonly revision: string;
  readonly sourceHeadSha: string;
  readonly corpusSha256: string;
  readonly storedSha256: string;
  readonly sealSha256: string;
}

/** Read only the independently active release, with no external provider calls. */
export function createSealedVendorKnowledge(
  pin: VendorKnowledgePin,
  read: () => Promise<VendorReleaseSnapshot>,
): VendorSupportKnowledge {
  return {
    async answer(material, signal) {
      const isAborted = () => signal.aborted;
      if (isAborted()) return null;
      const snapshot = await read();
      const active = snapshot.active;
      if (
        isAborted() ||
        snapshot.role !== 'qf_jarvis_runtime' ||
        active === null ||
        snapshot.releaseState !== 'SEALED' ||
        snapshot.documentCount !== 20 ||
        active.revision !== pin.revision ||
        active.sourceHeadSha !== pin.sourceHeadSha ||
        active.corpusSha256 !== pin.corpusSha256 ||
        active.storedSha256 !== pin.storedSha256 ||
        active.sealSha256 !== pin.sealSha256
      )
        return null;
      validateFaqRecords(snapshot.records);
      return findExactVendorFaq(snapshot.records, material.inbound.normalizedText);
    },
  };
}
