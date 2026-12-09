import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  createVendorCatalogReader,
  validateCatalogOrigin,
  vendorCatalogSigningInput,
  vendorCatalogSchema,
  VENDOR_CATALOG_PATH,
  VENDOR_CATALOG_PROTOCOL,
} from '../vendor-catalog.js';

const keys = generateKeyPairSync('ed25519');
const signingKey = { keyId: 'synthetic-catalog', privateKey: keys.privateKey };
const initial = Date.parse('2026-12-09T09:00:00.000Z');
const catalog = (time: number, total = 721) => ({
  version: 1,
  generatedAt: new Date(time).toISOString(),
  packs: [
    {
      name: 'Example pack',
      leads: 7,
      totalInr: total,
      perLeadInr: Math.round(total / 7),
      oncePerVendor: false,
      deliveryDays: null,
    },
  ],
  categories: [{ name: 'Example category', subcategories: ['Example subcategory'] }],
  cities: ['Example city'],
  areas: [{ name: 'Example area', city: 'Example city', zone: null }],
});
function fixture() {
  let time = initial;
  let total = 721;
  let mode:
    'ok' | 'offline' | 'mismatch' | 'old' | 'invalid' | 'big' | 'future' | 'wrong-content-type' =
    'ok';
  let seq = 0;
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    await Promise.resolve();
    expect(input).toBe('https://core.example.test' + VENDOR_CATALOG_PATH);
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('error');
    const raw = init?.body;
    if (typeof raw !== 'string') throw new Error('expected raw body');
    const request = JSON.parse(raw) as {
      protocol: string;
      version: number;
      caller: string;
      audience: string;
      tenantId: string;
      requestId: string;
      issuedAt: string;
    };
    expect(Object.keys(request).sort()).toEqual([
      'audience',
      'caller',
      'issuedAt',
      'protocol',
      'requestId',
      'tenantId',
      'version',
    ]);
    expect(request).toMatchObject({
      protocol: VENDOR_CATALOG_PROTOCOL,
      caller: 'qf-jarvis',
      audience: 'quickfurno-core',
      tenantId: 'quickfurno',
    });
    const headers = new Headers(init?.headers);
    const sig = headers.get('x-qfj-signature') ?? '';
    expect(
      verify(
        null,
        Buffer.from(
          vendorCatalogSigningInput(request.requestId, request.issuedAt, signingKey.keyId, raw),
        ),
        keys.publicKey,
        Buffer.from(sig, 'base64url'),
      ),
    ).toBe(true);
    expect(headers.get('x-qfj-key-id')).toBe(signingKey.keyId);
    if (mode === 'offline') return new Response('{}', { status: 503 });
    if (mode === 'big')
      return new Response('x'.repeat(524289), { headers: { 'content-type': 'application/json' } });
    const snapshot = catalog(
      mode === 'old' ? time - 60000 : mode === 'future' ? time + 5000 : time,
      total,
    );
    if (mode === 'invalid') Object.assign(snapshot, { vendorId: 'forbidden' });
    return Response.json(
      {
        protocol: VENDOR_CATALOG_PROTOCOL,
        version: 1,
        requestId: mode === 'mismatch' ? 'other' : request.requestId,
        catalog: snapshot,
      },
      { headers: mode === 'wrong-content-type' ? { 'content-type': 'text/plain' } : {} },
    );
  });
  const reader = createVendorCatalogReader({
    baseUrl: 'https://core.example.test',
    signingKey,
    clock: () => time,
    fetcher,
    requestId: () => 'fixture-' + String(++seq),
  });
  return {
    reader,
    fetcher,
    advance: (ms: number) => {
      time += ms;
    },
    deadline: () => time + 10000,
    price: (value: number) => {
      total = value;
    },
    setMode: (value: typeof mode) => {
      mode = value;
    },
  };
}
describe('vendor catalog Core #736 signed reader', () => {
  it('signs exact raw reference-only body; caches less than 60 seconds and sees admin changes', async () => {
    const f = fixture();
    expect((await f.reader.read(f.deadline()))?.packs[0]?.totalInr).toBe(721);
    f.price(728);
    f.advance(59999);
    expect((await f.reader.read(f.deadline()))?.packs[0]?.totalInr).toBe(721);
    expect(f.fetcher).toHaveBeenCalledOnce();
    f.advance(1);
    expect((await f.reader.read(f.deadline()))?.packs[0]?.totalInr).toBe(728);
    expect(f.fetcher).toHaveBeenCalledTimes(2);
  });
  it('never serves expired cache when upstream fails', async () => {
    const f = fixture();
    expect(await f.reader.read(f.deadline())).not.toBeNull();
    f.advance(60000);
    f.setMode('offline');
    expect(await f.reader.read(f.deadline())).toBeNull();
    f.setMode('ok');
    f.price(735);
    expect((await f.reader.read(f.deadline()))?.packs[0]?.totalInr).toBe(735);
  });
  it.each(['mismatch', 'old', 'invalid', 'big', 'future', 'wrong-content-type'] as const)(
    'fails closed on %s',
    async (mode) => {
      const f = fixture();
      f.setMode(mode);
      expect(await f.reader.read(f.deadline())).toBeNull();
    },
  );
  it('coalesces concurrent refresh without extending TTL', async () => {
    const f = fixture();
    const values = await Promise.all(Array.from({ length: 10 }, () => f.reader.read(f.deadline())));
    expect(values.every((value) => value !== null)).toBe(true);
    expect(f.fetcher).toHaveBeenCalledOnce();
  });
  it('refuses too-short deadline without a call', async () => {
    const f = fixture();
    expect(await f.reader.read(initial + 200)).toBeNull();
    expect(f.fetcher).not.toHaveBeenCalled();
  });
  it('rejects credential-like, URL-like and extra identity data', () => {
    const c = catalog(initial);
    expect(vendorCatalogSchema.safeParse(c).success).toBe(true);
    for (const bad of [
      { ...c, packs: [{ ...c.packs[0], totalInr: 0 }] },
      { ...c, packs: [{ ...c.packs[0], name: 'Call 9999999999' }] },
      { ...c, categories: [{ name: 'Visit www.example.com', subcategories: [] }] },
      { ...c, cities: ['Line\nbreak'] },
      { ...c, areas: [{ ...c.areas[0], latitude: 12.3 }] },
    ])
      expect(vendorCatalogSchema.safeParse(bad).success).toBe(false);
  });
  it.each([
    'http://core.example.test',
    'https://user:pass@core.example.test',
    'https://core.example.test/foo',
    'https://core.example.test/?x=1',
    'https://core.example.test/#hash',
  ])('refuses unsafe origin %s', (url) => {
    expect(() => validateCatalogOrigin(url, false)).toThrow();
  });
});
