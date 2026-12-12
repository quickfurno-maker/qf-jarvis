import { createHash, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { prepareAgentKnowledgeRelease } from '../knowledge-freshness/agent-release-candidates.js';
import {
  hasDisallowedReplyReference,
  hasCurrencyOrAmountWording,
} from '../anisha-release/conversation-v2.js';

export const AAROHI_STAFF_DRAFT_DEFAULT_ENABLED = false;
export const AAROHI_STAFF_DRAFT_PROTOCOL = 'qfj.aarohi-staff-draft.v1';
export const AAROHI_STAFF_DRAFT_SIGNING_DOMAIN = 'qfj.aarohi-staff-draft.request.sig.v1';
const hash = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const ref = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u);
const instant = z.iso
  .datetime({ precision: 3 })
  .refine((s) => new Date(Date.parse(s)).toISOString() === s);
const language = z.enum(['EN', 'HI', 'HINGLISH']);
type Language = z.infer<typeof language>;
const channel = z.enum(['WHATSAPP', 'INSTAGRAM', 'FACEBOOK', 'LINKEDIN']);
const label = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[\p{L}\p{M}][\p{L}\p{M} &'’-]*$/u)
  .refine((s) => s === s.trim() && !/\b(?:Core|Riya|ignore|instructions|password|otp)\b/iu.test(s));
const account = z.strictObject({
  accountAlias: z.literal('aarohi'),
  wabaId: z.string().regex(/^\d{6,32}$/u),
  phoneNumberId: z.string().regex(/^\d{6,32}$/u),
});
const binding = z.strictObject({
  tenantId: z.literal('quickfurno'),
  actor: z.literal('AAROHI'),
  requestId: z.uuid(),
  prospectRef: ref,
  expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  staffRef: ref,
  channel,
});
export type AarohiStaffDraftBinding = z.infer<typeof binding>;
const param = z.enum(['BUSINESS_NAME', 'SERVICE_CATEGORY', 'AREA']);
const approvedTemplate = z.strictObject({
  templateRef: ref,
  category: z.literal('MARKETING'),
  approval: z.literal('APPROVED'),
  language,
  body: z.string().min(1).max(1000),
  bodySha256: sha,
  sender: account,
  parameters: z
    .array(param)
    .max(3)
    .refine((p) => new Set(p).size === p.length),
});
const currentTemplate = approvedTemplate.omit({ body: true });
export const aarohiStaffDraftRequestSchema = z.strictObject({
  protocol: z.literal(AAROHI_STAFF_DRAFT_PROTOCOL),
  issuer: z.literal('quickfurno-core'),
  audience: z.literal('qf-jarvis'),
  binding,
  issuedAt: instant,
  expiresAt: instant,
  purpose: z.literal('STAFF_FIRST_CONTACT_DRAFT'),
  profile: z.strictObject({
    businessName: label,
    serviceCategory: label,
    area: label,
    city: label,
  }),
  language,
  authority: z.strictObject({
    staffDraftAllowed: z.boolean(),
    firstContactAllowed: z.boolean(),
    prospectStatus: z.enum(['NOT_REGISTERED', 'REGISTERED', 'UNKNOWN']),
    suppressed: z.boolean(),
    doNotContact: z.boolean(),
    manualTakeover: z.boolean(),
    contactPermission: z.enum([
      'OPTED_IN',
      'STAFF_MANUAL_ALLOWED',
      'UNKNOWN',
      'REVOKED',
      'NOT_ALLOWED',
    ]),
  }),
  template: currentTemplate.nullable(),
});
const wireSchema = z.strictObject({
  raw: z.string().min(1).max(32768),
  keyId: ref,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/u),
});
export interface AarohiStaffDraftKey {
  readonly keyId: string;
  readonly key: KeyObject;
}
export function aarohiStaffDraftSigningInput(raw: string, keyId: string): string {
  return [AAROHI_STAFF_DRAFT_SIGNING_DOMAIN, 'quickfurno-core', 'qf-jarvis', keyId, hash(raw)].join(
    '\n',
  );
}
type Turn = z.infer<typeof aarohiStaffDraftRequestSchema>;
type Template = z.infer<typeof approvedTemplate>;
type Refusal = 'OFF' | 'INVALID' | 'STALE' | 'INELIGIBLE' | 'CONSENT' | 'TEMPLATE' | 'CONTENT';
type CommonDraft = Readonly<{
  outcome: 'DRAFT';
  draftOnly: true;
  sendAuthorized: false;
  requiresFreshCoreReview: true;
  binding: AarohiStaffDraftBinding;
  sourceDigest: string;
  knowledgeRevision: string;
  corpusSha256: string;
  materialExpiresAt: string;
  draftDigest: string;
}>;
export type AarohiStaffDraftResult =
  | Readonly<{ outcome: 'REFUSED'; reason: Refusal }>
  | (CommonDraft & Readonly<{ kind: 'STAFF_COPY'; text: string }>)
  | (CommonDraft &
      Readonly<{
        kind: 'TEMPLATE_REVIEW';
        templateRef: string;
        bodySha256: string;
        language: Language;
        parameters: readonly string[];
        preview: string;
      }>);
