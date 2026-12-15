#!/usr/bin/env node
// Offline review candidate only. Never installs, sends, starts, promotes or approves.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const SHA = /^[0-9a-f]{64}$/u;
const HEAD = /^[0-9a-f]{40}$/u;
const SEAL_PATH = '/run/secrets/anisha-v2-serving-seal.json';
const RIYA_REVISION = 'knowledge.quickfurno.riya.owner.v1.20261207';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const refuse = () => {
  throw new Error('anisha-v2-canary-candidate-refused');
};
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function prepareCanaryConfig(baseline, packet, coreHashes, sealBytes, verified, head) {
  if (
    !object(baseline) ||
    !object(packet) ||
    !HEAD.test(head) ||
    verified?.status !== 'PASS' ||
    packet.sourceHeadSha !== head ||
    baseline.revision !== head ||
    baseline.schemaVersion !== 1 ||
    baseline.environment !== 'production' ||
    baseline.serviceId !== 'qf-jarvis.whatsapp-worker' ||
    !isDeepStrictEqual(
      [...(Array.isArray(baseline.agentLanes) ? baseline.agentLanes : [])].sort(),
      ['ANISHA', 'RIYA'],
    ) ||
    baseline.knowledge?.mode !== 'HYBRID' ||
    baseline.knowledge?.revision !== RIYA_REVISION ||
    packet.expectedKnowledgeRevision !== RIYA_REVISION ||
    packet.policyRevision !== baseline.policyRevision ||
    !object(baseline.openai) ||
    !object(baseline.vendorSupport) ||
    baseline.turnStore?.mode !== 'POSTGRES' ||
    !object(baseline.database) ||
    (baseline.decisionIntelligence?.mode ?? 'DISABLED') !== 'DISABLED' ||
    (baseline.anishaV2 !== undefined &&
      !isDeepStrictEqual(baseline.anishaV2, { enabled: false })) ||
    (baseline.coreToolsV1?.JARVIS_CORE_TOOLS_MODE ?? 'OFF') !== 'OFF' ||
    Object.values(baseline.coreToolsV1?.flags ?? {}).some((flag) => flag !== false) ||
    packet.anishaV2?.enabled !== true ||
    packet.aarohiInbound?.enabled !== false ||
    packet.anishaV2.toolLoop !== undefined ||
    !Array.isArray(coreHashes) ||
    coreHashes.length < 1 ||
    coreHashes.length > 20 ||
    coreHashes.some((hash) => typeof hash !== 'string' || !SHA.test(hash)) ||
    new Set(coreHashes).size !== coreHashes.length ||
    !Buffer.isBuffer(sealBytes)
  )
    refuse();
  if (!isDeepStrictEqual(JSON.parse(sealBytes.toString('utf8')), packet.anishaV2.seal)) refuse();
  // The existing worker loader verifies the exact file pin and all mounted credentials.
  // Do not change Riya, Core tools, provider routing or any other configuration.
  return {
    ...baseline,
    anishaV2: {
      enabled: true,
      testNumberAllowlistEnabled: true,
      testNumberSha256: [...coreHashes],
      sealFile: SEAL_PATH,
      sealSha256: sha(sealBytes),
    },
  };
}

function readPrivate(path) {
  if (typeof path !== 'string' || !isAbsolute(path)) refuse();
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > 4 * 1024 * 1024)
    refuse();
  const bytes = readFileSync(path);
  if (bytes.length !== stat.size) refuse();
  return bytes;
}

async function main(args) {
  if (args.length !== 14) refuse();
  const flags = new Map();
  for (let i = 0; i < args.length; i += 2) {
    if (flags.has(args[i])) refuse();
    flags.set(args[i], args[i + 1]);
  }
  const expected = [
    '--baseline',
    '--packet',
    '--packet-sha256',
    '--core-hashes',
    '--seal',
    '--head-sha',
    '--output',
  ];
  if (expected.some((key) => !flags.has(key))) refuse();
  const head = flags.get('--head-sha');
  const packetBytes = readPrivate(flags.get('--packet'));
  const pin = flags.get('--packet-sha256');
  if (!SHA.test(pin) || sha(packetBytes) !== pin) refuse();
  const packet = JSON.parse(packetBytes.toString('utf8'));
  if (JSON.stringify(packet) !== packetBytes.toString('utf8')) refuse();
  const { verifyDryRunReleasePacket } =
    await import('../apps/api/dist/observability/release-check.js');
  const verified = verifyDryRunReleasePacket(packet, head, new Date().toISOString());
  const candidate = prepareCanaryConfig(
    JSON.parse(readPrivate(flags.get('--baseline')).toString('utf8')),
    packet,
    JSON.parse(readPrivate(flags.get('--core-hashes')).toString('utf8')),
    readPrivate(flags.get('--seal')),
    verified,
    head,
  );
  const out = flags.get('--output');
  if (!isAbsolute(out)) refuse();
  writeFileSync(out, JSON.stringify(candidate, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
    console.log('ANISHA_V2_CANARY=PREPARED_FOR_REVIEW_NOT_INSTALLED');
  } catch {
    console.error('ANISHA_V2_CANARY=HOLD');
    process.exitCode = 1;
  }
}
