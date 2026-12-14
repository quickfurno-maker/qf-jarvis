import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  verify,
} from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { requireProductionCoreToolSelector } from '../quickfurno-whatsapp/production-worker.js';
import {
  signSupportResponse,
  verifySupportRequest,
  type TurnBinding,
} from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import { createVendorSupportCore } from '../quickfurno-whatsapp/vendor-support-core.js';
import { createQuickFurnoWhatsAppAuthorityReader } from '../quickfurno-whatsapp/quickfurno-http.js';
import {
  QFJ_WHATSAPP_TURN_MATERIAL_PATH,
  QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN,
} from '../quickfurno-whatsapp/contracts.js';

import {
  CANONICAL_AOS_SHADOW_DEPLOYMENT,
  assertActiveProductionProvider,
  enableCanonicalAosShadow,
  loadQuickFurnoWhatsAppProductionWorkerConfig,
} from '../quickfurno-whatsapp/production-worker-config.js';

const SYNTHETIC_CA_PEM = [
  '-----BEGIN CERTIFICATE-----',
  'MIIDMTCCAhmgAwIBAgIUJ9cLatTARkdFQCjPOyzGZUTOIUUwDQYJKoZIhvcNAQEL',
  'BQAwKDEmMCQGA1UEAwwdUUYgSmFydmlzIFN5bnRoZXRpYyBUZXN0IENBIDEwHhcN',
  'MjYwNzEyMTMyMzM4WhcNMzYwNzA5MTMyMzM4WjAoMSYwJAYDVQQDDB1RRiBKYXJ2',
  'aXMgU3ludGhldGljIFRlc3QgQ0EgMTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCC',
  'AQoCggEBALm4GDo3Sa9D8tH+NJrBoYTgSQDhSDoZ54ToMDZN9YjBrwETt3HCI+Br',
  'MR9GhfHXQNdeuoNAsgPoYI8w/SqNapIwMnTSRt+m+3GqHOvRomH3Av6W/ikgAoMu',
  '5DBkhEZg0fRScLzs9jpYorgK7t5BHf7O6QhufLb9hE4OR8MjnmLX3iWM/MHUey35',
  'S6X2vPdyKK/tOmuMXOTlfxCkoG2/r8Hsnm/cSsdMVtu7wrVOQrYieyGu9OdU9EuH',
  'nXddrGwv2Qe6tdaV+juUCrQouJ5lAh3YzMRo2JGGgweovochI/nIB7dJzY9HcsXE',
  'AjR2L/aINyQZIDl5Ox3rK1ISh7WGbMkCAwEAAaNTMFEwHQYDVR0OBBYEFMdJTdWr',
  'GQz19uI+1sMhvJIbKYBwMB8GA1UdIwQYMBaAFMdJTdWrGQz19uI+1sMhvJIbKYBw',
  'MA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAK8Snt0sZ5RKFz8X',
  'p+tLO5szWETi1gPCiZgIUunefYQWLGzk7oDiFSn1vKhsc85Vy03OihMRj7qdU6oT',
  'ysydLXLXKZaz3hvLsVK+fv9BqXt4liqLpKxSJ7tXFQjp/b1Q7HdsHyzLWMDJnzS1',
  '+3BXU5SEgssS2SlU9M4x28doEV3lgwa61w7nhUvHrGxutZhOi/9dnM5G9mODWqzX',
  'X25zHRH6kU0OpzrjRrFspT/rrz1cK551nC470oU8YN98/y8n9T8bl+APwoNajdjm',
  'M0I+UZjvf2HtaLNO6F2iDbinWe/FhOcJ8DKVHLyDBEler91FtIYyots4+rcjHlPe',
  'eCGJzJ0=',
  '-----END CERTIFICATE-----',
].join('\n');

const roots: string[] = [];
function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'qfj-worker-'));
  roots.push(root);
  return root;
}
afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

function source(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), 'utf8');
}

function validConfig(root: string) {
  const sealFile = join(root, 'seal.json');
  const keyFile = join(root, 'groq.key');
  const caFile = join(root, 'postgres-ca.pem');
  const signingFile = join(root, 'quickfurno-signing.key');
  const embeddingFile = join(root, 'embedding.key');
  const spool = join(root, 'spool');
  const kill = join(root, 'disabled');
  const operationalSnapshotFile = join(root, 'worker-observation.json');
  writeFileSync(sealFile, '{}');
  writeFileSync(keyFile, 'synthetic-not-read-by-config-loader');
  writeFileSync(caFile, SYNTHETIC_CA_PEM);
  writeFileSync(signingFile, 'synthetic-signing-key-not-used-by-loader-test');
  writeFileSync(embeddingFile, 'synthetic-embedding-token-not-used-by-loader-test');
  return {
    schemaVersion: 1,
    environment: 'production',
    serviceId: 'qf-jarvis.whatsapp-worker',
    revision: 'a'.repeat(40),
    deploymentMode: 'SINGLE_OWNER',
    sealFile,
    groqCredentialReference: 'groq.qfj.production.v1',
    groqCredentialFile: keyFile,
    database: {
      connectionString: 'postgresql://qf_test@db.example.invalid/qf_test',
      tls: { mode: 'verify-full', caFile },
    },
    quickfurno: {
      baseUrl: 'https://quickfurno.example/',
      keyId: 'qfj.prod.1',
      privateKeyFile: signingFile,
      timeoutMs: 5000,
    },
    knowledge: {
      mode: 'HYBRID',
      revision: 'knowledge.quickfurno.release.1',
      embedding: {
        executionClass: 'HOSTED',
        endpoint: 'https://embedding.example/v1/embeddings',
        modelRef: 'embedding-model-v1',
        credentialFile: embeddingFile,
        timeoutMs: 20000,
        maxBatchItems: 64,
        maxInputChars: 64000,
      },
      agents: {
        RIYA: { topicFilters: [], candidatePool: 64, maxResults: 8, maxContentChars: 4096 },
        ANISHA: { topicFilters: [], candidatePool: 64, maxResults: 8, maxContentChars: 4096 },
        AAROHI: { topicFilters: [], candidatePool: 64, maxResults: 8, maxContentChars: 4096 },
      },
    },
    concurrency: {
      globalMaxConcurrentTurns: 200,
      maxConcurrentByAgent: { RIYA: 200, ANISHA: 200, AAROHI: 200 },
      modelGateway: { maxConcurrent: 50, maxQueue: 150 },
    },
    spoolDirectory: spool,
    killSwitchFile: kill,
    operationalSnapshotFile,
    runtimeId: 'qfj.whatsapp.production.v1',
    policyRevision: 'policy.quickfurno.production.v1',
    idlePollMs: 500,
    staleProcessingMs: 300000,
  };
}

