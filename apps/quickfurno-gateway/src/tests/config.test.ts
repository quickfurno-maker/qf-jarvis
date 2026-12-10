import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadGatewayConfig } from '../config.js';

const roots: string[] = [];
function root(): string {
  const value = mkdtempSync(join(tmpdir(), 'qfj-phase13-gateway-'));
  roots.push(value);
  return value;
}

function keyPair(keyId: string) {
  const pair = generateKeyPairSync('ed25519');
  return {
    verification: {
      keyId,
      publicKeyPem: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    },
    signing: {
      keyId,
      privateKeyPem: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    },
  };
}

function config(over: Record<string, unknown> = {}) {
  const quickfurnoOld = keyPair('qf.old');
  const quickfurnoNew = keyPair('qf.new');
  const jarvis = keyPair('jarvis.current');
  return {
    schemaVersion: 1,
    environment: 'production',
    serviceId: 'qf-jarvis.quickfurno-gateway',
    quickfurnoVerificationKeys: [quickfurnoOld.verification, quickfurnoNew.verification],
    jarvisSigningKey: jarvis.signing,
    maxClockSkewMs: 60_000,
    replayTtlMs: 120_000,
    replayMaxEntries: 10_000,
    ...over,
  };
}

afterEach(() => {
  for (const value of roots.splice(0)) rmSync(value, { recursive: true, force: true });
});

describe('Phase 13 gateway deployment config', () => {
  it('accepts an overlapping QuickFurno verification keyset for zero-downtime rotation', () => {
    const dir = root();
    const path = join(dir, 'gateway.json');
    writeFileSync(path, JSON.stringify(config()));
    const loaded = loadGatewayConfig(path);
    expect(loaded.schemaVersion).toBe(1);
    expect(loaded.environment).toBe('production');
    expect(loaded.serviceId).toBe('qf-jarvis.quickfurno-gateway');
    expect(loaded.verificationKeys.map((key) => key.keyId)).toEqual(['qf.old', 'qf.new']);
  });

  it.each([
    ['wrong schema', { schemaVersion: 2 }],
    ['wrong environment', { environment: 'unknown' }],
    ['wrong service identity', { serviceId: 'qf-jarvis.other' }],
    ['invalid support switch', { vendorSupportEnabled: 'true' }],
    ['invalid Riya rescue switch', { riyaLeadRescueEnabled: 'true' }],
    ['invalid preregistration switch', { anishaPreregistrationEnabled: 'true' }],
    ['catalog path injection', { vendorCatalogBaseUrl: 'https://core.example.test/path' }],
    ['catalog insecure production origin', { vendorCatalogBaseUrl: 'http://localhost' }],
    ['unknown config field', { vendorSupportUnknown: true }],
  ])('fails closed on %s', (_label, over) => {
    const dir = root();
    const path = join(dir, 'gateway.json');
    writeFileSync(path, JSON.stringify(config(over)));
    expect(() => loadGatewayConfig(path)).toThrow('gateway_config_invalid');
  });

  it('requires an explicit boolean support switch and otherwise leaves it absent', () => {
    const path = join(root(), 'gateway.json');
    writeFileSync(path, JSON.stringify(config()));
    expect(loadGatewayConfig(path).vendorSupportEnabled).toBeUndefined();
    writeFileSync(path, JSON.stringify(config({ vendorSupportEnabled: false })));
    expect(loadGatewayConfig(path).vendorSupportEnabled).toBe(false);
    writeFileSync(path, JSON.stringify(config({ vendorSupportEnabled: true })));
    expect(loadGatewayConfig(path).vendorSupportEnabled).toBe(true);
  });

  it('requires explicit opt-in for preregistration independently of registered vendor support', () => {
    const path = join(root(), 'gateway.json');
    writeFileSync(path, JSON.stringify(config({ vendorSupportEnabled: true })));
    expect(loadGatewayConfig(path).anishaPreregistrationEnabled).toBeUndefined();
    writeFileSync(
      path,
      JSON.stringify(config({ vendorSupportEnabled: false, anishaPreregistrationEnabled: true })),
    );
    expect(loadGatewayConfig(path).anishaPreregistrationEnabled).toBe(true);
    expect(loadGatewayConfig(path).vendorSupportEnabled).toBe(false);
    writeFileSync(path, JSON.stringify(config({ anishaPreregistrationEnabled: false })));
    expect(loadGatewayConfig(path).anishaPreregistrationEnabled).toBe(false);
  });

  it('requires explicit Riya rescue opt-in independently of vendor lanes', () => {
    const path = join(root(), 'gateway.json');
    writeFileSync(
      path,
      JSON.stringify(config({ anishaPreregistrationEnabled: true, vendorSupportEnabled: true })),
    );
    expect(loadGatewayConfig(path).riyaLeadRescueEnabled).toBeUndefined();
    writeFileSync(path, JSON.stringify(config({ riyaLeadRescueEnabled: false })));
    expect(loadGatewayConfig(path).riyaLeadRescueEnabled).toBe(false);
    writeFileSync(path, JSON.stringify(config({ riyaLeadRescueEnabled: true })));
    expect(loadGatewayConfig(path).riyaLeadRescueEnabled).toBe(true);
  });

  it('allows a trusted HTTPS catalog origin without enabling the lane', () => {
    const path = join(root(), 'gateway.json');
    writeFileSync(
      path,
      JSON.stringify(config({ vendorCatalogBaseUrl: 'https://core.example.test/' })),
    );
    const loaded = loadGatewayConfig(path);
    expect(loaded.vendorCatalogBaseUrl).toBe('https://core.example.test');
    expect(loaded.anishaPreregistrationEnabled).toBeUndefined();
  });

  it('accepts new-key-only after the overlap window', () => {
    const dir = root();
    const path = join(dir, 'gateway.json');
    const quickfurnoNew = keyPair('qf.new');
    writeFileSync(
      path,
      JSON.stringify(config({ quickfurnoVerificationKeys: [quickfurnoNew.verification] })),
    );
    expect(loadGatewayConfig(path).verificationKeys.map((key) => key.keyId)).toEqual(['qf.new']);
  });
});
