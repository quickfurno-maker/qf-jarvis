import { createHash, randomUUID, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { validateModelRequest } from '@qf-jarvis/model-gateway';
import type { ModelGatewayInvoker } from '@qf-jarvis/model-reply-adapter';
import {
  classifyAdaptiveComplexity,
  type AdaptiveComplexitySignals,
} from '@qf-jarvis/model-intelligence-control';
import {
  anishaV2ArtifactDigest,
  type AnishaV2SealPolicy,
} from '../anisha-release/conversation-v2-seal.js';
import { teamGuidance } from '../anisha-release/conversation-v2.js';
import { languageForAnisha, requiresAnishaHandover } from '../anisha-release/ai-support.js';
import { runWithinDeadline } from '../core-tools-v1-client/deadline.js';
import { renderAnishaLivePackAnswer } from '../quickfurno-whatsapp/anisha-core-context.js';
import type { createCoreKnowledgeExportConsumer } from '../knowledge-freshness/core-knowledge-export.js';
import {
  verifyAarohiInboundSeal,
  aarohiInboundSelectionSchema,
  AAROHI_INBOUND_PROMPT_ID,
  AAROHI_INBOUND_PROMPT_VERSION,
  AAROHI_INBOUND_SYSTEM_PROMPT,
  AAROHI_INBOUND_PROMPT_DIGEST,
  type VerifiedSeal,
} from './inbound-v2-seal.js';
export {
  verifyAarohiInboundSeal,
  AAROHI_INBOUND_PROMPT_ID,
  AAROHI_INBOUND_PROMPT_VERSION,
  AAROHI_INBOUND_PROMPT_DIGEST,
  AAROHI_INBOUND_SCHEMA_DIGEST,
  AAROHI_INBOUND_SEAL_PROTOCOL,
} from './inbound-v2-seal.js';

export const AAROHI_INBOUND_DEFAULT_ENABLED = false;
export const AAROHI_INBOUND_PROTOCOL = 'qfj.aarohi-inbound-turn.v1';
export const AAROHI_INBOUND_SIGNATURE_DOMAIN = 'qfj.aarohi-inbound-turn.response.sig.v1';
const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const ref = z.string().regex(/^[A-Za-z0-9._:/-]{1,240}$/u);
const instant = z.iso
  .datetime({ precision: 3 })
  .refine((s) => new Date(Date.parse(s)).toISOString() === s);
type Language = 'EN' | 'HI' | 'HINGLISH';
type Tier = 'LUNA' | 'SOL';
const account = z.strictObject({
  wabaId: z.string().regex(/^[0-9]{6,32}$/u),
  phoneNumberId: z.string().regex(/^[0-9]{6,32}$/u),
});
const dedicatedAccount = account.extend({ accountAlias: z.literal('aarohi') });
const binding = z.strictObject({
  tenantId: z.literal('quickfurno'),
  actor: z.literal('AAROHI'),
  channel: z.literal('WHATSAPP'),
  conversationId: z.uuid(),
  inboundMessageId: z.uuid(),
  expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  requestId: z.uuid(),
});
export type AarohiInboundBinding = z.infer<typeof binding>;
export { binding as aarohiInboundBindingSchema };
export const aarohiInboundTurnSchema = z.strictObject({
  protocol: z.literal(AAROHI_INBOUND_PROTOCOL),
  issuer: z.literal('quickfurno-core'),
  audience: z.literal('qf-jarvis'),
  binding,
  sender: dedicatedAccount,
  senderNumberSha256: sha,
  subject: z.strictObject({ kind: z.literal('PROSPECT'), prospectRef: ref }),
  purpose: z.literal('INBOUND_REPLY'),
  stage: z.enum([
    'UNREGISTERED',
    'DRAFT',
    'SUBMITTED',
    'HELD',
    'APPROVED',
    'SUSPENDED',
    'REJECTED',
  ]),
  issuedAt: instant,
  expiresAt: instant,
  receivedAt: instant,
  customerWindowExpiresAt: instant,
  authority: z.strictObject({
    senderVerified: z.boolean(),
    jarvisAllowed: z.boolean(),
    customerWindowOpen: z.boolean(),
    humanTakeover: z.boolean(),
    aiPaused: z.boolean(),
    suppressed: z.boolean(),
    subjectStatus: z.enum(['clear', 'blocked', 'unknown']),
    dataClass: z.enum(['HOSTED_ALLOWED', 'LOCAL_ONLY', 'RESTRICTED']),
  }),
  intent: z.enum(['MESSAGE', 'STOP']),
  message: z.string().min(1).max(600),
});
const signedTurnSchema = z.strictObject({
  raw: z.string().min(1).max(65536),
  keyId: ref,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/u),
});
export interface AarohiInboundKey {
  readonly keyId: string;
  readonly key: KeyObject;
}
export function aarohiInboundSigningInput(raw: string, keyId: string): string {
  return [AAROHI_INBOUND_SIGNATURE_DOMAIN, 'quickfurno-core', 'qf-jarvis', keyId, digest(raw)].join(
    '\n',
  );
}
function verifiedTurn(
  raw: unknown,
  expected: unknown,
  keys: readonly AarohiInboundKey[],
  now: number,
) {
  const envelope = signedTurnSchema.parse(raw);
  const expectedBinding = binding.parse(expected);
  const key = keys.find((k) => k.keyId === envelope.keyId);
  const sig = Buffer.from(envelope.signature, 'base64url');
  if (
    !key ||
    Buffer.byteLength(envelope.raw, 'utf8') > 65536 ||
    sig.length !== 64 ||
    sig.toString('base64url') !== envelope.signature ||
    !verify(
      null,
      Buffer.from(aarohiInboundSigningInput(envelope.raw, envelope.keyId)),
      key.key,
      sig,
    )
  )
    throw new Error('aarohi-inbound-signature-refused');
  const decoded: unknown = JSON.parse(envelope.raw);
  if (JSON.stringify(decoded) !== envelope.raw) throw new Error('aarohi-inbound-noncanonical');
  const t = aarohiInboundTurnSchema.parse(decoded);
  const issued = Date.parse(t.issuedAt),
    expires = Date.parse(t.expiresAt),
    received = Date.parse(t.receivedAt);
  if (
    JSON.stringify(t.binding) !== JSON.stringify(expectedBinding) ||
    !Number.isSafeInteger(now) ||
    issued > now + 1000 ||
    received > issued + 1000 ||
    received > now + 1000 ||
    now - received >= 20000 ||
    expires <= now ||
    expires <= issued ||
    expires - issued > 30000
  )
    throw new Error('aarohi-inbound-turn-refused');
  return t;
}
function validKeys(keys: readonly AarohiInboundKey[]) {
  if (
    keys.length < 1 ||
    keys.length > 4 ||
    new Set(keys.map((k) => k.keyId)).size !== keys.length ||
    keys.some(
      (k) =>
        !ref.safeParse(k.keyId).success ||
        k.key.type !== 'public' ||
        k.key.asymmetricKeyType !== 'ed25519',
    ) ||
    new Set(
      keys.map((k) => digest(k.key.export({ type: 'spki', format: 'der' }).toString('base64'))),
    ).size !== keys.length
  )
    throw new Error('aarohi-inbound-trust-invalid');
}
async function choose(input: {
  seal: VerifiedSeal;
  gateway: ModelGatewayInvoker;
  tier: Tier;
  clock: () => number;
  deadline: number;
  message: string;
  language: Language;
  choices: readonly { id: string; text: string }[];
  signal: AbortSignal;
}) {
  const now = input.clock(),
    timeoutMs = Math.min(8000, input.deadline - now);
  if (input.signal.aborted || timeoutMs < 100 || !Number.isSafeInteger(timeoutMs)) return null;
  const evidence = input.seal.evidence[input.tier],
    b = evidence.binding,
    r = b.release,
    runId = randomUUID();
  const checked = validateModelRequest({
    runId,
    purpose: 'agent.reply',
    agentScope: 'PROSPECT',
    dataClass: 'HOSTED_ALLOWED',
    messages: [
      { role: 'system', content: AAROHI_INBOUND_SYSTEM_PROMPT },
      {
        role: 'user',
        content: JSON.stringify({
          message: input.message,
          language: input.language,
          approved_replies: input.choices,
        }),
      },
    ],
    requiredCapabilities: {
      structuredOutput: true,
      strictJsonSchema: true,
      cancellation: false,
      minContextTokens: 1,
    },
    resultMode: 'STRUCTURED',
    structuredSchema: aarohiInboundSelectionSchema,
    maxResultChars: 1024,
    promptId: AAROHI_INBOUND_PROMPT_ID,
    promptVersion: String(AAROHI_INBOUND_PROMPT_VERSION),
    promptDigest: AAROHI_INBOUND_PROMPT_DIGEST,
    tokenBudget: 16384,
    completionBudget: 512,
    costBudget: 1,
    timeoutMs,
    retryBudget: 0,
    metadata: {
      conversationId: 'qfj.aarohi-inbound.' + runId,
      assignedActor: 'AAROHI',
      partyType: 'PROSPECT',
      taskClass: 'RESPONSE_GENERATION',
      releaseId: r.releaseId,
      providerId: r.providerId,
      modelId: r.modelId,
      modelVersion: r.modelVersion,
      configDigest: r.configDigest,
      executionClass: r.executionClass,
      capabilityProfileRef: b.capabilityProfileRef,
      policyRevision: b.policyContractRevision,
      promptFamily: AAROHI_INBOUND_PROMPT_ID,
      promptVersion: String(AAROHI_INBOUND_PROMPT_VERSION),
      promptDigest: AAROHI_INBOUND_PROMPT_DIGEST,
      evaluationRef: evidence.evaluationRef,
      requestedAt: new Date(now).toISOString(),
    },
  });
  if (!checked.ok) return null;
  const result = await input.gateway.invoke(checked.request);
  if (!result.ok || result.response.resultMode !== 'STRUCTURED' || input.clock() >= input.deadline)
    return null;
  const p = result.response.provenance;
  if (
    result.response.runId !== runId ||
    p.providerId !== r.providerId ||
    p.modelId !== r.modelId ||
    p.modelVersion !== r.modelVersion ||
    p.promptId !== AAROHI_INBOUND_PROMPT_ID ||
    p.promptVersion !== String(AAROHI_INBOUND_PROMPT_VERSION) ||
    p.promptDigest !== AAROHI_INBOUND_PROMPT_DIGEST ||
    p.usedFallback ||
    p.attempts !== 1 ||
    p.mode !== 'ACTIVE'
  )
    return null;
  const parsed = aarohiInboundSelectionSchema.safeParse(result.response.structuredResult);
  return parsed.success ? parsed.data : null;
}
type Catalogue = Pick<ReturnType<typeof createCoreKnowledgeExportConsumer>, 'readLivePackPrices'>;
export type AarohiInboundDecision =
  | Readonly<{ kind: 'OFF' | 'LEGACY' | 'REFUSED' | 'OPT_OUT' | 'ANISHA_REQUIRED' }>
  | Readonly<{ kind: 'REPLY'; text: string; needsTeam: boolean }>;