describe('dedicated vendor-support worker request signing identity', () => {
  function fixture() {
    const root = tempRoot();
    const base = validConfig(root);
    const legacy = generateKeyPairSync('ed25519');
    const gateway = generateKeyPairSync('ed25519');
    const request = generateKeyPairSync('ed25519');
    const core = generateKeyPairSync('ed25519');
    const pem = (pair: typeof request) =>
      pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    const fingerprint = (pair: typeof request) =>
      createHash('sha256')
        .update(pair.publicKey.export({ format: 'der', type: 'spki' }))
        .digest('hex');
    const requestFile = join(root, 'vendor-support-request.key');
    const responseFile = join(root, 'core-response.pem');
    writeFileSync(base.quickfurno.privateKeyFile, pem(legacy));
    writeFileSync(requestFile, pem(request));
    writeFileSync(responseFile, core.publicKey.export({ type: 'spki', format: 'pem' }));
    const { spoolDirectory: _legacySpool, ...rest } = base;
    const input = {
      ...rest,
      agentLanes: ['RIYA', 'ANISHA'],
      turnStore: { mode: 'POSTGRES' },
      vendorSupport: {
        mode: 'TICKET_ONLY',
        requestKey: { keyId: 'vendor-request-test', privateKeyFile: requestFile },
        gatewaySigningIdentity: {
          keyId: 'gateway-response-test',
          spkiSha256: fingerprint(gateway),
        },
        coreResponseKeys: [{ keyId: 'core-response-test', publicKeyFile: responseFile }],
      },
    };
    const load = (config: unknown = input) => {
      const path = join(root, 'worker.json');
      writeFileSync(path, JSON.stringify(config));
      return loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    };
    return {
      input,
      load,
      legacy,
      gateway,
      request,
      core,
      pem,
      fingerprint,
      requestFile,
      responseFile,
    };
  }
  it('requires an absolute dedicated request key and public gateway identity whenever vendor support is present', () => {
    const f = fixture();
    const support = f.input.vendorSupport;
    const { requestKey: _request, ...missing } = support;
    const { gatewaySigningIdentity: _gateway, ...missingGateway } = support;
    for (const vendorSupport of [
      missing,
      missingGateway,
      { ...support, requestKey: { ...support.requestKey, privateKeyFile: 'relative.key' } },
      { ...support, requestKey: { ...support.requestKey, keyId: 'invalid key id' } },
      {
        ...support,
        gatewaySigningIdentity: { ...support.gatewaySigningIdentity, spkiSha256: 'invalid' },
      },
    ])
      expect(() => f.load({ ...f.input, vendorSupport })).toThrow(
        'production-worker-config-invalid',
      );
    const { vendorSupport: _support, ...withoutSupport } = f.input;
    expect(f.load(withoutSupport).vendorSupport).toBeUndefined();
  });
  it('keeps the work-photo reminder off unless explicitly enabled', () => {
    const f = fixture();
    const support = f.input.vendorSupport;
    expect(f.load().vendorSupport?.photoReminderEnabled).toBeUndefined();
    for (const enabled of [false, true]) {
      expect(
        f.load({ ...f.input, vendorSupport: { ...support, photoReminderEnabled: enabled } })
          .vendorSupport?.photoReminderEnabled,
      ).toBe(enabled);
    }
    expect(() =>
      f.load({ ...f.input, vendorSupport: { ...support, photoReminderEnabled: 'true' } }),
    ).toThrow('production-worker-config-invalid');
  });
  it('loads separate signers without changing the ordinary Core signer', () => {
    const f = fixture();
    const config = f.load();
    expect(config.vendorSupport?.requestKey.keyId).toBe('vendor-request-test');
    expect(config.quickfurno.keyId).toBe(f.input.quickfurno.keyId);
    expect(
      createPublicKey(createPrivateKey(config.quickfurno.privateKeyPem)).equals(f.legacy.publicKey),
    ).toBe(true);
    const dedicated = config.vendorSupport?.requestKey;
    if (dedicated === undefined) throw new Error('expected dedicated signer');
    expect(
      createPublicKey(createPrivateKey(dedicated.privateKeyPem)).equals(f.request.publicKey),
    ).toBe(true);
  });
  it('refuses reused IDs even when the key bytes differ', () => {
    const f = fixture();
    const support = f.input.vendorSupport;
    for (const keyId of [
      f.input.quickfurno.keyId,
      support.gatewaySigningIdentity.keyId,
      'core-response-test',
    ]) {
      expect(() =>
        f.load({
          ...f.input,
          vendorSupport: { ...support, requestKey: { ...support.requestKey, keyId } },
        }),
      ).toThrow('production-worker-config-invalid');
    }
  });
  it('refuses reused key material even under new IDs and different PEM whitespace', () => {
    const f = fixture();
    for (const pair of [f.legacy, f.gateway, f.core]) {
      writeFileSync(f.requestFile, f.pem(pair).replace(/\n/gu, '\r\n') + '\n');
      expect(() => f.load()).toThrow('production-worker-config-invalid');
    }
    writeFileSync(f.requestFile, f.pem(f.request));
    const support = f.input.vendorSupport;
    const second = join(f.responseFile, '../second.pem');
    writeFileSync(second, f.request.publicKey.export({ format: 'pem', type: 'spki' }));
    expect(() =>
      f.load({
        ...f.input,
        vendorSupport: {
          ...support,
          coreResponseKeys: [
            ...support.coreResponseKeys,
            { keyId: 'second-response', publicKeyFile: second },
          ],
        },
      }),
    ).toThrow('production-worker-config-invalid');
  });
  it('refuses missing, oversized, malformed, public-only and non-Ed25519 private key files', () => {
    const f = fixture();
    unlinkSync(f.requestFile);
    expect(() => f.load()).toThrow('production-worker-config-invalid');
    for (const bad of [
      'x'.repeat(32 * 1024 + 1),
      'malformed',
      f.request.publicKey.export({ format: 'pem', type: 'spki' }),
      generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({
        format: 'pem',
        type: 'pkcs8',
      }),
    ]) {
      writeFileSync(f.requestFile, bad);
      expect(() => f.load()).toThrow('production-worker-config-invalid');
    }
  });
  it('refuses a non-Ed25519 Core verification key', () => {
    const f = fixture();
    writeFileSync(
      f.responseFile,
      generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({
        format: 'pem',
        type: 'spki',
      }),
    );
    expect(() => f.load()).toThrow('production-worker-config-invalid');
  });
  it('proves actual vendor-support and Riya HTTP signatures use the separate configured keys', async () => {
    const f = fixture();
    const config = f.load();
    const support = config.vendorSupport;
    if (support === undefined) throw new Error('expected vendor support');
    const now = '2026-12-10T05:00:00.000Z';
    const clock = () => Date.parse(now);
    const requestId = '11111111-1111-4111-8111-111111111111';
    const binding: TurnBinding = {
      tenantId: 'quickfurno',
      actor: 'ANISHA',
      vendorId: '22222222-2222-4222-8222-222222222222',
      conversationId: '33333333-3333-4333-8333-333333333333',
      inboundMessageId: '44444444-4444-4444-8444-444444444444',
      channel: 'WHATSAPP',
      expectedRevision: 4,
    };
    const vendor = createVendorSupportCore({
      baseUrl: config.quickfurno.baseUrl,
      requestKey: {
        keyId: support.requestKey.keyId,
        key: createPrivateKey(support.requestKey.privateKeyPem),
      },
      responseKeys: support.coreResponseKeys.map((k) => ({
        keyId: k.keyId,
        key: createPublicKey(k.publicKeyPem),
      })),
      clock,
      requestId: () => requestId,
      post: (_url, wire) => {
        expect(wire.headers['x-qfj-key-id']).toBe(support.requestKey.keyId);
        const request = verifySupportRequest(
          'read',
          wire.body,
          wire.headers,
          [{ keyId: support.requestKey.keyId, key: f.request.publicKey }],
          clock(),
        );
        expect(() =>
          verifySupportRequest(
            'read',
            wire.body,
            wire.headers,
            [{ keyId: support.requestKey.keyId, key: f.legacy.publicKey }],
            clock(),
          ),
        ).toThrow();
        expect(request.vendorId).toBe(binding.vendorId);
        const response = signSupportResponse(
          'read',
          request,
          wire.body,
          200,
          {
            protocol: 'qfj.vendor-support',
            version: 1,
            caller: 'quickfurno-core',
            audience: 'qf-jarvis',
            requestId,
            issuedAt: now,
            ...binding,
            outcome: 'OK',
            revision: 4,
            readReceiptId: requestId,
            observedAt: now,
            data: { readType: 'READ_VENDOR_CREDITS', balance: 7 },
          },
          { keyId: 'core-response-test', key: f.core.privateKey },
        );
        return Promise.resolve({ status: 200, ...response });
      },
    });
    expect((await vendor.read(binding, clock() + 10000, 'READ_VENDOR_CREDITS')).data).toEqual({
      readType: 'READ_VENDOR_CREDITS',
      balance: 7,
    });
    const riya = createQuickFurnoWhatsAppAuthorityReader({
      ...config.quickfurno,
      clock: () => now,
      requestId: () => requestId,
      httpPost: (_url, wire) => {
        const signingInput = [
          QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN,
          'POST',
          QFJ_WHATSAPP_TURN_MATERIAL_PATH,
          'qf-jarvis',
          'quickfurno-core',
          requestId,
          now,
          config.quickfurno.keyId,
          createHash('sha256').update(wire.body).digest('base64url'),
        ].join('\n');
        expect(wire.headers['x-qfj-key-id']).toBe(config.quickfurno.keyId);
        const signature = Buffer.from(wire.headers['x-qfj-signature'] ?? '', 'base64url');
        expect(verify(null, Buffer.from(signingInput), f.legacy.publicKey, signature)).toBe(true);
        expect(verify(null, Buffer.from(signingInput), f.request.publicKey, signature)).toBe(false);
        return Promise.resolve({
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                protocol: 'qfj.whatsapp.turn-material',
                version: 2,
                requestId,
                tenantId: 'quickfurno',
                conversationId: binding.conversationId,
                revision: 7,
                assignedActor: 'RIYA',
                subjectType: 'client',
                partyType: 'CLIENT',
                conversationState: 'OPEN',
                jarvisAllowed: true,
                dataClass: 'HOSTED_ALLOWED',
                humanTakeover: false,
                aiPaused: false,
                cancelled: false,
                subjectStatus: 'clear',
                subjectRef: '55555555-5555-4555-8555-555555555555',
                observedAt: now,
              }),
            ),
        });
      },
    });
    expect(
      await riya.read({ tenantId: 'quickfurno', conversationId: binding.conversationId }),
    ).toMatchObject({ assignedActor: 'RIYA' });
    const worker = source('../quickfurno-whatsapp/production-worker.ts');
    expect(worker).toContain('keyId: config.vendorSupport.requestKey.keyId');
    expect(worker).toContain(
      'key: createPrivateKey(config.vendorSupport.requestKey.privateKeyPem)',
    );
    expect(worker).toContain('keyId: config.quickfurno.keyId');
    expect(worker).toContain('privateKeyPem: config.quickfurno.privateKeyPem');
  });
});

