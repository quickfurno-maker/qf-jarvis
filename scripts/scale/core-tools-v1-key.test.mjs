// Synthetic Linux host proof only. No real credentials, network or deployment.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  gatewayInventory,
  inspectCoreToolsBinding,
} from '../../deploy/quickfurno-worker/core-tools-v1-key.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-core-tools-role-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const pair = () => generateKeyPairSync('ed25519');
  const gateway = pair(),
    inbound = pair(),
    workerKey = pair(),
    vendorRequest = pair(),
    vendorResponse = pair(),
    caller = pair(),
    response = pair();
  const priv = (k) => k.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const pub = (k) => k.publicKey.export({ type: 'spki', format: 'pem' });
  const file = (name, value, mode = 0o600) => writeFileSync(join(dir, name), value, { mode });
  const gate = {
    schemaVersion: 1,
    serviceId: 'qf-jarvis.quickfurno-gateway',
    environment: 'production',
    jarvisSigningKey: { keyId: 'gateway', privateKeyPem: priv(gateway) },
    quickfurnoVerificationKeys: [{ keyId: 'gateway-inbound', publicKeyPem: pub(inbound) }],
  };
  file('qf-jarvis-gateway.json', JSON.stringify(gate));
  const inventory = gatewayInventory(dir);
  const config = {
    schemaVersion: 1,
    serviceId: 'qf-jarvis.whatsapp-worker',
    environment: 'production',
    quickfurno: { keyId: 'legacy', privateKeyFile: '/run/secrets/quickfurno-signing.key' },
    vendorSupport: {
      requestKey: {
        keyId: 'vendor-request',
        privateKeyFile: '/run/secrets/vendor-support-request.key',
      },
      gatewaySigningIdentity: inventory.signer,
      coreResponseKeys: [
        { keyId: 'vendor-response', publicKeyFile: '/run/secrets/vendor-response.pem' },
      ],
    },
    coreToolsV1: {
      JARVIS_CORE_TOOLS_MODE: 'production',
      flags: { OPEN_SUPPORT_TICKET: true },
      requestKey: { keyId: 'dedicated', privateKeyFile: '/run/secrets/core-tools-v1-request.key' },
      responseKeysFile: '/run/secrets/core-tools-v1-response-keys.json',
      gatewayRolesFile: '/run/secrets/core-tools-v1-gateway-roles.json',
    },
  };
  const writeConfig = () => file('qf-jarvis-whatsapp-worker.json', JSON.stringify(config));
  const writeInventory = () => file('core-tools-v1-gateway-roles.json', JSON.stringify(inventory));
  const writeResponse = (keyId, k) =>
    file(
      'core-tools-v1-response-keys.json',
      JSON.stringify({ schemaVersion: 1, keys: [{ keyId, publicKeyPem: pub(k) }] }),
    );
  const requestFile = join(dir, 'core-tools-v1-request.key');
  const writeRequest = (k) => {
    file('core-tools-v1-request.key', priv(k));
    chmodSync(requestFile, 0o400);
  };
  file('quickfurno-signing.key', priv(workerKey));
  file('vendor-support-request.key', priv(vendorRequest));
  file('vendor-response.pem', pub(vendorResponse));
  writeRequest(caller);
  writeResponse('dedicated-response', response);
  writeConfig();
  writeInventory();
  const check = () => inspectCoreToolsBinding(dir, process.getuid(), process.getgid());
  return {
    dir,
    gate,
    config,
    inventory,
    writeConfig,
    writeInventory,
    writeResponse,
    writeRequest,
    requestFile,
    check,
    gateway,
    inbound,
    workerKey,
    vendorRequest,
    vendorResponse,
    response,
    file,
  };
}
const linux = { skip: process.platform !== 'linux' };
test('actual gateway and worker role identities verified with no private output', linux, (t) => {
  const f = fixture(t);
  assert.equal(f.check(), 'ON');
  assert.doesNotMatch(JSON.stringify(f.inventory), /PRIVATE KEY/);
  f.inventory.signer.spkiSha256 = 'a'.repeat(64);
  f.writeInventory();
  assert.throws(f.check);
});
test('OFF, mismatch, missing flags never read the dedicated secret files', linux, (t) => {
  const f = fixture(t);
  rmSync(f.requestFile);
  for (const mode of ['OFF', 'staging']) {
    f.config.coreToolsV1.JARVIS_CORE_TOOLS_MODE = mode;
    f.writeConfig();
    assert.equal(f.check(), 'OFF');
  }
  f.config.coreToolsV1.JARVIS_CORE_TOOLS_MODE = 'production';
  f.config.coreToolsV1.flags = {};
  f.writeConfig();
  assert.equal(f.check(), 'OFF');
  delete f.config.coreToolsV1;
  f.writeConfig();
  assert.equal(f.check(), 'OFF');
});
test(
  'rejects actual gateway/rescue/catalog, vendor, and ordinary worker key reuse even with a new key ID',
  linux,
  (t) => {
    const f = fixture(t);
    for (const role of [f.gateway, f.inbound, f.workerKey, f.vendorRequest, f.vendorResponse]) {
      chmodSync(f.requestFile, 0o600);
      f.writeRequest(role);
      assert.throws(f.check);
    }
    chmodSync(f.requestFile, 0o600);
    f.writeRequest(generateKeyPairSync('ed25519'));
    f.writeResponse('different-id', f.gateway);
    assert.throws(f.check);
    f.writeResponse('gateway-inbound', f.response);
    assert.throws(f.check);
    f.writeResponse('FIXTURE_CORE_TOOLS_FORBIDDEN', f.response);
    assert.throws(f.check);
  },
);
test('rejects unsafe private key mode and symlink', linux, (t) => {
  const f = fixture(t);
  chmodSync(f.requestFile, 0o600);
  assert.throws(f.check);
  rmSync(f.requestFile);
  symlinkSync(join(f.dir, 'quickfurno-signing.key'), f.requestFile);
  assert.throws(f.check);
});
