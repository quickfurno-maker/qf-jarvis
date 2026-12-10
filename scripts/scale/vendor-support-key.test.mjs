// Linux-only host proof. All keys and files are synthetic and temporary.
import assert from 'node:assert/strict';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createRequestKey,
  inspectVendorSupportBinding,
} from '../../deploy/quickfurno-worker/vendor-support-key.mjs';

const uid = process.getuid();
const gid = process.getgid();
const fingerprint = (pub) =>
  createHash('sha256')
    .update(pub.export({ type: 'spki', format: 'der' }))
    .digest('hex');
const pemPrivate = (key) => key.export({ type: 'pkcs8', format: 'pem' });
const pemPublic = (key) => key.export({ type: 'spki', format: 'pem' });
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-vendor-key-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name, value) => writeFileSync(join(dir, name), value, { mode: 0o600 });
  const pair = () => generateKeyPairSync('ed25519');
  const legacy = pair(),
    gateway = pair(),
    coreRequest = pair(),
    coreResponse = pair();
  const gate = {
    schemaVersion: 1,
    serviceId: 'qf-jarvis.quickfurno-gateway',
    jarvisSigningKey: { keyId: 'gateway-response', privateKeyPem: pemPrivate(gateway.privateKey) },
    quickfurnoVerificationKeys: [
      { keyId: 'core-request', publicKeyPem: pemPublic(coreRequest.publicKey) },
    ],
  };
  const worker = {
    schemaVersion: 1,
    serviceId: 'qf-jarvis.whatsapp-worker',
    quickfurno: { keyId: 'legacy-request', privateKeyFile: '/run/secrets/quickfurno-signing.key' },
    vendorSupport: {
      requestKey: {
        keyId: 'dedicated-request',
        privateKeyFile: '/run/secrets/vendor-support-request.key',
      },
      gatewaySigningIdentity: {
        keyId: 'gateway-response',
        spkiSha256: fingerprint(gateway.publicKey),
      },
      coreResponseKeys: [
        {
          keyId: 'core-response',
          publicKeyFile: '/run/secrets/core-vendor-support-response-public.pem',
        },
      ],
    },
  };
  const writeConfig = () => {
    file('qf-jarvis-gateway.json', JSON.stringify(gate));
    file('qf-jarvis-whatsapp-worker.json', JSON.stringify(worker));
  };
  writeConfig();
  file('quickfurno-signing.key', pemPrivate(legacy.privateKey));
  file('core-vendor-support-response-public.pem', pemPublic(coreResponse.publicKey));
  const record = createRequestKey(dir, 'dedicated-request', uid, gid);
  const path = join(dir, 'vendor-support-request.key');
  const check = () => inspectVendorSupportBinding(dir, uid, gid);
  return {
    dir,
    path,
    record,
    check,
    writeConfig,
    worker,
    gate,
    legacy,
    gateway,
    coreRequest,
    coreResponse,
  };
}
test('owner generator writes one Ed25519 PKCS8 key privately and returns only enrollment fields', (t) => {
  const f = fixture(t);
  assert.deepEqual(Object.keys(f.record).sort(), ['keyId', 'publicKeyPem', 'spkiSha256']);
  assert.equal(f.record.keyId, 'dedicated-request');
  const stat = lstatSync(f.path);
  assert.equal(stat.mode & 0o777, 0o400);
  assert.equal(stat.uid, uid);
  assert.equal(stat.gid, gid);
  const key = createPrivateKey(readFileSync(f.path));
  assert.equal(key.asymmetricKeyType, 'ed25519');
  const pub = createPublicKey(key);
  assert.equal(pub.export({ type: 'spki', format: 'pem' }).toString(), f.record.publicKeyPem);
  assert.equal(fingerprint(pub), f.record.spkiSha256);
  assert.doesNotMatch(JSON.stringify(f.record), /PRIVATE KEY/u);
  const before = readFileSync(f.path);
  assert.throws(() => createRequestKey(f.dir, 'another-id', uid, gid));
  assert.ok(before.equals(readFileSync(f.path)));
  assert.throws(() => createRequestKey(f.dir, 'bad key id', uid, gid));
});
test('exclusive creation refuses a symlink instead of overwriting its target', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-vendor-key-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, 'untouched');
  writeFileSync(target, 'synthetic sentinel', { mode: 0o600 });
  symlinkSync(target, join(dir, 'vendor-support-request.key'));
  assert.throws(() => createRequestKey(dir, 'dedicated-request', uid, gid));
  assert.equal(readFileSync(target, 'utf8'), 'synthetic sentinel');
});
test('host preflight proves actual gateway binding and all role identities; OFF preserves Riya-only rollback', (t) => {
  const f = fixture(t);
  assert.equal(f.check(), 'ON');
  f.worker.vendorSupport.gatewaySigningIdentity.spkiSha256 = 'a'.repeat(64);
  f.writeConfig();
  assert.throws(f.check);
  f.worker.vendorSupport.gatewaySigningIdentity.spkiSha256 = fingerprint(f.gateway.publicKey);
  f.worker.vendorSupport.gatewaySigningIdentity.keyId = 'wrong-gateway';
  f.writeConfig();
  assert.throws(f.check);
  f.worker.vendorSupport.gatewaySigningIdentity.keyId = 'gateway-response';
  f.writeConfig();
  assert.equal(f.check(), 'ON');
  delete f.worker.vendorSupport;
  f.writeConfig();
  assert.equal(f.check(), 'OFF');
});
test('host preflight refuses colliding request IDs, bytes, inbound identity and insecure modes', (t) => {
  const f = fixture(t);
  const original = readFileSync(f.path);
  const ids = ['legacy-request', 'gateway-response', 'core-response', 'core-request'];
  for (const keyId of ids) {
    f.worker.vendorSupport.requestKey.keyId = keyId;
    f.writeConfig();
    assert.throws(f.check);
  }
  f.worker.vendorSupport.requestKey.keyId = 'dedicated-request';
  f.writeConfig();
  for (const pair of [f.legacy, f.gateway, f.coreResponse, f.coreRequest]) {
    chmodSync(f.path, 0o600);
    writeFileSync(f.path, pemPrivate(pair.privateKey));
    chmodSync(f.path, 0o400);
    assert.throws(f.check);
  }
  chmodSync(f.path, 0o600);
  writeFileSync(f.path, original);
  assert.throws(f.check);
  chmodSync(f.path, 0o400);
  assert.equal(f.check(), 'ON');
});