describe('QuickFurno WhatsApp production worker configuration', () => {
  it('allows erasure independently of memory reads only in isolated Postgres staging', () => {
    const root = tempRoot();
    const file = join(root, 'purge-staging.json');
    const base = { ...validConfig(root), spoolDirectory: undefined };
    writeFileSync(
      file,
      JSON.stringify({
        ...base,
        environment: 'staging',
        turnStore: { mode: 'POSTGRES' },
        anishaMemoryPurgeMode: 'STAGING_ONLY',
        anishaMemory: { mode: 'DISABLED' },
      }),
    );
    expect(loadQuickFurnoWhatsAppProductionWorkerConfig(file).anishaMemoryPurgeMode).toBe(
      'STAGING_ONLY',
    );
    for (const bad of [
      { environment: 'production', turnStore: { mode: 'POSTGRES' } },
      { environment: 'local', turnStore: { mode: 'POSTGRES' } },
      { environment: 'staging', turnStore: { mode: 'FILE', directory: join(root, 'spool') } },
    ]) {
      writeFileSync(
        file,
        JSON.stringify({
          ...base,
          ...bad,
          anishaMemoryPurgeMode: 'STAGING_ONLY',
        }),
      );
      expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(file)).toThrow();
    }
  });

  it('staging A2b memory requires explicit owner approval and Postgres, never production', () => {
    const root = tempRoot();
    const file = join(root, 'memory-staging.json');
    const base = { ...validConfig(root), spoolDirectory: undefined };
    const memory = { mode: 'STAGING_ONLY', ownerApprovalRef: 'owner.anisha.20261012' };
    const postgres = { mode: 'POSTGRES' };
    writeFileSync(
      file,
      JSON.stringify({
        ...base,
        environment: 'staging',
        turnStore: postgres,
        anishaMemory: memory,
        anishaMemoryPurgeMode: 'STAGING_ONLY',
      }),
    );
    expect(loadQuickFurnoWhatsAppProductionWorkerConfig(file).anishaMemory).toEqual(memory);
    for (const bad of [
      { environment: 'production', turnStore: postgres, anishaMemory: memory },
      { environment: 'local', turnStore: postgres, anishaMemory: memory },
      {
        environment: 'staging',
        turnStore: { mode: 'FILE', directory: join(root, 'spool') },
        anishaMemory: memory,
      },
      { environment: 'staging', turnStore: postgres, anishaMemory: { mode: 'STAGING_ONLY' } },
    ]) {
      writeFileSync(file, JSON.stringify({ ...base, ...bad }));
      expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(file)).toThrow();
    }
  });

  it('allows A3 Core vendor facts in staging only, never production or local', () => {
    const root = tempRoot();
    const configPath = join(root, 'vendor-staging.json');
    const base = validConfig(root);
    writeFileSync(
      configPath,
      JSON.stringify({
        ...base,
        environment: 'staging',
        anishaCoreContextMode: 'STAGING_ONLY',
      }),
    );
    expect(loadQuickFurnoWhatsAppProductionWorkerConfig(configPath).anishaCoreContextMode).toBe(
      'STAGING_ONLY',
    );
    for (const environment of ['production', 'local'] as const) {
      writeFileSync(
        configPath,
        JSON.stringify({
          ...base,
          environment,
          anishaCoreContextMode: 'STAGING_ONLY',
        }),
      );
      expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(configPath)).toThrow();
    }
  });

  it('keeps Core selections off when absent, master off, mismatched or all flags off', () => {
    const root = tempRoot();
    const path = join(root, 'core-tools-off.json');
    const base = validConfig(root);
    for (const coreToolsV1 of [
      undefined,
      {},
      { JARVIS_CORE_TOOLS_MODE: 'OFF', flags: { OPEN_SUPPORT_TICKET: true } },
      { JARVIS_CORE_TOOLS_MODE: 'staging', flags: { READ_CLIENT_ENQUIRY_STATUS: true } },
      { JARVIS_CORE_TOOLS_MODE: 'production' },
    ]) {
      writeFileSync(
        path,
        JSON.stringify({ ...base, ...(coreToolsV1 === undefined ? {} : { coreToolsV1 }) }),
      );
      expect(loadQuickFurnoWhatsAppProductionWorkerConfig(path).coreSelection).toBeUndefined();
    }
    writeFileSync(
      path,
      JSON.stringify({
        ...base,
        coreToolsV1: { JARVIS_CORE_TOOLS_MODE: 'production', flags: { OPEN_SUPPORT_TICKET: true } },
      }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('loads only an absolute bounded config and validates database policy', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    writeFileSync(path, JSON.stringify(validConfig(root)));
    const config = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    expect(config.revision).toBe('a'.repeat(40));
    expect(config.database?.tls.mode).toBe('verify-full');
    expect(config.knowledge.mode).toBe('HYBRID');
    if (config.knowledge.mode !== 'HYBRID') throw new Error('expected hybrid knowledge');
    expect(config.knowledge.revision).toBe('knowledge.quickfurno.release.1');
    expect(config.knowledge.semanticCache).toEqual({ mode: 'DISABLED' });
    expect(config.knowledge.embedding.bearerToken).toBe(
      'synthetic-embedding-token-not-used-by-loader-test',
    );
    expect(config.database?.applicationName).toBe('qf-jarvis-whatsapp-worker');
    expect(config.concurrency).toEqual({
      globalMaxConcurrentTurns: 200,
      maxConcurrentByAgent: { RIYA: 200, ANISHA: 200, AAROHI: 200 },
      modelGateway: { maxConcurrent: 50, maxQueue: 150 },
    });
    expect(config.modelProvider).toMatchObject({
      mode: 'GROQ_ONLY',
      seal: {},
      credentialReference: 'groq.qfj.production.v1',
    });
    expect(config.aosShadow).toEqual({ mode: 'DISABLED' });
    expect(config.anishaCoreContextMode).toBe('DISABLED');
    expect(config.anishaMemory).toEqual({ mode: 'DISABLED' });
    expect(config.anishaMemoryPurgeMode).toBe('DISABLED');
  });

  it('enables only the canonical bounded AOS SHADOW deployment posture', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    writeFileSync(path, JSON.stringify(validConfig(root)));
    const base = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    const enabled = enableCanonicalAosShadow(base);

    expect(base.aosShadow).toEqual({ mode: 'DISABLED' });
    expect(enabled.aosShadow).toEqual(CANONICAL_AOS_SHADOW_DEPLOYMENT);
    expect(enabled.aosShadow).toEqual({
      mode: 'SHADOW',
      cadenceMs: 900_000,
      ownerAttentionObservationFile: '/var/run/qfj-observability/aos-owner-attention.json',
      marketCapacityObservationFile: '/var/run/qfj-observability/aos-market-capacity.json',
    });
  });

  it('uses versioned environment identity and DNS service discovery that can relocate by config', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const base = validConfig(root);

    for (const baseUrl of ['https://quickfurno-a.internal/', 'https://quickfurno-b.internal/']) {
      writeFileSync(path, JSON.stringify({ ...base, quickfurno: { ...base.quickfurno, baseUrl } }));
      const loaded = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
      expect(loaded.schemaVersion).toBe(1);
      expect(loaded.environment).toBe('production');
      expect(loaded.serviceId).toBe('qf-jarvis.whatsapp-worker');
      expect(loaded.quickfurno.baseUrl).toBe(baseUrl);
    }

    for (const invalid of [
      { schemaVersion: 2 },
      { environment: 'unknown' },
      { serviceId: 'qf-jarvis.other-worker' },
    ]) {
      writeFileSync(path, JSON.stringify({ ...base, ...invalid }));
      expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
        'production-worker-config-invalid',
      );
    }

    for (const baseUrl of [
      'https://203.0.113.10/',
      'http://quickfurno-a.internal/',
      'https://user:pass@quickfurno-a.internal/',
      'https://quickfurno-a.internal/path',
    ]) {
      writeFileSync(path, JSON.stringify({ ...base, quickfurno: { ...base.quickfurno, baseUrl } }));
      expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
        'production-worker-config-invalid',
      );
    }
  });

  it('allows loopback HTTP only for explicitly local configuration', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const base = validConfig(root);
    writeFileSync(
      path,
      JSON.stringify({
        ...base,
        environment: 'local',
        quickfurno: { ...base.quickfurno, baseUrl: 'http://127.0.0.1:3000/' },
      }),
    );
    expect(loadQuickFurnoWhatsAppProductionWorkerConfig(path).quickfurno.baseUrl).toBe(
      'http://127.0.0.1:3000/',
    );
  });

  it('loads an OpenAI Luna/Sol provider config without any Groq credential fields', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const openaiSeal = join(root, 'openai-seal.json');
    const openaiKey = join(root, 'openai.key');
    writeFileSync(openaiSeal, '{}');
    writeFileSync(openaiKey, 'synthetic-openai-key-not-used-by-loader-test');
    const legacy = validConfig(root);
    const {
      sealFile: _sealFile,
      groqCredentialReference: _groqCredentialReference,
      groqCredentialFile: _groqCredentialFile,
      ...withoutGroq
    } = legacy;
    writeFileSync(
      path,
      JSON.stringify({
        ...withoutGroq,
        openai: {
          sealFile: openaiSeal,
          credentialReference: 'openai.qfj.production.v1',
          credentialFile: openaiKey,
        },
      }),
    );

    const config = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    expect(config.modelProvider).toMatchObject({
      mode: 'OPENAI_LUNA_SOL',
      seal: {},
      credentialReference: 'openai.qfj.production.v1',
      credentialFile: openaiKey,
    });
  });

  it('refuses mixed OpenAI and Groq provider configuration', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    const openaiSeal = join(root, 'openai-seal.json');
    const openaiKey = join(root, 'openai.key');
    writeFileSync(openaiSeal, '{}');
    writeFileSync(openaiKey, 'synthetic-openai-key-not-used-by-loader-test');
    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        openai: {
          sealFile: openaiSeal,
          credentialReference: 'openai.qfj.production.v1',
          credentialFile: openaiKey,
        },
      }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('loads DISABLED knowledge without a database, CA file, embedding endpoint or embedding credential', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const hybrid = validConfig(root);
    unlinkSync(join(root, 'postgres-ca.pem'));
    unlinkSync(join(root, 'embedding.key'));
    const { database: _database, ...withoutDatabase } = hybrid;
    writeFileSync(
      path,
      JSON.stringify({
        ...withoutDatabase,
        knowledge: { mode: 'DISABLED' },
      }),
    );

    const config = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    expect(config.database).toBeUndefined();
    expect(config.knowledge).toEqual({ mode: 'DISABLED' });
    expect(config.decisionIntelligence).toEqual({ mode: 'DISABLED' });
  });

  it('allows DISABLED knowledge while PostgreSQL remains the durable turn store', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const legacy = validConfig(root);
    const { spoolDirectory: _spoolDirectory, ...withoutLegacySpool } = legacy;
    writeFileSync(
      path,
      JSON.stringify({
        ...withoutLegacySpool,
        knowledge: { mode: 'DISABLED' },
        turnStore: { mode: 'POSTGRES' },
      }),
    );

    const config = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    expect(config.knowledge).toEqual({ mode: 'DISABLED' });
    expect(config.turnStore).toEqual({ mode: 'POSTGRES' });
    expect(config.database?.applicationName).toBe('qf-jarvis-whatsapp-worker');
  });

  it('loads Jev SHADOW configuration from a bounded mounted credential without exposing the key', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const jevKeyFile = join(root, 'typesafe-jev.key');
    writeFileSync(jevKeyFile, 'synthetic-typesafe-key');
    const config = validConfig(root);
    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        decisionIntelligence: {
          mode: 'SHADOW',
          model: 'jev-latest',
          credentialFile: jevKeyFile,
          timeoutMs: 900,
          minConfidence: 0.76,
          maxConcurrent: 6,
        },
      }),
    );
    const loaded = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    expect(loaded.decisionIntelligence.mode).toBe('SHADOW');
    if (loaded.decisionIntelligence.mode !== 'SHADOW') throw new Error('expected Jev shadow');
    expect(loaded.decisionIntelligence.model).toBe('jev-latest');
    expect(loaded.decisionIntelligence.timeoutMs).toBe(900);
    expect(loaded.decisionIntelligence.minConfidence).toBe(0.76);
    expect(loaded.decisionIntelligence.maxConcurrent).toBe(6);
    expect(String(loaded.decisionIntelligence.apiKey)).toBe('[REDACTED_TYPESAFE_API_KEY]');
  });

  it('loads only explicit public-topic semantic caching and refuses duplicate topics', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        knowledge: {
          ...config.knowledge,
          semanticCache: {
            mode: 'PUBLIC_KNOWLEDGE_ONLY',
            maxEntries: 1500,
            threshold: 0.98,
            publicTopics: ['faq.homeowner', 'faq.vendor'],
          },
        },
      }),
    );
    const loaded = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    expect(loaded.knowledge.mode).toBe('HYBRID');
    if (loaded.knowledge.mode !== 'HYBRID') throw new Error('expected hybrid knowledge');
    expect(loaded.knowledge.semanticCache).toEqual({
      mode: 'PUBLIC_KNOWLEDGE_ONLY',
      maxEntries: 1500,
      threshold: 0.98,
      publicTopics: ['faq.homeowner', 'faq.vendor'],
    });

    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        knowledge: {
          ...config.knowledge,
          semanticCache: {
            mode: 'PUBLIC_KNOWLEDGE_ONLY',
            publicTopics: ['faq.homeowner', 'faq.homeowner'],
          },
        },
      }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('refuses database configuration when knowledge is explicitly DISABLED', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    writeFileSync(path, JSON.stringify({ ...config, knowledge: { mode: 'DISABLED' } }));
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('refuses HYBRID knowledge when database configuration is absent', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    const { database: _database, ...withoutDatabase } = config;
    writeFileSync(path, JSON.stringify(withoutDatabase));
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('refuses non-loopback plaintext PostgreSQL without leaking the supplied URL', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        database: {
          connectionString: 'postgresql://secret-user:secret-pass@db.example.invalid/db',
          tls: { mode: 'disabled' },
        },
      }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('refuses an obsolete managed-Riya persistence field in WhatsApp production config', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        riyaPersistenceDecisionFile: join(root, 'must-not-be-required.json'),
      }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('refuses a floating knowledge revision', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    writeFileSync(
      path,
      JSON.stringify({ ...config, knowledge: { ...config.knowledge, revision: 'latest' } }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('refuses hybrid search budgets wider than the runtime grounding envelope', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        knowledge: {
          ...config.knowledge,
          agents: {
            ...config.knowledge.agents,
            RIYA: { ...config.knowledge.agents.RIYA, maxResults: 9, maxContentChars: 4097 },
          },
        },
      }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('refuses concurrency that exceeds a 200-turn agent lane or cannot absorb all admitted turns', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        concurrency: {
          ...config.concurrency,
          maxConcurrentByAgent: { RIYA: 201, ANISHA: 200, AAROHI: 200 },
        },
      }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );

    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        concurrency: {
          ...config.concurrency,
          modelGateway: { maxConcurrent: 20, maxQueue: 20 },
        },
      }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('refuses relative config paths', () => {
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig('worker.json')).toThrow(
      'production-worker-config-invalid',
    );
  });
});

