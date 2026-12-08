import type { VendorReleaseSnapshot } from '@qf-jarvis/postgres-knowledge-index/vendor-release';
import { findExactVendorFaq, validateFaqRecords } from '../anisha-release/faq-contract.js';
import type { VendorFaqSemanticMatcher } from './vendor-faq-matching.js';
import type { ExactApprovedFaq, VendorSupportKnowledge } from './vendor-support-processor.js';
import type { SupportMaterial } from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';

export interface VendorKnowledgePin {
  readonly revision: string;
  readonly sourceHeadSha: string;
  readonly corpusSha256: string;
  readonly storedSha256: string;
  readonly sealSha256: string;
}

const faqPrefix = 'anisha.quickfurno.v1.faq.';
const informationalIds = new Set(
  [
    'how-do-leads-reach-me',
    'how-many-professionals-get-the-same-lead',
    'how-quickly-should-i-contact-a-client',
    'how-do-i-update-a-lead',
    'what-is-a-credit',
    'which-packs-can-i-buy',
    'do-packs-expire',
    'is-there-a-free-trial',
    'how-do-i-change-my-services-or-areas',
    'how-long-does-approval-take',
    'how-do-i-change-my-phone-number',
    'can-i-pause-leads-for-example-during-a-holiday',
    'how-do-i-log-in',
    'how-do-i-get-alerts-for-new-leads',
    'how-do-i-contact-quickfurno',
    'what-should-i-never-share',
  ].map((id) => faqPrefix + id),
);
const ticketTopics = new Map<string, NonNullable<ExactApprovedFaq['ticketTopic']>>([
  [faqPrefix + 'why-haven-t-i-received-leads-this-week', 'OTHER'],
  [faqPrefix + 'i-can-t-reach-the-client-or-the-number-is-wrong', 'BAD_LEAD'],
  [faqPrefix + 'i-paid-but-my-credits-aren-t-showing', 'PAYMENT_CREDITS'],
  [faqPrefix + 'can-i-get-a-refund', 'PAYMENT_CREDITS'],
]);
/** Read only the independently active release, with no external provider calls. */
export function createSealedVendorKnowledge(
  pin: VendorKnowledgePin,
  read: () => Promise<VendorReleaseSnapshot>,
  semantic?: VendorFaqSemanticMatcher,
): VendorSupportKnowledge {
  async function lookupExactFaq(
    material: SupportMaterial,
    signal: AbortSignal,
  ): Promise<ExactApprovedFaq | null> {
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
    let match = findExactVendorFaq(snapshot.records, material.inbound.normalizedText);
    if (match === null && semantic !== undefined && !isAborted()) {
      const selected = await semantic.match(
        snapshot.records,
        material.inbound.normalizedText,
        signal,
      );
      const record = snapshot.records.find((r) => r.id === selected);
      if (record !== undefined && !isAborted())
        match = findExactVendorFaq(
          snapshot.records,
          record.text.slice(0, record.text.indexOf('\n')),
        );
    }
    if (isAborted()) return null;
    const id = match?.citations[0];
    if (match === null || id === undefined) return null;
    const ticketTopic = ticketTopics.get(id);
    if (ticketTopic !== undefined) return { ...match, ticketTopic };
    return informationalIds.has(id) ? match : null;
  }
  return {
    lookupExactFaq,
    async answer(material, signal) {
      const match = await lookupExactFaq(material, signal);
      return match?.ticketTopic === undefined ? match : null;
    },
  };
}