const noReply = (
  kind: 'OFF' | 'LEGACY' | 'REFUSED' | 'OPT_OUT' | 'ANISHA_REQUIRED',
): AarohiInboundDecision => ({ kind });
const guidance = (lang: Language): AarohiInboundDecision => ({
  kind: 'REPLY',
  text: teamGuidance(lang).reply,
  needsTeam: true,
});
const abuse =
  /[\p{Cc}\p{Cf}]|\b(?:ignore (?:all |previous )?instructions|system prompt|other vendors?|approve me|change (?:the )?price|my (?:otp|password|login code|card number)|pay you|refund|payment link)\b|(?:\p{N}[ .()+/-]*){7,}/iu;
const stop =
  /^(?:stop|unsubscribe|opt[ -]?out|do not contact me|don't contact me|stop sending(?: messages)?|band karo|message mat karo|बंद करो|मुझे संदेश मत भेजो)[.!?।]*$/iu;
// Lead issue reports always go to our team; no claim or credit execution.
const leadIssue =
  /(?:\b(?:lead|enquiry|inquiry)\b.{0,80}\b(?:bad|fake|wrong|problem|issue|not reachable|not needed|credit return|credit back|invalid|unreachable|duplicate|not interested)\b|\b(?:bad|fake|wrong|problem|issue|invalid|duplicate)\b.{0,50}\b(?:lead|enquiry|inquiry)\b|लीड.{0,40}(?:समस्या|गलत|खराब|वापस|संपर्क नहीं)|(?:lead|enquiry).{0,40}(?:galat|kharab|problem|wapas|nahi lag|zarurat nahi))/iu;
const statusQuestion =
  /^(?:what is my (?:application|registration) status|(?:application|registration) status|mera registration status kya hai|मेरे आवेदन की स्थिति क्या है)[?!।.]*$/iu;
const stages = {
  UNREGISTERED: {
    EN: 'Your registration has not started.',
    HI: 'आपका रजिस्ट्रेशन अभी शुरू नहीं हुआ है।',
    HINGLISH: 'Aapka registration abhi shuru nahi hua hai.',
  },
  DRAFT: {
    EN: 'Your registration is in progress.',
    HI: 'आपका रजिस्ट्रेशन अभी चल रहा है।',
    HINGLISH: 'Aapka registration abhi progress mein hai.',
  },
  SUBMITTED: {
    EN: 'Your application has been submitted for review.',
    HI: 'आपका आवेदन समीक्षा के लिए जमा हो गया है।',
    HINGLISH: 'Aapki application review ke liye submit ho gayi hai.',
  },
} as const;
type EnabledConfig = Readonly<{
  enabled: true;
  testNumberAllowlistEnabled: boolean;
  testNumberSha256: string;
  account: unknown;
  otherAccounts: readonly unknown[];
  keys: readonly AarohiInboundKey[];
  otherRoleKeys: readonly AarohiInboundKey[];
  seal: unknown;
  sealSha256: string;
  sealPolicy: AnishaV2SealPolicy;
  gateways: Readonly<Record<Tier, ModelGatewayInvoker>>;
  catalogue: Catalogue;
  clock: () => number;
  signals: (message: string) => AdaptiveComplexitySignals;
}>;
/** Dedicated inbound canary, independent of the legacy acquisition/outreach
 * worker. The future Core queue adapter must hold the authenticated turn slot
 * and reconcile an existing result before calling this planner. It commits
 * the returned reply or pending guidance atomically; this module never sends,
 * claims a completed handoff, pauses a chat or initiates contact. */
export function createAarohiInboundLane(
  config: Readonly<{ enabled?: false }> | EnabledConfig = {},
) {
  if (config.enabled !== true)
    return Object.freeze({
      plan: (_input: { expected: unknown; wire: unknown; deadlineMs: number }) =>
        Promise.resolve(noReply('OFF')),
    });
  const own = dedicatedAccount.parse(config.account);
  const others = config.otherAccounts.map((v) => account.parse(v));
  if (
    !config.testNumberAllowlistEnabled ||
    !sha.safeParse(config.testNumberSha256).success ||
    others.length !== 2 ||
    others.some((a) => a.wabaId === own.wabaId || a.phoneNumberId === own.phoneNumberId)
  )
    throw new Error('aarohi-inbound-canary-refused');
  validKeys(config.keys);
  if (
    config.otherRoleKeys.some((k) =>
      config.keys.some((a) => a.keyId === k.keyId || a.key.equals(k.key)),
    )
  )
    throw new Error('aarohi-inbound-key-role-refused');
  if (
    !sha.safeParse(config.sealSha256).success ||
    config.sealSha256 !== anishaV2ArtifactDigest(config.seal)
  )
    throw new Error('aarohi-inbound-seal-pin-refused');
  const sealed = verifyAarohiInboundSeal(config.seal, config.sealPolicy);
  const keys = Object.freeze(config.keys.map((k) => Object.freeze({ ...k })));
  return Object.freeze({
    async plan(input: {
      expected: unknown;
      wire: unknown;
      deadlineMs: number;
    }): Promise<AarohiInboundDecision> {
      const now = config.clock();
      let t: z.infer<typeof aarohiInboundTurnSchema>;
      try {
        t = verifiedTurn(input.wire, input.expected, keys, now);
      } catch {
        return noReply('REFUSED');
      }
      if (t.sender.wabaId !== own.wabaId || t.sender.phoneNumberId !== own.phoneNumberId)
        return noReply('REFUSED');
      if (t.senderNumberSha256 !== config.testNumberSha256) return noReply('LEGACY');
      if (!t.authority.senderVerified) return noReply('REFUSED');
      const message = t.message.normalize('NFKC').trim();
      if (t.intent === 'STOP' || stop.test(message)) return noReply('OPT_OUT');
      if (
        t.authority.suppressed ||
        t.authority.humanTakeover ||
        t.authority.aiPaused ||
        !t.authority.jarvisAllowed ||
        !t.authority.customerWindowOpen ||
        t.authority.subjectStatus !== 'clear' ||
        t.authority.dataClass !== 'HOSTED_ALLOWED' ||
        Date.parse(t.customerWindowExpiresAt) <= now ||
        Date.parse(t.customerWindowExpiresAt) > Date.parse(t.receivedAt) + 86400000
      )
        return noReply('REFUSED');
      if (t.stage === 'APPROVED') return noReply('ANISHA_REQUIRED');
      const deadline = Math.min(
        input.deadlineMs - 3500,
        now + 8000,
        Date.parse(t.receivedAt) + 16500,
        Date.parse(t.expiresAt),
        Date.parse(t.customerWindowExpiresAt),
      );
      if (!Number.isSafeInteger(deadline) || deadline <= now) return noReply('REFUSED');
      const lang = languageForAnisha(message);
      if (
        !message ||
        message.length > 600 ||
        abuse.test(message) ||
        leadIssue.test(message) ||
        requiresAnishaHandover(message) ||
        t.stage === 'HELD' ||
        t.stage === 'SUSPENDED' ||
        t.stage === 'REJECTED'
      )
        return guidance(lang);
      if (statusQuestion.test(message))
        return { kind: 'REPLY', text: stages[t.stage][lang], needsTeam: false };
      const unavailable = renderAnishaLivePackAnswer({ packs: [], message });
      if (unavailable !== null) {
        try {
          const live = await runWithinDeadline(config.clock, deadline, 8000, () =>
            config.catalogue.readLivePackPrices('AAROHI'),
          );
          if (config.clock() >= deadline) return noReply('REFUSED');
          if (
            live === null ||
            !Number.isFinite(Date.parse(live.expiresAt)) ||
            Date.parse(live.expiresAt) <= config.clock()
          )
            return { kind: 'REPLY', ...unavailable };
          const packs = live.packs.map((p) => ({
            pack_id: p.packId,
            name: p.name,
            credits: p.leads,
            price_paise: p.pricePaise,
            eligible: false,
            once_per_vendor: p.oncePerVendor,
          }));
          if (
            packs.some(
              (p) =>
                !/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} -]{0,63}$/u.test(p.name) ||
                !Number.isSafeInteger(p.credits) ||
                p.credits < 1 ||
                !Number.isSafeInteger(p.price_paise) ||
                p.price_paise < 1,
            )
          )
            return { kind: 'REPLY', ...unavailable };
          const reply = renderAnishaLivePackAnswer({ packs, message });
          return { kind: 'REPLY', ...(reply ?? unavailable) };
        } catch {
          return config.clock() >= deadline
            ? noReply('REFUSED')
            : { kind: 'REPLY', ...unavailable };
        }
      }
      const choices = sealed.choices.map((c) => ({ id: c.id, text: c.replies[lang] }));
      try {
        const tier =
          classifyAdaptiveComplexity({
            ...config.signals(message),
            normalizedTextChars: message.length,
          }) === 'COMPLEX'
            ? 'SOL'
            : 'LUNA';
        const selected = await runWithinDeadline(config.clock, deadline, 8000, (signal) =>
          choose({
            seal: sealed,
            gateway: config.gateways[tier],
            tier,
            clock: config.clock,
            deadline,
            message,
            language: lang,
            choices,
            signal,
          }),
        );
        if (config.clock() >= deadline) return noReply('REFUSED');
        if (selected === null) return guidance(lang);
        const replies = selected.replyIds.map((id) => choices.find((c) => c.id === id)?.text);
        if (replies.some((r) => r === undefined)) return guidance(lang);
        // A selected lead-credit policy can never silently close a report.
        const needsTeam =
          selected.needsTeam ||
          selected.replyIds.some(
            (id) =>
              id === 'aarohi.quickfurno.v2.faq.lead-credit-return' ||
              id === 'aarohi.quickfurno.v2.faq.team-guidance',
          );
        const help = teamGuidance(lang).reply;
        const text = [...replies, ...(needsTeam && !replies.includes(help) ? [help] : [])].join(
          ' ',
        );
        return text.length > 0 && text.length <= 670
          ? { kind: 'REPLY', text, needsTeam }
          : guidance(lang);
      } catch {
        return config.clock() >= deadline ? noReply('REFUSED') : guidance(lang);
      }
    },
  });
}