describe('QuickFurno WhatsApp production worker containment', () => {
  const worker = source('../quickfurno-whatsapp/production-worker.ts');
  const binder = source('../quickfurno-whatsapp/production-seal-binding.ts');
  const openaiBinder = source('../quickfurno-whatsapp/openai-production-seal-binding.ts');
  const killSwitch = source('../quickfurno-whatsapp/production-kill-switch.ts');
  const network = source('../quickfurno-whatsapp/production-network.ts');
  const bin = source('../bin/run-quickfurno-whatsapp-production-worker.ts');
  const workerDockerfile = source('../../../../deploy/quickfurno-worker/Dockerfile');

  it('has no Nara provider, discovery, credential or fallback surface', () => {
    for (const forbidden of [
      'NaraModelProvider',
      'createFetchNaraTransport',
      'readNaraCredential',
      'fetchNaraModelCatalogue',
      "providerMode: 'AUTO'",
      "providerMode: 'NARA_ONLY'",
      'allowFallback: true',
    ]) {
      expect(worker, forbidden).not.toContain(forbidden);
    }
    expect(worker).toContain("providerMode: 'GROQ_ONLY'");
    expect(worker).toContain("providerMode: 'OPENAI_ONLY'");
    expect(worker).toContain('new OpenAIModelProvider');
    expect(worker).toContain('createFetchOpenAITransport');
    expect(worker).toContain('defaultRetryBudget: 0');
    expect(worker).toContain('allowFallback: false');
  });

  it('binds TypeSafe Jev only as bounded SHADOW decision intelligence', () => {
    expect(worker).toContain("config.decisionIntelligence.mode === 'SHADOW'");
    expect(worker).toContain('new JevDecisionProvider');
    expect(worker).toContain('jev.listModels');
    expect(worker).toContain('createJevDecisionShadowPort');
    expect(worker).toContain('...(decisionShadowPort === undefined ? {} : { decisionShadowPort })');
    expect(worker).not.toContain('actionProposalAuthorized: true');
    expect(worker).not.toContain('executionAuthorized: true');
  });

  it('binds hybrid knowledge only inside the explicit HYBRID branch', () => {
    expect(worker).toContain("config.knowledge.mode === 'HYBRID'");
    expect(worker).toContain('assertPostgresKnowledgeReleaseReady');
    expect(worker).toContain('createPostgresHybridCandidateStore');
    expect(worker).toContain('createHybridKnowledgeRetriever');
    expect(worker).toContain('createInMemoryPublicKnowledgeSemanticCache');
    expect(worker).toContain("hybridConfig.semanticCache.mode === 'PUBLIC_KNOWLEDGE_ONLY'");
    expect(worker).toContain('knowledgeRevision: hybridConfig.revision');
    expect(worker).toContain(
      '...(agentHybridKnowledge === undefined ? {} : { agentHybridKnowledge })',
    );
  });

  it('uses live QuickFurno authority rather than PostgreSQL business state', () => {
    expect(worker).toContain('createQuickFurnoWhatsAppAuthorityStatePort');
    expect(worker).toContain('createQuickFurnoWhatsAppAuthorityReader');
    expect(worker).toContain('createJarvisRuntime');
    expect(worker).not.toContain('composeDurableJarvisRuntime');
    expect(worker).not.toContain('createPostgresConversationStateAdapter');
    expect(worker).not.toContain('createJf6RiyaServiceBoundary');
    expect(worker).not.toContain('createPostgresRiyaConversationContinuityStore');
    expect(worker).not.toContain('createPostgresRiyaTurnCoordinator');
    expect(worker).not.toContain('riyaPersistenceDecision');
    expect(worker).not.toContain('.provision(');
  });

  it('verifies the exact seal before credentials, database creation and durable turn-store binding', () => {
    const seal = worker.indexOf('bindJf5cSealForProduction');
    const credential = worker.indexOf('credentialBinding.resolver.resolve');
    const database = worker.indexOf('createDatabasePool(config.database)');
    const postgresSpool = worker.indexOf('createPostgresDurableTurnSpool(pool,');
    const fileSpool = worker.indexOf('createFileDurableTurnSpool(config.turnStore.directory)');
    expect(seal).toBeGreaterThanOrEqual(0);
    expect(seal).toBeLessThan(credential);
    expect(credential).toBeLessThan(database);
    expect(database).toBeLessThan(postgresSpool);
    expect(fileSpool).toBeGreaterThanOrEqual(0);
  });

  it('reads no secret-bearing environment variable and logs no config or exception', () => {
    const environmentToken = ['process', 'env'].join('.');
    expect(worker).not.toContain(environmentToken);
    expect(bin).not.toContain(environmentToken);
    expect(bin).not.toContain('console.log');
    expect(bin).not.toContain('console.error');
    expect(bin).not.toContain('String(error)');
    expect(bin).not.toContain('error.message');
    expect(bin).toContain('workerRefusalLine(stage, failure)');
    expect(bin).toContain('finishRefusedWorker');
    expect(bin).toContain('process.exit(1)');
    expect(bin).toContain("argv[2] === '--enable-aos-shadow'");
    expect(bin).toContain('enableCanonicalAosShadow');
    expect(bin).toContain('aosShadow=${config.aosShadow.mode}');
    expect(workerDockerfile).toContain(
      '"/run/secrets/qf-jarvis-whatsapp-worker.json", "--enable-aos-shadow"',
    );
  });

  it('emits bounded no-reply diagnostics to independent telemetry and process sinks', () => {
    const hookStart = worker.indexOf('onCompletedNoReply(event): void {');
    const binHookStart = bin.indexOf('onCompletedNoReply(observation): void {');
    expect(hookStart).toBeGreaterThanOrEqual(0);
    expect(binHookStart).toBeGreaterThanOrEqual(0);
    const hook = worker.slice(hookStart, worker.indexOf('let lastObservationMs', hookStart));
    const processHook = bin.slice(
      binHookStart,
      bin.indexOf('\n    process.stdout.write(', binHookStart),
    );
    expect(hook).toContain("'whatsapp.turn.completed_no_reply'");
    expect(hook).toContain('hooks.onCompletedNoReply?.(event)');
    expect(hook).toContain('observation.recordCompletedNoReply(event.reasonCode)');
    expect(hook.match(/observation\.recordCompletedNoReply\(/gu)).toHaveLength(1);
    expect(hook.match(/\bcatch\s*\{/gu)).toHaveLength(2);
    expect(hook).not.toContain('traceObservation');
    expect(processHook).toContain('process.stdout.write(');
    expect(processHook).toContain("event: 'qfj.whatsapp.completed_no_reply'");
    for (const sink of [
      hook
        .replace('observation.recordCompletedNoReply(event.reasonCode)', 'event.reasonCode')
        .replace(/\bevent\./gu, 'observation.')
        .replace('hooks.onCompletedNoReply?.(event)', 'hooks.onCompletedNoReply?.(observation)'),
      processHook,
    ]) {
      const fields = [
        ...new Set([...sink.matchAll(/\bobservation\.(\w+)/gu)].map((match) => match[1])),
      ];
      expect(fields.sort()).toEqual(['actor', 'reasonCode', 'refusalReason', 'runtimeOutcome']);
      expect(sink).not.toMatch(/\.\.\.observation\b|\bconfig\.|\berror\.|String\(error\)/u);
    }
  });

  it('emits only bounded AOS SHADOW failure codes and never raw exception text', () => {
    expect(worker).toContain("['aos-market-capacity-request-failed', 'SOURCE_REQUEST_FAILED']");
    expect(worker).toContain("['aos-market-capacity-response-invalid', 'SOURCE_RESPONSE_INVALID']");
    expect(worker).toContain("'aos.failure_code': failureCode");
    expect(worker).toContain("'aos.execution_authority': 'NONE'");
    expect(worker).not.toContain("'aos.error':");
    expect(worker).not.toContain("'aos.error_message':");
  });

  it('checks a fail-closed filesystem kill switch before claiming and at gateway invocation', () => {
    expect(killSwitch).toContain('statSync(path)');
    expect(killSwitch).toContain("code !== 'ENOENT'");
    expect(worker).toContain('canClaim: () => !killSwitch.active()');
    expect(worker).toContain('killSwitch,');
  });

  it('routes production turns through bounded Luna/Sol adaptive specialist routing and scheduler', () => {
    expect(worker).toContain('createAdaptiveQuickFurnoWhatsAppSpecialistRuntime');
    expect(worker).toContain('activeReleaseIds: specialists.map((item) => item.releaseId)');
    expect(worker).toContain('releaseId: luna.releaseId');
    expect(worker).toContain('releaseId: sol.releaseId');
    expect(worker).toContain('SIMPLE: Object.freeze');
    expect(worker).toContain('STANDARD: Object.freeze');
    expect(worker).toContain('COMPLEX: Object.freeze');
    expect(worker).toContain('splitOpenAIConcurrency');
    expect(worker).toContain('reasoningEffort: JARVIS_V1_OPENAI_REASONING_EFFORT_BY_TIER[tier]');
    expect(worker).toContain('createQuickFurnoWhatsAppParallelScheduler');
    expect(worker).toContain(
      'globalMaxConcurrentTurns: config.concurrency.globalMaxConcurrentTurns',
    );
    expect(worker).toContain('maxConcurrentByAgent: config.concurrency.maxConcurrentByAgent');
    expect(worker).toContain('concurrency: config.concurrency.modelGateway');
    expect(worker).not.toContain('concurrency: { maxConcurrent: 1, maxQueue: 1 }');
  });

  it('keeps Riya on her evaluated conversation task class without changing Anisha or Aarohi defaults', () => {
    expect(worker).toContain('RIYA_CLIENT_SALES_EVOLUTION_PROMPT_V1');
    expect(worker).toContain('taskClass: RIYA_CLIENT_SALES_EVOLUTION_PROMPT_V1.taskClass');
    expect(worker).toContain("material.assignedActor === 'RIYA'");
    expect(worker).toContain('? riyaSpecialist');
    expect(worker).toContain(': genericSpecialist');
    expect(worker).toContain('const genericRuntime = createJarvisRuntime(sharedRuntimeConfig)');
    expect(worker).not.toContain("taskClass: 'RIYA_CONVERSATION_EVOLUTION'");
  });

  it('confines QuickFurno HTTP to the shared bounded Phase 11 transport', () => {
    expect(worker).not.toMatch(/\bfetch\s*\(/);
    expect(network).not.toMatch(/\bfetch\s*\(/);
    expect(network).toContain('@qf-jarvis/cross-system-scale-contract');
    expect(network).toContain('boundedNodeHttpPost');
    expect(network).toContain(
      'quickFurnoWorkerHttpPost: QuickFurnoWhatsAppHttpPost = boundedNodeHttpPost',
    );
    expect(network).toContain('quickFurnoWorkerAvailabilityHttpPost');
    expect(network).not.toMatch(/setTimeout|setInterval|\bretry\s*\(/);
  });

  it('serving code imports the neutral profile and never the live certification operator', () => {
    expect(worker).toContain('@qf-jarvis/jarvis-v1-production-profile');
    expect(binder).toContain('@qf-jarvis/jarvis-v1-production-profile');
    expect(openaiBinder).toContain('@qf-jarvis/jarvis-v1-production-profile');
    for (const servingSource of [worker, binder, openaiBinder]) {
      expect(servingSource).not.toContain('@qf-jarvis/jarvis-v1-provider-certification-live');
      expect(servingSource).not.toContain('@qf-jarvis/jarvis-v1-production-seal/openai-v1');
    }
  });
});

describe('production worker deployment shape', () => {
  it('allows MULTI_REPLICA only with the PostgreSQL durable turn store', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    const { spoolDirectory: _spoolDirectory, ...withoutFileSpool } = config;
    writeFileSync(
      path,
      JSON.stringify({
        ...withoutFileSpool,
        deploymentMode: 'MULTI_REPLICA',
        turnStore: { mode: 'POSTGRES' },
      }),
    );
    const loaded = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    expect(loaded.deploymentMode).toBe('MULTI_REPLICA');
    expect(loaded.turnStore).toEqual({ mode: 'POSTGRES' });
  });

  it('refuses MULTI_REPLICA with the legacy file spool', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    writeFileSync(path, JSON.stringify({ ...config, deploymentMode: 'MULTI_REPLICA' }));
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });

  it('supports dedicated agent lanes and rejects duplicate or under-capacity lanes', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    const config = validConfig(root);
    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        agentLanes: ['RIYA'],
        concurrency: {
          ...config.concurrency,
          globalMaxConcurrentTurns: 200,
        },
      }),
    );
    const loaded = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    expect(loaded.agentLanes).toEqual(['RIYA']);

    writeFileSync(path, JSON.stringify({ ...config, agentLanes: ['RIYA', 'RIYA'] }));
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );

    writeFileSync(
      path,
      JSON.stringify({
        ...config,
        agentLanes: ['RIYA'],
        concurrency: {
          ...config.concurrency,
          globalMaxConcurrentTurns: 201,
          maxConcurrentByAgent: { RIYA: 200, ANISHA: 200, AAROHI: 200 },
          modelGateway: { maxConcurrent: 100, maxQueue: 101 },
        },
      }),
    );
    expect(() => loadQuickFurnoWhatsAppProductionWorkerConfig(path)).toThrow(
      'production-worker-config-invalid',
    );
  });
});

