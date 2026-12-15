import { createHash, createPublicKey, randomUUID, sign, verify, type KeyObject } from 'node:crypto';
import type { CoreToolsPost } from '../core-tools-v1-client/caller.js';
import { z } from 'zod';
import { runWithinDeadline } from '../core-tools-v1-client/deadline.js';

export const CORE_KNOWLEDGE_EXPORT_DEFAULT_ENABLED = false;
export const CORE_KNOWLEDGE_EXPORT_PROTOCOL = 'qfj.core-knowledge-export.v1';
export const CORE_KNOWLEDGE_EXPORT_SIGNING_DOMAIN = 'qfj.core-knowledge-export.response.sig.v1';
export const CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS = 86_400_000;
export const CORE_KNOWLEDGE_CATALOGUE_MAX_AGE_MS = 60_000;
const MAX_BYTES = 512 * 1024;
const CLOCK_SKEW_MS = 30_000;
const id = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u);
const instant = z.iso.datetime({ precision: 3 });
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const label = z
  .string()
  .min(1)
  .max(160)
  .refine(
    (s) => s.trim() === s && !/[\p{Cc}\p{Cf}@<>]|https?:|www\.|(?:\p{N}[ .()+/-]*){7,}/iu.test(s),
  );
const agent = z.enum(['RIYA', 'ANISHA', 'AAROHI']);
export type KnowledgeExportAgent = z.infer<typeof agent>;
const policyText = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (s) =>
      s.trim() === s &&
      !/[\p{Cc}\p{Cf}]/u.test(s.replaceAll('\n', '')) &&
      !/\p{Sc}|\b(?:INR|USD|Rs\.?|rupees?|paise|dollars?|euros?|pounds?)\b|(?:\p{N}[ .()+/-]*){7,}/iu.test(
        s,
      ),
  );
const SECTION_KEYS = [
  'categories',
  'areas',
  'packs',
  'prices',
  'leadRules',
  'refundClaims',
  'signupSteps',
  'otherPolicies',
] as const;
const policySection = z.enum(['leadRules', 'refundClaims', 'signupSteps', 'otherPolicies']);
const contentSchema = z
  .strictObject({
    sectionRevisions: z.strictObject({
      categories: revision,
      areas: revision,
      packs: revision,
      prices: revision,
      leadRules: revision,
      refundClaims: revision,
      signupSteps: revision,
      otherPolicies: revision,
    }),
    packs: z
      .array(
        z.strictObject({
          packId: id,
          name: label,
          leads: z.number().int().min(1).max(10_000),
          pricePaise: z.number().int().min(1).max(999_999_999),
          oncePerVendor: z.boolean(),
          deliveryDays: z.number().int().min(1).max(365).nullable(),
        }),
      )
      .max(12),
    categories: z
      .array(z.strictObject({ name: label, subcategories: z.array(label).max(40) }))
      .max(40),
    cities: z.array(label).max(64),
    areas: z.array(z.strictObject({ name: label, city: label, zone: label.nullable() })).max(200),
    policies: z
      .array(
        z.strictObject({
          policyId: id,
          agent,
          section: policySection,
          text: policyText,
        }),
      )
      .max(100),
  })
  .superRefine((c, ctx) => {
    const unique = (values: readonly string[]) =>
      new Set(values.map((v) => v.toLowerCase())).size === values.length;
    if (
      !unique(c.packs.map((p) => p.packId)) ||
      !unique(c.packs.map((p) => p.name)) ||
      !unique(c.categories.map((p) => p.name)) ||
      !unique(c.cities) ||
      !unique(c.areas.map((a) => JSON.stringify([a.city, a.zone, a.name]))) ||
      c.areas.some((a) => !c.cities.includes(a.city)) ||
      !unique(c.policies.map((p) => p.agent + ':' + p.policyId)) ||
      c.categories.some((p) => !unique(p.subcategories))
    )
      ctx.addIssue({ code: 'custom', message: 'duplicate-export-record' });
  });