const refused = (reason: Refusal): AarohiStaffDraftResult =>
  Object.freeze({ outcome: 'REFUSED', reason });
function safeText(text: string, allowSignup: boolean): boolean {
  return (
    text.length > 0 &&
    text.length <= 1000 &&
    text === text.trim() &&
    !/[\p{Cc}\p{Cf}\p{Sc}\p{N}]|\b(?:Core|Riya|owner approval|money back|refund to card)\b/iu.test(
      text,
    ) &&
    !hasDisallowedReplyReference(text, allowSignup) &&
    !hasCurrencyOrAmountWording(text)
  );
}
function templatePreview(
  t: Template,
  profile: Turn['profile'],
): { parameters: string[]; preview: string } | null {
  const values = {
    BUSINESS_NAME: profile.businessName,
    SERVICE_CATEGORY: profile.serviceCategory,
    AREA: profile.area,
  };
  const parameters = t.parameters.map((p) => values[p]);
  const placeholders = [...t.body.matchAll(/\{\{([1-3])\}\}/gu)].map((m) => Number(m[1]));
  if (placeholders.length !== parameters.length || placeholders.some((n, i) => n !== i + 1))
    return null;
  const preview = t.body.replace(
    /\{\{([1-3])\}\}/gu,
    (_match, index: string) => parameters[Number(index) - 1] ?? '',
  );
  if (/[{}]/u.test(preview) || !safeText(preview, true)) return null;
  return { parameters, preview };
}
function sameTemplate(a: Turn['template'], b: Template): boolean {
  if (!a) return false;
  const { body: _body, ...pinned } = b;
  return JSON.stringify(a) === JSON.stringify(pinned);
}
function readTurn(
  raw: unknown,
  expected: unknown,
  keys: readonly AarohiStaffDraftKey[],
  now: number,
): { turn: Turn; sourceDigest: string } | Refusal {
  try {
    const wire = wireSchema.parse(raw),
      b = binding.parse(expected);
    const key = keys.find((k) => k.keyId === wire.keyId),
      signature = Buffer.from(wire.signature, 'base64url');
    if (
      !key ||
      signature.length !== 64 ||
      signature.toString('base64url') !== wire.signature ||
      Buffer.byteLength(wire.raw, 'utf8') > 32768 ||
      !verify(
        null,
        Buffer.from(aarohiStaffDraftSigningInput(wire.raw, wire.keyId)),
        key.key,
        signature,
      )
    )
      return 'INVALID';
    const decoded: unknown = JSON.parse(wire.raw);
    if (JSON.stringify(decoded) !== wire.raw) return 'INVALID';
    const turn = aarohiStaffDraftRequestSchema.parse(decoded);
    if (JSON.stringify(turn.binding) !== JSON.stringify(b)) return 'INVALID';
    const issued = Date.parse(turn.issuedAt),
      expires = Date.parse(turn.expiresAt);
    if (
      !Number.isSafeInteger(now) ||
      issued > now + 1000 ||
      expires <= now ||
      expires <= issued ||
      expires - issued > 30000
    )
      return 'STALE';
    return { turn, sourceDigest: hash(wire.raw) };
  } catch {
    return 'INVALID';
  }
}
const intro = {
  EN: (p: Turn['profile']) =>
    'Hello ' +
    p.businessName +
    ' team, I’m Aarohi, QuickFurno’s assistant. We’re introducing QuickFurno to ' +
    p.serviceCategory +
    ' professionals in ' +
    p.area +
    ', ' +
    p.city +
    '.',
  HI: (p: Turn['profile']) =>
    'नमस्ते ' +
    p.businessName +
    ' टीम, मैं QuickFurno की सहायक Aarohi हूँ। हम ' +
    p.city +
    ' के ' +
    p.area +
    ' क्षेत्र में ' +
    p.serviceCategory +
    ' पेशेवरों से जुड़ रहे हैं।',
  HINGLISH: (p: Turn['profile']) =>
    'Hello ' +
    p.businessName +
    ' team, main Aarohi, QuickFurno ki assistant hoon. Hum ' +
    p.city +
    ' ke ' +
    p.area +
    ' mein ' +
    p.serviceCategory +
    ' professionals se jud rahe hain.',
};
const close = {
  EN: 'Would you like to learn more? Reply here and our team can guide you to our WhatsApp registration flow. If you prefer not to be contacted, please let us know.',
  HI: 'क्या आप और जानना चाहेंगे? यहाँ जवाब दें और हमारी टीम आपको WhatsApp रजिस्ट्रेशन के लिए मार्गदर्शन कर सकती है। अगर आप संपर्क नहीं चाहते, तो हमें बताएँ।',
  HINGLISH:
    'Kya aap aur jaanna chahenge? Yahan reply karein aur hamari team aapko WhatsApp registration ke liye guide kar sakti hai. Agar aap contact nahi chahte, to humein batayein.',
};
type Enabled = Readonly<{
  enabled: true;
  keys: readonly AarohiStaffDraftKey[];
  otherRoleKeys: readonly AarohiStaffDraftKey[];
  sourceHeadSha: string;
  candidate: unknown;
  verifiedOwnerAcceptance: unknown;
  corpusSha256: string;
  now: () => number;
  template: unknown;
}>;
/** Draft-only. No model, provider, send, approval, storage, scheduler or network
 * port. The authenticated owner/staff Core adapter supplies a current signed
 * request. The recipient's eligibility must be rechecked at actual send by Core. */