const off = {
  READ_CLIENT_ENQUIRY_STATUS: false,
  READ_CLIENT_CALL_WINDOW: false,
  OPEN_SUPPORT_TICKET: false,
};

describe('V2-only signed transport startup', () => {
  it('allows default-off and serving-only without a legacy selector', () => {
    expect(requireProductionCoreToolSelector(undefined, false, false)).toBe(false);
  });

  it('allows a V2-only loop without constructing a legacy selector', () => {
    expect(requireProductionCoreToolSelector(off, true, false)).toBe(false);
    expect(requireProductionCoreToolSelector(off, true, true)).toBe(false);
  });

  it.each(Object.keys(off))('still requires independent legacy authority for %s', (flag) => {
    const flags = { ...off, [flag]: true };
    for (const v2 of [false, true]) {
      expect(() => requireProductionCoreToolSelector(flags, v2, false)).toThrow(
        'core-tools-selector-not-certified',
      );
      expect(requireProductionCoreToolSelector(flags, v2, true)).toBe(true);
    }
  });

  it('refuses absent signed transport and a stray inactive legacy transport', () => {
    expect(() => requireProductionCoreToolSelector(undefined, true, false)).toThrow(
      'anisha-tool-loop-credentials-missing',
    );
    expect(() => requireProductionCoreToolSelector(off, false, false)).toThrow(
      'core-tools-selector-not-certified',
    );
  });
});

