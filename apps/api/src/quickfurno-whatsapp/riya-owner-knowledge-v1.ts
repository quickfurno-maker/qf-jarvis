import type { KnowledgeSourceDocumentInput } from '@qf-jarvis/knowledge-ingestion';

/**
 * Owner-approved Riya knowledge v1 (7 Dec 2026). This is a pure release input, NOT a publisher.
 * No network, DB, credential, deployment or seal operation is performed here.
 * Service/category descriptions are reference material only; Core's current service-city
 * availability snapshot is the sole authority for whether a service is available now.
 */
export const RIYA_OWNER_KNOWLEDGE_V1_REVISION = 'knowledge.quickfurno.riya.owner.v1.20261207';

const ownerRecords = [
  [
    'about',
    'QuickFurno is a marketplace in Pune that connects homeowners with reviewed interior designers and home-service professionals. QuickFurno does not design, manufacture or carry out the work itself. Matched professionals contact you directly with their quotes, and any agreement, pricing and work scope is between you and the professional.',
  ],
  [
    'pricing',
    'Sending an enquiry is free for homeowners. QuickFurno does not set or quote prices for the work. Each professional gives you their own quote after understanding your requirement, and you decide whether to go ahead.',
  ],
  [
    'categories',
    'Interior Designers, Premium Interiors, Modular Factory, Carpenters, Sofa, Painter, Civil Work, False Ceiling ("availability depends on who is active at the time").',
  ],
  [
    'how-it-works',
    '1. Tell us what you need. 2. Get matched with up to 3 relevant reviewed professionals in Pune. 3. Compare, pick and deal with them directly.',
  ],
  [
    'responsibility',
    'Professionals are responsible for their business details, work quality and conduct. QuickFurno reviews professionals before their profiles go live, but is not a party to your contract and is not liable for the outcome of work arranged through the platform.',
  ],
] as const;

// Exact visible question and answer text retrieved from https://quickfurno.in/ on 7 Dec 2026.
// Do not refresh these automatically: a later content change needs a new owner-approved revision.
const faqRecords = [
  [
    'free-enquiry',
    'Is it free to send an enquiry?',
    'Yes. QuickFurno does not charge a homeowner fee to submit an enquiry.',
  ],
  [
    'matching',
    'How does the matching work?',
    'QuickFurno can assign up to 3 active pros at a time. Category eligibility comes first; approved ranking signals such as geography and fairness determine order when authoritative data is available.',
  ],
  [
    'public-listings',
    'Which vendors appear publicly?',
    "Only approved, active vendors that pass QuickFurno's public-listing controls appear as active listings. Pending, rejected, suspended or hidden profiles are not shown as active public vendors.",
  ],
  [
    'localities',
    'Which Pune localities can I select?',
    'The launch surface lists common Pune-area localities for enquiry context. A listed locality is not a guarantee of matching supply.',
  ],
  [
    'obligation',
    'Am I obligated to hire someone after enquiring?',
    'No. You can review any profiles or quotes you receive and decide whether to proceed. Submitting an enquiry does not obligate you to hire.',
  ],
  [
    'work-categories',
    'What kind of work can I enquire about?',
    "QuickFurno's launch categories include interiors, modular work, carpentry, sofas and upholstery, painting, civil work and false ceilings. Availability varies by marketplace supply and eligibility.",
  ],
] as const;

/**
 * approvedAt is the recorded content-approval time, not a production release ACCEPT.
 * Callers must supply the actual UTC timestamp of the owner's 7 Dec approval.
 * ACTIVE is the record lifecycle needed by the existing publisher; constructing these
 * objects does not make a revision active or authorize publishing it.
 */
export function createRiyaOwnerKnowledgeV1(
  approvedAt: string,
): readonly KnowledgeSourceDocumentInput[] {
  const instant = new Date(approvedAt);
  if (
    !Number.isFinite(instant.getTime()) ||
    instant.toISOString() !== approvedAt ||
    new Date(instant.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10) !== '2026-12-07'
  ) {
    throw new Error('riya-owner-knowledge-v1-approval-time-invalid');
  }

  const common = {
    version: 1,
    sourceLayer: 'POLICY_FAQ',
    contentFormat: 'PLAIN_TEXT',
    sourceRevision: 'owner-approved-2026-12-07.v1',
    owner: 'quickfurno',
    effectiveFrom: approvedAt,
    classification: 'HOSTED_ALLOWED',
    lifecycleState: 'ACTIVE',
    permissions: Object.freeze({
      tenantScope: 'quickfurno',
      allowedAgentScopes: Object.freeze(['CLIENT'] as const),
      allowedPurposes: Object.freeze(['CLIENT_RESPONSE'] as const),
    }),
    approvedBy: 'owner.quickfurno',
    approvedAt,
  } as const;

  return Object.freeze([
    ...ownerRecords.map(([id, text]) =>
      Object.freeze({
        ...common,
        knowledgeId: 'riya.quickfurno.v1.' + id,
        topic: 'riya.quickfurno.' + id,
        sourceType: 'POLICY' as const,
        authorityTier: 'APPROVED_BUSINESS_RULE' as const,
        sourceRef: 'owner.quickfurno.20261207.riya-knowledge-v1',
        payload: Object.freeze({ kind: 'TEXT' as const, text }),
      }),
    ),
    ...faqRecords.map(([id, question, answer]) =>
      Object.freeze({
        ...common,
        knowledgeId: 'riya.quickfurno.v1.faq.' + id,
        topic: 'riya.quickfurno.faq.' + id,
        sourceType: 'FAQ' as const,
        authorityTier: 'APPROVED_WEBSITE_CONTENT' as const,
        sourceRef: 'https://quickfurno.in/',
        payload: Object.freeze({ kind: 'TEXT' as const, text: question + '\n' + answer }),
      }),
    ),
  ]);
}