export const coreKnowledgeExportSchema = z.strictObject({
  protocol: z.literal(CORE_KNOWLEDGE_EXPORT_PROTOCOL),
  version: z.literal(1),
  tenantId: z.literal('quickfurno'),
  caller: z.literal('quickfurno-core'),
  audience: z.literal('qf-jarvis'),
  revision,
  issuedAt: instant,
  expiresAt: instant,
  content: contentSchema,
});
type Export = z.infer<typeof coreKnowledgeExportSchema>;
const wireSchema = z.strictObject({
  raw: z.string().min(1).max(MAX_BYTES),
  keyId: id,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/u),
});
export type CoreKnowledgeExportWire = Readonly<z.infer<typeof wireSchema>>;
export interface CoreKnowledgeExportPublicKey {
  readonly keyId: string;
  readonly key: KeyObject;
}
export interface VerifiedCoreKnowledgeExport {
  readonly revision: number;
  readonly contentDigest: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly content: Export['content'];
}
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
function sectionDigests(content: Export['content']) {
  const policies = (section: z.infer<typeof policySection>) =>
    content.policies.filter((p) => p.section === section);
  return {
    categories: hash(JSON.stringify(content.categories)),
    areas: hash(JSON.stringify([content.cities, content.areas])),
    packs: hash(
      JSON.stringify(
        content.packs.map((p) => ({
          packId: p.packId,
          name: p.name,
          leads: p.leads,
          oncePerVendor: p.oncePerVendor,
          deliveryDays: p.deliveryDays,
        })),
      ),
    ),
    prices: hash(JSON.stringify(content.packs.map((p) => [p.packId, p.pricePaise]))),
    leadRules: hash(JSON.stringify(policies('leadRules'))),
    refundClaims: hash(JSON.stringify(policies('refundClaims'))),
    signupSteps: hash(JSON.stringify(policies('signupSteps'))),
    otherPolicies: hash(JSON.stringify(policies('otherPolicies'))),
  };
}
function sectionsAdvance(prior: VerifiedCoreKnowledgeExport, next: VerifiedCoreKnowledgeExport) {
  const previous = sectionDigests(prior.content);
  const current = sectionDigests(next.content);
  return SECTION_KEYS.every((section) => {
    const oldRevision = prior.content.sectionRevisions[section];
    const newRevision = next.content.sectionRevisions[section];
    return (
      newRevision >= oldRevision &&
      (previous[section] === current[section] || newRevision > oldRevision)
    );
  });
}
export function coreKnowledgeExportSigningInput(raw: string, keyId: string): string {
  return [
    CORE_KNOWLEDGE_EXPORT_SIGNING_DOMAIN,
    'quickfurno-core',
    'qf-jarvis',
    keyId,
    hash(raw),
  ].join('\n');
}
function trustKeys(keys: readonly CoreKnowledgeExportPublicKey[]): void {
  if (
    keys.length < 1 ||
    keys.length > 4 ||
    new Set(keys.map((k) => k.keyId)).size !== keys.length ||
    keys.some(
      (k) =>
        !id.safeParse(k.keyId).success ||
        k.key.type !== 'public' ||
        k.key.asymmetricKeyType !== 'ed25519',
    ) ||
    new Set(keys.map((k) => hash(k.key.export({ type: 'spki', format: 'der' })))).size !==
      keys.length
  )
    throw new Error('core-export-trust-invalid');
}
function immutable<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}
function verifyExport(
  wireInput: unknown,
  keys: readonly CoreKnowledgeExportPublicKey[],
  now: number,
  allowExpired: boolean,
): VerifiedCoreKnowledgeExport {
  trustKeys(keys);
  const wire = wireSchema.parse(wireInput);
  if (Buffer.byteLength(wire.raw, 'utf8') > MAX_BYTES || !Number.isSafeInteger(now))
    throw new Error('core-export-bound');
  const key = keys.find((k) => k.keyId === wire.keyId);
  const sig = Buffer.from(wire.signature, 'base64url');
  if (
    key === undefined ||
    sig.length !== 64 ||
    sig.toString('base64url') !== wire.signature ||
    !verify(null, Buffer.from(coreKnowledgeExportSigningInput(wire.raw, wire.keyId)), key.key, sig)
  )
    throw new Error('core-export-signature-refused');
  const decoded: unknown = JSON.parse(wire.raw);
  if (JSON.stringify(decoded) !== wire.raw) throw new Error('core-export-noncanonical');
  const parsed = coreKnowledgeExportSchema.parse(decoded);
  if (Object.values(parsed.content.sectionRevisions).some((value) => value > parsed.revision))
    throw new Error('core-export-section-revision-refused');
  if (
    new Date(Date.parse(parsed.issuedAt)).toISOString() !== parsed.issuedAt ||
    new Date(Date.parse(parsed.expiresAt)).toISOString() !== parsed.expiresAt
  )
    throw new Error('core-export-instant-invalid');
  const issued = Date.parse(parsed.issuedAt),
    expires = Date.parse(parsed.expiresAt);
  if (
    issued > now + CLOCK_SKEW_MS ||
    expires <= issued ||
    expires - issued > CORE_KNOWLEDGE_EXPORT_MAX_AGE_MS ||
    (!allowExpired && now >= expires)
  )
    throw new Error('core-export-time-refused');
  // Zod constructs the fixed property order, so envelope re-signing or source object-key order cannot alter content identity.
  return immutable({
    revision: parsed.revision,
    contentDigest: hash(JSON.stringify(parsed.content)),
    issuedAt: parsed.issuedAt,
    expiresAt: parsed.expiresAt,
    content: parsed.content,
  });
}
export function verifyCoreKnowledgeExport(
  wireInput: unknown,
  keys: readonly CoreKnowledgeExportPublicKey[],
  now: number,
): VerifiedCoreKnowledgeExport {
  return verifyExport(wireInput, keys, now, false);
}
/** Durable CAS is a reviewed caller-owned port. Retain the highest accepted signed
 * wire even after expiry; never erase the rollback fence when the catalogue expires. */
