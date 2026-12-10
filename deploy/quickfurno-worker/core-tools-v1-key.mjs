#!/usr/bin/env node
// Owner-only read-only preflight. Never export private material or log identity values.
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY_ID = /^[A-Za-z0-9._:-]{1,64}$/u;
const FIXTURE = new Set([
  '733fd76bb671a3af781fdb872cd800dc36d3131aaf1c8a7b01b862894908c385',
  'cace2230c440dadacc74ac2e508fdb20cc865a027730435451641dfb285bf2ea',
]);
const FLAGS = ['READ_CLIENT_ENQUIRY_STATUS', 'READ_CLIENT_CALL_WINDOW', 'OPEN_SUPPORT_TICKET'];
const secrets = '/srv/qf-jarvis/secrets';
const refuse = () => {
  throw new Error('core-tools-role-preflight-refused');
};
function exact(value, keys) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  );
}
function read(directory, name, limit, owner) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9._-]+$/u.test(name) || name === '.' || name === '..')
    refuse();
  const fd = openSync(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const s = fstatSync(fd);
    if (
      !s.isFile() ||
      s.size < 2 ||
      s.size > limit ||
      (s.mode & 0o022) !== 0 ||
      (owner !== undefined &&
        ((s.mode & 0o777) !== 0o400 || s.uid !== owner.uid || s.gid !== owner.gid))
    )
      refuse();
    const data = readFileSync(fd);
    if (data.length < 2 || data.length > limit) refuse();
    return data.toString('utf8');
  } finally {
    closeSync(fd);
  }
}
function json(directory, name) {
  return JSON.parse(read(directory, name, 256 * 1024));
}
function pathName(path) {
  const match = typeof path === 'string' && /^\/run\/secrets\/([A-Za-z0-9._-]+)$/u.exec(path);
  if (!match || match[1] === '.' || match[1] === '..') refuse();
  return match[1];
}
function identity(keyId, pem, privateMaterial) {
  if (
    !KEY_ID.test(keyId ?? '') ||
    typeof pem !== 'string' ||
    (!privateMaterial && !pem.trim().startsWith('-----BEGIN PUBLIC KEY-----'))
  )
    refuse();
  const key = privateMaterial ? createPrivateKey(pem) : createPublicKey(pem);
  if (key.asymmetricKeyType !== 'ed25519' || key.type !== (privateMaterial ? 'private' : 'public'))
    refuse();
  const pub = privateMaterial ? createPublicKey(key) : key;
  return {
    keyId,
    spkiSha256: createHash('sha256')
      .update(pub.export({ type: 'spki', format: 'der' }))
      .digest('hex'),
  };
}
function roleFromFile(directory, entry, privateMaterial, owner) {
  if (!entry) refuse();
  return identity(
    entry.keyId,
    read(
      directory,
      pathName(privateMaterial ? entry.privateKeyFile : entry.publicKeyFile),
      32 * 1024,
      owner,
    ),
    privateMaterial,
  );
}
export function gatewayInventory(directory) {
  const gate = json(directory, 'qf-jarvis-gateway.json');
  if (
    gate.schemaVersion !== 1 ||
    gate.serviceId !== 'qf-jarvis.quickfurno-gateway' ||
    !['local', 'staging', 'production'].includes(gate.environment) ||
    !gate.jarvisSigningKey ||
    !Array.isArray(gate.quickfurnoVerificationKeys) ||
    gate.quickfurnoVerificationKeys.length < 1 ||
    gate.quickfurnoVerificationKeys.length > 4
  )
    refuse();
  return {
    schemaVersion: 1,
    environment: gate.environment,
    signer: identity(gate.jarvisSigningKey.keyId, gate.jarvisSigningKey.privateKeyPem, true),
    inbound: gate.quickfurnoVerificationKeys.map((k) => identity(k.keyId, k.publicKeyPem, false)),
  };
}
function sameIdentity(a, b) {
  return exact(a, ['keyId', 'spkiSha256']) && a.keyId === b.keyId && a.spkiSha256 === b.spkiSha256;
}
function collision(a, b) {
  return a.keyId === b.keyId || a.spkiSha256 === b.spkiSha256;
}
export function inspectCoreToolsBinding(directory, uid = 10003, gid = 10002) {
  const worker = json(directory, 'qf-jarvis-whatsapp-worker.json');
  const c = worker.coreToolsV1;
  if (c === undefined) return 'OFF';
  if (
    !c ||
    typeof c !== 'object' ||
    Array.isArray(c) ||
    !['OFF', 'local', 'staging', 'production'].includes(c.JARVIS_CORE_TOOLS_MODE ?? 'OFF')
  )
    refuse();
  const flags = c.flags ?? {};
  if (
    !flags ||
    typeof flags !== 'object' ||
    Array.isArray(flags) ||
    Object.keys(flags).some((k) => !FLAGS.includes(k) || typeof flags[k] !== 'boolean')
  )
    refuse();
  if (
    (c.JARVIS_CORE_TOOLS_MODE ?? 'OFF') === 'OFF' ||
    c.JARVIS_CORE_TOOLS_MODE !== worker.environment ||
    !FLAGS.some((k) => flags[k] === true)
  )
    return 'OFF';
  if (
    worker.schemaVersion !== 1 ||
    worker.serviceId !== 'qf-jarvis.whatsapp-worker' ||
    c.requestKey?.privateKeyFile !== '/run/secrets/core-tools-v1-request.key' ||
    c.responseKeysFile !== '/run/secrets/core-tools-v1-response-keys.json' ||
    c.gatewayRolesFile !== '/run/secrets/core-tools-v1-gateway-roles.json'
  )
    refuse();
  const actual = gatewayInventory(directory);
  const pinned = json(directory, 'core-tools-v1-gateway-roles.json');
  if (
    !exact(pinned, ['schemaVersion', 'environment', 'signer', 'inbound']) ||
    pinned.schemaVersion !== 1 ||
    actual.environment !== worker.environment ||
    pinned.environment !== actual.environment ||
    !sameIdentity(pinned.signer, actual.signer) ||
    !Array.isArray(pinned.inbound) ||
    pinned.inbound.length !== actual.inbound.length ||
    !actual.inbound.every((entry, i) => sameIdentity(pinned.inbound[i], entry))
  )
    refuse();
  const existing = [
    actual.signer,
    ...actual.inbound,
    roleFromFile(directory, worker.quickfurno, true),
  ];
  if (worker.vendorSupport !== undefined) {
    const v = worker.vendorSupport;
    if (
      !sameIdentity(v.gatewaySigningIdentity, actual.signer) ||
      !Array.isArray(v.coreResponseKeys)
    )
      refuse();
    existing.push(
      roleFromFile(directory, v.requestKey, true),
      ...v.coreResponseKeys.map((k) => roleFromFile(directory, k, false)),
    );
  }
  if (worker.riyaLocation !== undefined) {
    if (!Array.isArray(worker.riyaLocation.coreResponseKeys)) refuse();
    existing.push(
      ...worker.riyaLocation.coreResponseKeys.map((k) => roleFromFile(directory, k, false)),
    );
  }
  if (worker.agniCaseEscalation !== undefined)
    existing.push(roleFromFile(directory, worker.agniCaseEscalation, true));
  const request = roleFromFile(directory, c.requestKey, true, { uid, gid });
  const responses = json(directory, 'core-tools-v1-response-keys.json');
  if (
    !exact(responses, ['schemaVersion', 'keys']) ||
    responses.schemaVersion !== 1 ||
    !Array.isArray(responses.keys) ||
    responses.keys.length < 1 ||
    responses.keys.length > 4
  )
    refuse();
  const identities = [
    request,
    ...responses.keys.map((k) => {
      if (!exact(k, ['keyId', 'publicKeyPem'])) refuse();
      return identity(k.keyId, k.publicKeyPem, false);
    }),
  ];
  for (const [i, k] of identities.entries()) {
    if (
      k.keyId.toUpperCase().startsWith('FIXTURE_CORE_TOOLS_') ||
      FIXTURE.has(k.spkiSha256) ||
      [...existing, ...identities.slice(0, i)].some((other) => collision(k, other))
    )
      refuse();
  }
  return 'ON';
}
function main() {
  try {
    if (process.platform !== 'linux' || process.getuid() !== 0 || realpathSync(secrets) !== secrets)
      refuse();
    const s = lstatSync(secrets);
    if (!s.isDirectory() || s.isSymbolicLink() || s.uid !== 0 || (s.mode & 0o022) !== 0) refuse();
    const args = process.argv.slice(2);
    if (args.length !== 1) refuse();
    if (args[0] === 'check-binding') process.stdout.write(inspectCoreToolsBinding(secrets) + '\n');
    else if (args[0] === 'gateway-inventory')
      process.stdout.write(JSON.stringify(gatewayInventory(secrets)) + '\n');
    else refuse();
  } catch {
    process.stderr.write('QFJ_CORE_TOOLS_KEY_REFUSED\n');
    process.exitCode = 1;
  }
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