describe('parked runtime boundaries', () => {
  it('keeps standalone Temporal parked and the proactive duties inside the existing worker', () => {
    expect(source('../../../../apps/temporal-worker/src/run-temporal-worker.ts')).toContain(
      'QFJ_TEMPORAL_WORKER_PARKED',
    );
    expect(source('../../../../apps/temporal-worker/src/run-temporal-worker.ts')).not.toContain(
      'worker.run()',
    );
    expect(source('../../../../apps/api/src/quickfurno-whatsapp/production-worker.ts')).toContain(
      'runAosSupervisorShadowCycle',
    );
    expect(source('../../../../deploy/quickfurno-worker/Dockerfile')).toContain(
      '--enable-aos-shadow',
    );
    expect(source('../../../../compose.yml')).not.toContain('temporal-worker:');
    expect(source('../../../../compose.yml')).not.toContain('livekit-voice-agent:');
    expect(source('../../../../compose.yml')).not.toContain('proactive-worker:');
  });

  it('refuses non-OpenAI production provider before serving composition', () => {
    const root = tempRoot();
    const path = join(root, 'worker.json');
    writeFileSync(path, JSON.stringify(validConfig(root)));
    const loaded = loadQuickFurnoWhatsAppProductionWorkerConfig(path);
    expect(() => {
      assertActiveProductionProvider(loaded);
    }).toThrow('production-non-openai-provider-parked');
    expect(() => {
      assertActiveProductionProvider({ ...loaded, environment: 'staging' });
    }).not.toThrow();
    const entrypoint = source(
      '../../../../apps/api/src/bin/run-quickfurno-whatsapp-production-worker.ts',
    );
    expect(entrypoint).toContain('assertActiveProductionProvider(config)');
    expect(entrypoint.indexOf('assertActiveProductionProvider(config)')).toBeLessThan(
      entrypoint.indexOf('worker = await createQuickFurnoWhatsAppProductionWorker'),
    );
  });
});