export interface CoreKnowledgeExportCheckpoint {
  read(): Promise<CoreKnowledgeExportWire | null>;
  compareAndSet(expectedWireDigest: string | null, next: CoreKnowledgeExportWire): Promise<boolean>;
}
export interface CoreKnowledgeExportReadPort {
  readCurrent(signal: AbortSignal): Promise<unknown>;
}
const checkpointDigest = (wire: CoreKnowledgeExportWire) =>
  hash(JSON.stringify(wireSchema.parse(wire)));
export function createCoreKnowledgeExportConsumer(config: {
  readonly enabled?: boolean;
  readonly keys: readonly CoreKnowledgeExportPublicKey[];
  readonly source: CoreKnowledgeExportReadPort;
  readonly checkpoint: CoreKnowledgeExportCheckpoint;
  readonly clock: () => number;
}) {
  if (config.enabled === true) trustKeys(config.keys);
  const keys = Object.freeze(config.keys.map((k) => Object.freeze({ ...k })));
  async function freshCatalogue() {
    if (config.enabled !== true) return null;
    try {
      const current = await config.checkpoint.read();
      if (current === null) return null;
      const now = config.clock();
      const valid = verifyCoreKnowledgeExport(current, keys, now);
      const expiry = Math.min(
        Date.parse(valid.expiresAt),
        Date.parse(valid.issuedAt) + CORE_KNOWLEDGE_CATALOGUE_MAX_AGE_MS,
      );
      return now >= expiry ? null : { valid, expiresAt: new Date(expiry).toISOString() };
    } catch {
      return null;
    }
  }
  return Object.freeze({
    async sync(): Promise<'OFF' | 'ACCEPTED' | 'UNCHANGED' | 'HOLD'> {
      if (config.enabled !== true) return 'OFF';
      try {
        const wire = wireSchema.parse(
          await runWithinDeadline(config.clock, config.clock() + 5000, 5000, (signal) =>
            config.source.readCurrent(signal),
          ),
        );
        const next = verifyCoreKnowledgeExport(wire, keys, config.clock());
        const old = await config.checkpoint.read();
        if (old !== null) {
          const prior = verifyExport(old, keys, config.clock(), true);
          if (
            next.revision < prior.revision ||
            !sectionsAdvance(prior, next) ||
            (next.revision === prior.revision && next.contentDigest !== prior.contentDigest) ||
            Date.parse(next.issuedAt) < Date.parse(prior.issuedAt)
          )
            return 'HOLD';
          if (next.issuedAt === prior.issuedAt) {
            // Equal issue time is idempotent only, never a new revision or expiry.
            return next.revision === prior.revision && next.expiresAt === prior.expiresAt
              ? 'UNCHANGED'
              : 'HOLD';
          }
        }
        if (config.clock() >= Date.parse(next.expiresAt)) return 'HOLD';
        return (await config.checkpoint.compareAndSet(
          old === null ? null : checkpointDigest(old),
          Object.freeze(wire),
        ))
          ? 'ACCEPTED'
          : 'HOLD';
      } catch {
        return 'HOLD';
      }
    },
    async readCurrent(): Promise<VerifiedCoreKnowledgeExport | null> {
      if (config.enabled !== true) return null;
      try {
        const current = await config.checkpoint.read();
        return current === null ? null : verifyCoreKnowledgeExport(current, keys, config.clock());
      } catch {
        return null;
      }
    },
    async readLiveCatalogue(agent: KnowledgeExportAgent) {
      if (!['RIYA', 'ANISHA', 'AAROHI'].includes(agent)) return null;
      const fresh = await freshCatalogue();
      if (fresh === null) return null;
      const { valid, expiresAt } = fresh;
      const { categories, cities, areas, packs, sectionRevisions } = valid.content;
      // Public catalogue only. No policies, account eligibility, price or delivery timing.
      return immutable({
        revision: valid.revision,
        issuedAt: valid.issuedAt,
        expiresAt,
        sectionRevisions: {
          categories: sectionRevisions.categories,
          areas: sectionRevisions.areas,
          packs: sectionRevisions.packs,
          prices: sectionRevisions.prices,
        },
        categories,
        cities,
        areas,
        packs:
          agent === 'RIYA'
            ? []
            : packs.map(({ packId, name, leads, oncePerVendor }) => ({
                packId,
                name,
                leads,
                oncePerVendor,
              })),
      });
    },
    async readLivePackPrices(agent: KnowledgeExportAgent) {
      // Only an already-authorized vendor/prospect answer may use this separate price read.
      // Account eligibility and purchase authority remain signed per-turn Core facts.
      if (agent !== 'ANISHA' && agent !== 'AAROHI') return null;
      const fresh = await freshCatalogue();
      if (fresh === null) return null;
      return immutable({
        revision: fresh.valid.revision,
        expiresAt: fresh.expiresAt,
        packs: fresh.valid.content.packs.map(
          ({ packId, name, leads, pricePaise, oncePerVendor }) => ({
            packId,
            name,
            leads,
            pricePaise,
            oncePerVendor,
          }),
        ),
      });
    },
  });
}
export const coreKnowledgeExportCheckpointDigest = checkpointDigest;
export const coreKnowledgeExportDigestSchema = sha;

