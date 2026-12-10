#!/usr/bin/env node
// Owner-only host tooling. Never invoked by the serving worker or during build.
// Private material stays on the host. Success output is a public enrollment record.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import {
  closeSync,
  constants,
  fchmodSync,
  fchownSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY_ID = /^[A-Za-z0-9._:-]{1,64}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const MAX_KEY = 32 * 1024;
const secrets = '/srv/qf-jarvis/secrets';
const requestName = 'vendor-support-request.key';
const gatewayName = 'qf-jarvis-gateway.json';
const workerName = 'qf-jarvis-whatsapp-worker.json';
const responseName = 'core-vendor-support-response-public.pem';
const requestPath = '/run/secrets/' + requestName;
const responsePath = '/run/secrets/' + responseName;
const refuse = () => {
  throw new Error('vendor-support-key-refused');
};
function readBounded(path, limit) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size < 2 || stat.size > limit || (stat.mode & 0o022) !== 0) refuse();
    const content = readFileSync(fd);
    if (content.length < 2 || content.length > limit) refuse();
    return content.toString('utf8');
  } finally {
    closeSync(fd);
  }
}
function privateKey(pem) {
  const key = createPrivateKey(pem);
  if (key.type !== 'private' || key.asymmetricKeyType !== 'ed25519') refuse();
  return key;
}
function publicKey(pem) {
  if (typeof pem !== 'string' || !pem.trim().startsWith('-----BEGIN PUBLIC KEY-----')) refuse();
  const key = createPublicKey(pem);
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519') refuse();
  return key;
}
function identity(keyId, key) {
  if (typeof keyId !== 'string' || !KEY_ID.test(keyId)) refuse();
  const pub = key.type === 'private' ? createPublicKey(key) : key;
  return {
    keyId,
    spkiSha256: createHash('sha256')
      .update(pub.export({ type: 'spki', format: 'der' }))
      .digest('hex'),
  };
}
function collision(a, b) {
  return a.keyId === b.keyId || a.spkiSha256 === b.spkiSha256;
}
function json(path, limit) {
  return JSON.parse(readBounded(path, limit));
}
function checkedGateway(directory) {
  const config = json(join(directory, gatewayName), 64 * 1024);
  if (config.serviceId !== 'qf-jarvis.quickfurno-gateway' || config.schemaVersion !== 1) refuse();
  const key = config.jarvisSigningKey;
  const signer = identity(key.keyId, privateKey(key.privateKeyPem));
  if (
    !Array.isArray(config.quickfurnoVerificationKeys) ||
    config.quickfurnoVerificationKeys.length < 1 ||
    config.quickfurnoVerificationKeys.length > 4
  )
    refuse();
  const inbound = config.quickfurnoVerificationKeys.map((k) =>
    identity(k.keyId, publicKey(k.publicKeyPem)),
  );
  return { signer, inbound };
}
// The host preflight ties the public worker binding to the actual gateway key,
// without making the gateway config or its private key available to the worker.
export function inspectVendorSupportBinding(directory, ownerUid = 10003, ownerGid = 10002) {
  const config = json(join(directory, workerName), 256 * 1024);
  if (config.serviceId !== 'qf-jarvis.whatsapp-worker' || config.schemaVersion !== 1) refuse();
  const support = config.vendorSupport;
  if (support === undefined) return 'OFF';
  if (!['TICKET_ONLY', 'SEALED_FAQ', 'AI_ASSISTED'].includes(support.mode ?? 'TICKET_ONLY'))
    refuse();

  const gateway = checkedGateway(directory);
  const binding = support.gatewaySigningIdentity;
  if (
    !binding ||
    !SHA256.test(binding.spkiSha256) ||
    binding.keyId !== gateway.signer.keyId ||
    binding.spkiSha256 !== gateway.signer.spkiSha256
  )
    refuse();
  if (
    support.requestKey?.privateKeyFile !== requestPath ||
    config.quickfurno?.privateKeyFile !== '/run/secrets/quickfurno-signing.key'
  )
    refuse();
  const requestFile = join(directory, requestName);
  const st = lstatSync(requestFile);
  if (
    !st.isFile() ||
    st.isSymbolicLink() ||
    (st.mode & 0o777) !== 0o400 ||
    st.uid !== ownerUid ||
    st.gid !== ownerGid
  )
    refuse();
  const request = identity(support.requestKey.keyId, privateKey(readBounded(requestFile, MAX_KEY)));
  const legacy = identity(
    config.quickfurno.keyId,
    privateKey(readBounded(join(directory, 'quickfurno-signing.key'), MAX_KEY)),
  );
  const keys = support.coreResponseKeys;
  if (!Array.isArray(keys) || keys.length !== 1 || keys[0]?.publicKeyFile !== responsePath)
    refuse();
  const response = identity(
    keys[0].keyId,
    publicKey(readBounded(join(directory, responseName), MAX_KEY)),
  );
  // Core's four role isolation also excludes all enrolled Core inbound identities.
  if (
    [legacy, gateway.signer, response, ...gateway.inbound].some((k) => collision(request, k)) ||
    collision(gateway.signer, response) ||
    gateway.inbound.some((k) => collision(k, gateway.signer) || collision(k, response))
  )
    refuse();
  return 'ON';
}