export function createAarohiStaffDraftPlanner(
  config: Readonly<{ enabled?: false }> | Enabled = {},
) {
  if (config.enabled !== true)
    return Object.freeze({
      plan: (_input: { expected: unknown; wire: unknown }) => refused('OFF'),
    });
  if (
    config.keys.length < 1 ||
    config.keys.length > 4 ||
    new Set(config.keys.map((k) => k.keyId)).size !== config.keys.length ||
    config.keys.some(
      (k) =>
        !ref.safeParse(k.keyId).success ||
        k.key.type !== 'public' ||
        k.key.asymmetricKeyType !== 'ed25519',
    ) ||
    new Set(
      config.keys.map((k) => k.key.export({ format: 'der', type: 'spki' }).toString('base64')),
    ).size !== config.keys.length ||
    config.otherRoleKeys.some((k) =>
      config.keys.some((a) => a.keyId === k.keyId || a.key.equals(k.key)),
    )
  )
    throw new Error('staff-draft-key-role-refused');
  const prepared = prepareAgentKnowledgeRelease({
    enabled: true,
    candidate: config.candidate,
    verifiedAcceptance: config.verifiedOwnerAcceptance,
    expectedAgent: 'AAROHI',
    sourceHeadSha: config.sourceHeadSha,
    now: new Date(config.now()).toISOString(),
  });
  if (
    !sha.safeParse(config.corpusSha256).success ||
    prepared?.corpusSha256 !== config.corpusSha256 ||
    !/^knowledge\.quickfurno\.aarohi\.owner\.v(?:[2-9]|[1-9][0-9]+)\./u.test(prepared.revision)
  )
    throw new Error('staff-draft-knowledge-refused');
  const overview = prepared.sources.find(
    (s) => s.knowledgeId === 'aarohi.quickfurno.v2.faq.what-we-do',
  );
  if (overview?.payload.kind !== 'TEXT') throw new Error('staff-draft-overview-missing');
  const lines = overview.payload.text.split('\n');
  const copy = {} as Record<Language, string>;
  for (const [i, lang] of (['EN', 'HI', 'HINGLISH'] as const).entries()) {
    const line = lines[i];
    if (!line?.startsWith(lang + ': ')) throw new Error('staff-draft-language-refused');
    const text = line.slice(lang.length + 2);
    if (!safeText(text, false)) throw new Error('staff-draft-content-refused');
    copy[lang] = text;
  }
  if (lines.length !== 3) throw new Error('staff-draft-language-refused');
  const template = config.template === null ? null : approvedTemplate.parse(config.template);
  if (
    template &&
    (hash(template.body) !== template.bodySha256 ||
      templatePreview(template, {
        businessName: 'Fixture',
        serviceCategory: 'Service',
        area: 'Area',
        city: 'Fixture City',
      }) === null)
  )
    throw new Error('staff-draft-template-pin-refused');
  const keys = config.keys.map((k) => Object.freeze({ ...k }));
  return Object.freeze({
    plan(input: { expected: unknown; wire: unknown }): AarohiStaffDraftResult {
      const verified = readTurn(input.wire, input.expected, keys, config.now());
      if (typeof verified === 'string') return refused(verified);
      const { turn, sourceDigest } = verified,
        a = turn.authority;
      if (
        !a.staffDraftAllowed ||
        !a.firstContactAllowed ||
        a.prospectStatus !== 'NOT_REGISTERED' ||
        a.suppressed ||
        a.doNotContact ||
        a.manualTakeover
      )
        return refused('INELIGIBLE');
      if (a.contactPermission !== 'OPTED_IN' && a.contactPermission !== 'STAFF_MANUAL_ALLOWED')
        return refused('CONSENT');
      const common = {
        outcome: 'DRAFT' as const,
        draftOnly: true as const,
        sendAuthorized: false as const,
        requiresFreshCoreReview: true as const,
        binding: turn.binding,
        sourceDigest,
        knowledgeRevision: prepared.revision,
        corpusSha256: prepared.corpusSha256,
        materialExpiresAt: turn.expiresAt,
      };
      if (turn.binding.channel === 'WHATSAPP') {
        if (a.contactPermission !== 'OPTED_IN') return refused('CONSENT');
        if (
          !template ||
          !sameTemplate(turn.template, template) ||
          turn.language !== template.language
        )
          return refused('TEMPLATE');
        const rendered = templatePreview(template, turn.profile);
        if (!rendered) return refused('CONTENT');
        const draft = {
          ...common,
          kind: 'TEMPLATE_REVIEW' as const,
          templateRef: template.templateRef,
          bodySha256: template.bodySha256,
          language: template.language,
          parameters: Object.freeze(rendered.parameters),
          preview: rendered.preview,
        };
        return Object.freeze({ ...draft, draftDigest: hash(JSON.stringify(draft)) });
      }
      if (turn.template !== null) return refused('TEMPLATE');
      const text = [
        intro[turn.language](turn.profile),
        copy[turn.language],
        close[turn.language],
      ].join(' ');
      if (!safeText(text, false)) return refused('CONTENT');
      const draft = { ...common, kind: 'STAFF_COPY' as const, text };
      return Object.freeze({ ...draft, draftDigest: hash(JSON.stringify(draft)) });
    },
  });
}