export const CORE_KNOWLEDGE_EXPORT_PATH = '/api/internal/jarvis/core-knowledge-export/v1/read';
export const CORE_KNOWLEDGE_EXPORT_REQUEST_DOMAIN = 'qfj.core-knowledge-export.request.http.sig.v1';
export function coreKnowledgeExportRequestSigningInput(raw: string, keyId: string): string {
  return [
    CORE_KNOWLEDGE_EXPORT_REQUEST_DOMAIN,
    'POST',
    CORE_KNOWLEDGE_EXPORT_PATH,
    'qf-jarvis',
    'quickfurno-core',
    keyId,
    hash(raw),
  ].join('\n');
}
/** Authenticated, fixed read endpoint using the existing bounded HTTP adapter.
 * The caller supplies enrolled credentials and the dedicated export trust set;
 * this module never reads files or environment variables. No retry. */
export function createCoreKnowledgeExportSource(input: {
  readonly enabled?: boolean;
  readonly environment: 'local' | 'staging' | 'production';
  readonly baseUrl: string;
  readonly requestKey: { readonly keyId: string; readonly key: KeyObject };
  readonly responseKeys: readonly CoreKnowledgeExportPublicKey[];
  readonly otherRoleKeys: readonly CoreKnowledgeExportPublicKey[];
  readonly clock: () => number;
  readonly post: CoreToolsPost;
  readonly requestId?: () => string;
}): CoreKnowledgeExportReadPort | undefined {
  if (input.enabled !== true) return undefined;
  trustKeys(input.responseKeys);
  if (
    input.requestKey.key.type !== 'private' ||
    input.requestKey.key.asymmetricKeyType !== 'ed25519' ||
    !id.safeParse(input.requestKey.keyId).success
  )
    throw new Error('core-export-request-role-invalid');
  const roles = [
    { keyId: input.requestKey.keyId, key: createPublicKey(input.requestKey.key) },
    ...input.responseKeys,
    ...input.otherRoleKeys,
  ];
  if (
    roles.some(
      (k) =>
        k.key.type !== 'public' ||
        k.key.asymmetricKeyType !== 'ed25519' ||
        !id.safeParse(k.keyId).success,
    ) ||
    new Set(roles.map((k) => k.keyId)).size !== roles.length ||
    new Set(roles.map((k) => hash(k.key.export({ type: 'spki', format: 'der' })))).size !==
      roles.length
  )
    throw new Error('core-export-role-separation-refused');
  const base = new URL(input.baseUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (
    base.pathname !== '/' ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !(
      base.protocol === 'https:' ||
      (input.environment === 'local' && local && base.protocol === 'http:')
    ) ||
    (input.environment === 'production' && base.origin !== 'https://quickfurno.in')
  )
    throw new Error('core-export-origin-refused');
  const endpoint = new URL(CORE_KNOWLEDGE_EXPORT_PATH, base).toString();
  return Object.freeze({
    async readCurrent(signal: AbortSignal): Promise<unknown> {
      signal.throwIfAborted();
      const now = input.clock();
      if (!Number.isSafeInteger(now)) throw new Error('core-export-clock-invalid');
      const requestId = z.uuid().parse((input.requestId ?? randomUUID)());
      const raw = JSON.stringify({
        protocol: CORE_KNOWLEDGE_EXPORT_PROTOCOL,
        version: 1,
        tenantId: 'quickfurno',
        caller: 'qf-jarvis',
        audience: 'quickfurno-core',
        requestId,
        issuedAt: new Date(now).toISOString(),
        deadlineAt: new Date(now + 5000).toISOString(),
      });
      const signature = sign(
        null,
        Buffer.from(coreKnowledgeExportRequestSigningInput(raw, input.requestKey.keyId)),
        input.requestKey.key,
      ).toString('base64url');
      const response = await input.post(endpoint, {
        method: 'POST',
        body: raw,
        redirect: 'error',
        signal,
        headers: {
          'content-type': 'application/json',
          'x-qfj-key-id': input.requestKey.keyId,
          'x-qfj-signature': signature,
        },
      });
      if (
        signal.aborted ||
        response.status !== 200 ||
        input.clock() >= now + 5000 ||
        Buffer.byteLength(response.raw, 'utf8') > MAX_BYTES
      )
        throw new Error('core-export-read-refused');
      const wire = wireSchema.parse(JSON.parse(response.raw) as unknown);
      verifyCoreKnowledgeExport(wire, input.responseKeys, input.clock());
      return wire;
    },
  });
}
