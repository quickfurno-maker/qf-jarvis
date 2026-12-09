import { createHash, randomUUID, sign } from 'node:crypto';
import { z } from 'zod';
import type { SigningKey } from './protocol.js';

/** Interoperability: Core #736, same signed-request domain layout as service availability.
 * Public reference data only; no sender identifiers or account data are accepted or sent. */
export const VENDOR_CATALOG_PATH = '/api/internal/jarvis/vendor-catalog';
export const VENDOR_CATALOG_PROTOCOL = 'qfj.core.vendor-catalog.read';
export const VENDOR_CATALOG_DOMAIN = 'qfj.core.vendor-catalog.http.sig.v1';
const TTL_MS = 60_000;
const MAX_BYTES = 524_288;
const label = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .,'&()/+\u2013-]*$/u)
  .refine(
    (s) =>
      s === s.trim() &&
      !/\s{2,}|(?:www\.|https?:|\b[a-z0-9-]+\.(?:com|net|org|in|co|io)\b)|(?:\+\d[\d\s().-]{6,}\d|\d{10,})/iu.test(
        s,
      ),
  )
  .refine(
    (s) =>
      !/(?<![\d.])[+-]?(?:[0-8]?\d|90)\.\d{3,}\s*[,;/|]\s*[+-]?(?:1[0-7]\d|[0-9]?\d)\.\d{3,}(?![\d.])/u.test(
        s,
      ),
  );
const instant = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u)
  .refine((s) => Number.isFinite(Date.parse(s)));
const money = z.number().int().min(1).max(9_999_999);
const pack = z
  .strictObject({
    name: label,
    leads: z.number().int().min(1).max(10_000),
    totalInr: money,
    perLeadInr: money,
    oncePerVendor: z.boolean(),
    deliveryDays: z.number().int().min(1).max(365).nullable(),
  })
  .refine((p) => Math.round(p.totalInr / p.leads) === p.perLeadInr);
export const vendorCatalogSchema = z.strictObject({
  version: z.literal(1),
  generatedAt: instant,
  packs: z.array(pack).max(12),
  categories: z
    .array(z.strictObject({ name: label, subcategories: z.array(label).max(40) }))
    .max(40),
  cities: z.array(label).max(64),
  areas: z.array(z.strictObject({ name: label, city: label, zone: label.nullable() })).max(200),
});
export type VendorCatalog = z.infer<typeof vendorCatalogSchema>;
const responseSchema = z.strictObject({
  protocol: z.literal(VENDOR_CATALOG_PROTOCOL),
  version: z.literal(1),
  requestId: z.string(),
  catalog: vendorCatalogSchema,
});
export interface VendorCatalogReader {
  read(deadlineMs: number): Promise<VendorCatalog | null>;
}
interface CatalogReaderConfig {
  baseUrl: string;
  signingKey: SigningKey;
  clock?: () => number;
  fetcher?: typeof fetch;
  requestId?: () => string;
}
export function validateCatalogOrigin(value: string, local: boolean): string {
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    !(url.protocol === 'https:' || (local && loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('vendor-catalog-origin-invalid');
  }
  return url.origin;
}
export function vendorCatalogSigningInput(
  requestId: string,
  issuedAt: string,
  keyId: string,
  raw: string,
): string {
  return [
    VENDOR_CATALOG_DOMAIN,
    'POST',
    VENDOR_CATALOG_PATH,
    'qf-jarvis',
    'quickfurno-core',
    requestId,
    issuedAt,
    keyId,
    createHash('sha256').update(raw, 'utf8').digest('base64url'),
  ].join('\n');
}
async function boundedJson(response: Response): Promise<unknown> {
  if (
    response.status !== 200 ||
    !response.body ||
    response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  )
    throw new Error('vendor-catalog-unavailable');
  const declared = response.headers.get('content-length');
  if (declared !== null && (!/^\d+$/u.test(declared) || Number(declared) > MAX_BYTES))
    throw new Error('vendor-catalog-body-limit');
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_BYTES) throw new Error('vendor-catalog-body-limit');
      chunks.push(chunk.value);
    }
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return JSON.parse(raw) as unknown;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Process-local, non-personal cache. No stale-on-error, no persisted fallback. */
export function createVendorCatalogReader(config: CatalogReaderConfig): VendorCatalogReader {
  const endpoint = new URL(VENDOR_CATALOG_PATH, config.baseUrl).toString();
  const clock = config.clock ?? Date.now;
  const fetcher = config.fetcher ?? fetch;
  let cached: { catalog: VendorCatalog; expiresAt: number } | null = null;
  let pending: Promise<VendorCatalog | null> | null = null;
  const fresh = (time: number): VendorCatalog | null =>
    cached !== null &&
    time < cached.expiresAt &&
    time >= Date.parse(cached.catalog.generatedAt) - 1000
      ? cached.catalog
      : null;
  async function refresh(deadlineMs: number): Promise<VendorCatalog | null> {
    const start = clock();
    const timeout = Math.min(2500, deadlineMs - start - 250);
    if (timeout < 100) return null;
    const requestId = (config.requestId ?? randomUUID)();
    const issuedAt = new Date(start).toISOString();
    const raw = JSON.stringify({
      protocol: VENDOR_CATALOG_PROTOCOL,
      version: 1,
      caller: 'qf-jarvis',
      audience: 'quickfurno-core',
      requestId,
      issuedAt,
      tenantId: 'quickfurno',
    });
    try {
      const signature = sign(
        null,
        Buffer.from(
          vendorCatalogSigningInput(requestId, issuedAt, config.signingKey.keyId, raw),
          'utf8',
        ),
        config.signingKey.privateKey,
      ).toString('base64url');
      const response = await fetcher(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
        headers: {
          'content-type': 'application/json',
          'x-qfj-key-id': config.signingKey.keyId,
          'x-qfj-signature': signature,
        },
        body: raw,
      });
      const value = responseSchema.parse(await boundedJson(response));
      const now = clock();
      const generated = Date.parse(value.catalog.generatedAt);
      const expiresAt = Math.min(start, generated) + TTL_MS;
      if (
        value.requestId !== requestId ||
        generated > now + 1000 ||
        now < start ||
        now >= deadlineMs - 250 ||
        now >= expiresAt
      )
        return null;
      cached = { catalog: value.catalog, expiresAt };
      return value.catalog;
    } catch {
      return null;
    }
  }
  return {
    async read(deadlineMs) {
      const now = clock();
      if (now >= deadlineMs - 250) return null;
      if (
        cached !== null &&
        now < cached.expiresAt &&
        now >= Date.parse(cached.catalog.generatedAt) - 1000
      )
        return cached.catalog;
      cached = null;
      pending ??= refresh(deadlineMs).finally(() => {
        pending = null;
      });
      // Another caller's refresh may have a later deadline: bound this caller too.
      await pending;
      const current = clock();
      return current < deadlineMs - 250 ? fresh(current) : null;
    },
  };
}
