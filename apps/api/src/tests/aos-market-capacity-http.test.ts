import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import type { QfjScaleHttpPost } from '@qf-jarvis/cross-system-scale-contract';

import { createQuickFurnoAosMarketCapacityReader } from '../aos/quickfurno-market-capacity-http.js';

const PATH = '/api/internal/jarvis/aos-market-capacity';
const DOMAIN = 'qfj.aos.market-capacity.http.sig.v1';
const keys = generateKeyPairSync('ed25519');
const keyId = 'jarvis-aos-test';
const privateKeyPem = keys.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

function digest(body: string): string {
  return createHash('sha256').update(Buffer.from(body, 'utf8')).digest('base64url');
}
function signedInput(body: string, requestId: string, issuedAt: string): string {
  return [
    DOMAIN,
    'POST',
    PATH,
    'qf-jarvis',
    'quickfurno-core',
    requestId,
    issuedAt,
    keyId,
    digest(body),
  ].join('\n');
}
function config(httpPost: QfjScaleHttpPost) {
  return {
    baseUrl: 'https://quickfurno.example/',
    keyId,
    privateKeyPem,
    clock: () => '2026-10-09T12:00:00.000Z',
    requestId: () => 'aos-capacity-request-1',
    httpPost,
    timeoutMs: 2500,
  };
}
function response(requestId: string) {
  return {
    protocol: 'qfj.aos.market-capacity.read',
    version: 1,
    requestId,
    snapshot: {
      protocol: 'qfj.aos.market-capacity.snapshot.v2',
      supplyBasis: 'SERVICE_AREAS_OR_WHOLE_CITY_V1',
      population: 'LIVE_ONLY',
      observedAt: '2026-10-09T12:00:00.000Z',
      windowDays: 90,
      vendorOpportunityPerLead: 3,
      responseEvidence: 'UNAVAILABLE',
      coverage: {
        demandRows: 300,
        excludedDemandRows: 2,
        vendorRows: 124,
        excludedVendorRows: 4,
        assignmentRows: 900,
        cellsTotal: 1,
        cellsReturned: 1,
        cellsTruncated: false,
      },
      cells: [
        {
          cellRef: 'market.pune.wakad.plumber',
          cityRef: 'pune',
          localityRef: 'wakad',
          categoryRef: 'plumber',
          demand7d: 70,
          demand30d: 300,
          demand90d: 900,
          registeredSupply: 120,
          eligibleSupply: 110,
          activeSupply: 115,
          creditReadySupply: 100,
          threeVendorFillRate: 0.98,
          supplyBreakdown: {
            selectedAreas: {
              registeredSupply: 100,
              eligibleSupply: 90,
              activeSupply: 95,
              creditReadySupply: 85,
            },
            wholeCity: {
              registeredSupply: 20,
              eligibleSupply: 20,
              activeSupply: 20,
              creditReadySupply: 15,
            },
          },
        },
      ],
    },
  };
}

describe('AOS market-capacity signed Core reader', () => {
  it('signs the exact request bytes and accepts only the bounded aggregate snapshot', async () => {
    const post = vi.fn<QfjScaleHttpPost>((url, init) => {
      expect(url).toBe('https://quickfurno.example' + PATH);
      const request = JSON.parse(init.body) as Record<string, unknown>;
      expect(request).toMatchObject({
        protocol: 'qfj.aos.market-capacity.read',
        version: 1,
        caller: 'qf-jarvis',
        audience: 'quickfurno-core',
        tenantId: 'quickfurno',
      });
      const signature = init.headers['x-qfj-signature'];
      expect(signature).toBeDefined();
      expect(
        verify(
          null,
          Buffer.from(
            signedInput(init.body, String(request['requestId']), String(request['issuedAt'])),
            'utf8',
          ),
          keys.publicKey,
          Buffer.from(signature ?? '', 'base64url'),
        ),
      ).toBe(true);
      return Promise.resolve({
        status: 200,
        text: () => Promise.resolve(JSON.stringify(response(String(request['requestId'])))),
      });
    });

    const result = await createQuickFurnoAosMarketCapacityReader(config(post)).read('quickfurno');
    expect(result.responseEvidence).toBe('UNAVAILABLE');
    expect(result.supplyBasis).toBe('SERVICE_AREAS_OR_WHOLE_CITY_V1');
    expect(result.population).toBe('LIVE_ONLY');
    expect(result.cells[0]).toMatchObject({
      cellRef: 'market.pune.wakad.plumber',
      demand30d: 300,
      creditReadySupply: 100,
      threeVendorFillRate: 0.98,
    });
    expect(JSON.stringify(result)).not.toMatch(/phone|email|message|name/iu);
    expect(post).toHaveBeenCalledOnce();
  });

  it.each([
    'legacy',
    'radius',
    'test-population',
    'duplicate-cell',
    'breakdown-overlap',
    'excluded-supply',
    'unknown-field',
    'truncated-mismatch',
  ] as const)('rejects %s rather than reporting false capacity', async (variant) => {
    const post = vi.fn<QfjScaleHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      const raw = response(String(request['requestId']));
      const snapshot = raw.snapshot;
      const cell = snapshot.cells[0];
      if (cell === undefined) throw new Error('fixture');
      if (variant === 'legacy') {
        Object.assign(snapshot, { protocol: 'qfj.aos.market-capacity.snapshot.v1' });
      }
      if (variant === 'radius') Object.assign(snapshot, { supplyBasis: 'RADIUS' });
      if (variant === 'test-population') Object.assign(snapshot, { population: 'TEST_INCLUDED' });
      if (variant === 'duplicate-cell') {
        snapshot.cells.push({ ...cell, cellRef: 'duplicate-ref' });
        snapshot.coverage.cellsTotal = 2;
        snapshot.coverage.cellsReturned = 2;
      }
      if (variant === 'breakdown-overlap') cell.supplyBreakdown.wholeCity.registeredSupply++;
      if (variant === 'excluded-supply') snapshot.coverage.excludedVendorRows = 5;
      if (variant === 'unknown-field') Object.assign(cell, { vendorId: 'forbidden' });
      if (variant === 'truncated-mismatch') snapshot.coverage.cellsTotal = 2;
      return Promise.resolve({ status: 200, text: () => Promise.resolve(JSON.stringify(raw)) });
    });
    await expect(
      createQuickFurnoAosMarketCapacityReader(config(post)).read('quickfurno'),
    ).rejects.toThrow('aos-market-capacity-response-invalid');
  });

  it('fails closed on structurally inconsistent supply aggregates', async () => {
    const post = vi.fn<QfjScaleHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      const body = response(String(request['requestId']));
      const [cell] = body.snapshot.cells;
      if (cell === undefined) throw new TypeError('fixture-invalid');
      cell.creditReadySupply = 111;
      cell.eligibleSupply = 110;
      return Promise.resolve({ status: 200, text: () => Promise.resolve(JSON.stringify(body)) });
    });
    await expect(
      createQuickFurnoAosMarketCapacityReader(config(post)).read('quickfurno'),
    ).rejects.toThrow('aos-market-capacity-response-invalid');
  });
});