// Exclusive creation, no overwrite, no private output. Test callers use a temporary
// directory; the CLI always uses the canonical host directory and worker UID/GID.
export function createRequestKey(directory, keyId, uid, gid) {
  if (typeof keyId !== 'string' || !KEY_ID.test(keyId)) refuse();
  const { privateKey: priv, publicKey: pub } = generateKeyPairSync('ed25519');
  const record = {
    ...identity(keyId, pub),
    publicKeyPem: pub.export({ type: 'spki', format: 'pem' }).toString(),
  };
  const path = join(directory, requestName);
  const fd = openSync(
    path,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o400,
  );
  let complete = false;
  try {
    fchownSync(fd, uid, gid);
    fchmodSync(fd, 0o400);
    writeFileSync(fd, priv.export({ type: 'pkcs8', format: 'pem' }));
    fsyncSync(fd);
    const stat = fstatSync(fd);
    if (!stat.isFile() || (stat.mode & 0o777) !== 0o400 || stat.uid !== uid || stat.gid !== gid)
      refuse();
    complete = true;
  } finally {
    closeSync(fd);
    if (!complete) unlinkSync(path);
  }
  return { keyId: record.keyId, publicKeyPem: record.publicKeyPem, spkiSha256: record.spkiSha256 };
}
function assertHostDirectory() {
  if (process.platform !== 'linux' || process.getuid() !== 0 || realpathSync(secrets) !== secrets)
    refuse();
  const st = lstatSync(secrets);
  if (!st.isDirectory() || st.isSymbolicLink() || st.uid !== 0 || (st.mode & 0o022) !== 0) refuse();
}
function main() {
  try {
    assertHostDirectory();
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === 'check-binding') {
      process.stdout.write(inspectVendorSupportBinding(secrets) + '\n');
      return;
    }
    if (args.length === 1 && args[0] === 'gateway-identity') {
      process.stdout.write(JSON.stringify(checkedGateway(secrets).signer) + '\n');
      return;
    }
    if (args.length !== 2 || args[0] !== 'generate' || !KEY_ID.test(args[1])) refuse();
    // Check against actual current gateway and worker identities before reserving the ID.
    const gateway = checkedGateway(secrets);
    const worker = json(join(secrets, workerName), 256 * 1024);
    const existingIds = [
      gateway.signer.keyId,
      ...gateway.inbound.map((k) => k.keyId),
      worker.quickfurno?.keyId,
      ...(worker.vendorSupport?.coreResponseKeys ?? []).map((k) => k.keyId),
    ];
    if (existingIds.includes(args[1])) refuse();
    process.umask(0o077);
    const record = createRequestKey(secrets, args[1], 10003, 10002);
    process.stdout.write(JSON.stringify(record) + '\n');
  } catch {
    process.stderr.write('QFJ_VENDOR_SUPPORT_KEY_REFUSED\n');
    process.exitCode = 1;
  }
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
