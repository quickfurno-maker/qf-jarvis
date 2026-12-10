#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KNOWLEDGE_REVISION = 'knowledge.quickfurno.riya.owner.v1.20261207';
export const CORPUS_SHA256 = 'f70e9d53ade433fe9e656dbb0377f19dcb809c8bed819812d7caa6152f03d4d9';
export const PACKAGE_PROTOCOL = 'qfj.riya-release-package.v1';
export const VENDOR_REVISION = 'knowledge.quickfurno.anisha.owner.v1.20261208';
export const VENDOR_CORPUS_SHA256 =
  '156077e18d9e485574814f607c6964af6b3a39e728e79e0d1dd5cac7f83b43af';
export const VENDOR_FILE_SHA256 =
  '7fe3ac39d2c23c2242e06fa12e14d98ccf9d768b2360658803b51359cdec426d';
const VENDOR_CORPUS_FILE = 'docs/operations/anisha-vendor-knowledge-v1.json';
const VENDOR_EVIDENCE_FILE = 'docs/operations/anisha-owner-acceptance.EVIDENCE.json';
const SHA = /^[0-9a-f]{40}$/u;
const DIGEST = /^[0-9a-f]{64}$/u;
const SOURCE_FILES = [
  'docs/operations/riya-hybrid-release-install.md',
  'docs/operations/riya-owner-knowledge-v1.json',
  'packages/postgres-knowledge-index/src/migrations/0001_hybrid_knowledge_index.sql',
  'docs/operations/phase15-held-worker-install.md',
  'docs/operations/anisha-vendor-support-install.md',
  'docs/operations/anisha-day1-launch-install.md',
  'docs/operations/anisha-ai-seed.REVIEW_REQUIRED.json',
  'docs/operations/anisha-ai-assisted-release-20261210.md',
  'apps/api/src/quickfurno-whatsapp/vendor-support-launch-guidance.ts',
  'docs/operations/anisha-knowledge-lane-install.md',
  VENDOR_CORPUS_FILE,
  VENDOR_EVIDENCE_FILE,
  'packages/postgres-knowledge-index/src/vendor-migrations/0001_vendor_active_release.sql',
  'docs/contracts/vendor-support-v1/README.md',
  'docs/contracts/riya-location-v1/README.md',
  'docs/contracts/riya-location-v1/signed-fixtures.json',
  'docs/contracts/aos-area-coverage-v2/README.md',
  'docs/contracts/vendor-support-v1/signed-fixtures.json',
  'apps/quickfurno-gateway/src/vendor-support-contract.ts',
  'packages/event-backbone/src/persistence/migrations/0021_vendor_support_turn_binding.sql',
  'packages/event-backbone/src/persistence/migrations/0022_core_tools_client_lead_binding.sql',
];
export const CONTROLLER_CLOSURE = [
  'deploy/phase15',
  'deploy/coordination',
  'deploy/jarvis-os',
  'deploy/quickfurno-gateway',
  'deploy/quickfurno-worker',
  'scripts/scale/phase15-release.mjs',
  'contracts/qf-release-phase15-v1.schema.json',
];
function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}
function json(value) {
  return JSON.stringify(value, null, 2) + '\n';
}
function fail(message) {
  throw new Error(message);
}
function safePath(path) {
  if (!/^[A-Za-z0-9._/-]+$/u.test(path) || path.startsWith('/') || path.split('/').includes('..'))
    fail('invalid-package-path');
}
function walk(root, relative) {
  safePath(relative);
  const info = lstatSync(join(root, relative));
  if (info.isSymbolicLink()) fail('package-symlink-refused');
  if (info.isFile()) return [relative];
  if (!info.isDirectory()) fail('package-nonregular-file');
  return readdirSync(join(root, relative))
    .sort()
    .flatMap((name) => walk(root, relative + '/' + name));
}
function exactKeys(value, keys) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort())
  );
}
export function validateCorpus(input) {
  if (!Array.isArray(input) || input.length !== 11) fail('invalid-riya-corpus');
  const records = input.map((record) => {
    if (
      !exactKeys(record, ['id', 'text']) ||
      typeof record.id !== 'string' ||
      typeof record.text !== 'string' ||
      !record.id.startsWith('riya.quickfurno.v1.')
    )
      fail('invalid-riya-corpus');
    return { id: record.id, text: record.text };
  });
  if (hash(JSON.stringify(records)) !== CORPUS_SHA256) fail('riya-corpus-digest-mismatch');
  return records;
}
/** The supplied file is a byte-identity artifact; projection changes no ID or text. */
export function validateVendorCorpus(bytes) {
  if (hash(bytes) !== VENDOR_FILE_SHA256) fail('vendor-corpus-file-digest-mismatch');
  const input = JSON.parse(bytes.toString('utf8'));
  if (
    input.schemaVersion !== 1 ||
    input.knowledgeRevision !== VENDOR_REVISION ||
    input.audience !== 'VENDOR' ||
    input.purpose !== 'VENDOR_RESPONSE' ||
    input.canonicalSha256 !== VENDOR_CORPUS_SHA256 ||
    !Array.isArray(input.records) ||
    input.records.length !== 20 ||
    input.ownerDecision?.decision !== 'ACCEPT' ||
    input.ownerDecision?.acceptedAt !== '2026-12-08T13:44:00.000Z' ||
    input.ownerDecision?.confirmedAt !== '2026-12-08T13:58:00.000Z'
  )
    fail('vendor-corpus-metadata-mismatch');
  const records = input.records.map((record) => {
    if (
      !exactKeys(record, ['id', 'group', 'text']) ||
      typeof record.id !== 'string' ||
      !/^anisha[.]quickfurno[.]v1[.]faq[.][a-z0-9.-]+$/u.test(record.id) ||
      typeof record.group !== 'string' ||
      typeof record.text !== 'string' ||
      !record.text.includes('\n')
    )
      fail('vendor-corpus-record-invalid');
    return { id: record.id, text: record.text };
  });
  if (
    new Set(records.map((r) => r.id)).size !== 20 ||
    hash(JSON.stringify(records)) !== VENDOR_CORPUS_SHA256
  )
    fail('vendor-corpus-digest-mismatch');
  return records;
}
function bindVendorAcceptance(evidence, sourceHeadSha) {
  if (
    evidence.schemaVersion !== 1 ||
    evidence.decision !== 'ACCEPT' ||
    evidence.ownerRef !== 'owner.quickfurno' ||
    evidence.knowledgeRevision !== VENDOR_REVISION ||
    evidence.recordCount !== 20 ||
    evidence.canonicalSha256 !== VENDOR_CORPUS_SHA256 ||
    evidence.fileSha256 !== VENDOR_FILE_SHA256 ||
    evidence.originalAcceptedAt !== '2026-12-08T13:44:00.000Z' ||
    evidence.confirmedAt !== '2026-12-08T13:58:00.000Z' ||
    evidence.contentVerified !== true ||
    evidence.correctionConfirmation !== 'CONFIRMED' ||
    evidence.correctedRecordId !== 'anisha.quickfurno.v1.faq.how-do-i-get-alerts-for-new-leads' ||
    evidence.packPricesAsOf !== '2026-12-08' ||
    typeof evidence.reviewRef !== 'string' ||
    !evidence.reviewRef.trim() ||
    evidence.reviewRef.length > 500
  )
    fail('vendor-owner-evidence-refused');
  return {
    schemaVersion: 1,
    ownerRef: 'owner.quickfurno',
    reviewRef: evidence.reviewRef,
    decision: 'ACCEPT',
    sourceHeadSha,
    knowledgeRevision: VENDOR_REVISION,
    corpusSha256: VENDOR_CORPUS_SHA256,
    recordCount: 20,
    acceptedAt: evidence.confirmedAt,
  };
}

/** Independently checks the public patch emitted by the exact worker candidate. */
export function expectedWorkerPatch(sourceHeadSha, corpus) {
  if (!SHA.test(sourceHeadSha)) fail('invalid-source-head');
  const records = validateCorpus(corpus);
  const bounds = { candidatePool: 64, maxResults: 4, maxContentChars: 4096 };
  return {
    revision: sourceHeadSha,
    agentLanes: ['RIYA', 'ANISHA'],
    openai: { sealFile: '/run/secrets/openai-v1-production-seal.json' },
    knowledge: {
      mode: 'HYBRID',
      revision: KNOWLEDGE_REVISION,
      embedding: {
        executionClass: 'HOSTED',
        endpoint: 'https://api.openai.com/v1/embeddings',
        modelRef: 'text-embedding-3-small',
        credentialFile: '/run/secrets/embedding-production.key',
        timeoutMs: 20000,
        maxBatchItems: 64,
        maxInputChars: 64000,
      },
      semanticCache: { mode: 'DISABLED' },
      agents: {
        RIYA: {
          ...bounds,
          topicFilters: records.map(
            (record) => 'riya.quickfurno.' + record.id.slice('riya.quickfurno.v1.'.length),
          ),
        },
        ANISHA: { ...bounds, topicFilters: ['anisha.vendor.support'] },
        AAROHI: { ...bounds, topicFilters: ['aarohi.disabled'] },
      },
    },
  };
}
export function buildReleasePackage({
  sourceDir,
  sourceHeadSha,
  manifestFile,
  workerPatchFile,
  outputDir,
}) {
  if (!SHA.test(sourceHeadSha)) fail('invalid-source-head');
  const releaseBytes = readFileSync(manifestFile);
  const release = JSON.parse(releaseBytes.toString('utf8'));
  if (
    release.protocol !== 'qf.release.phase15.v1' ||
    release.system !== 'JARVIS' ||
    release.sourceSha !== sourceHeadSha ||
    !Array.isArray(release.images) ||
    release.images.length !== 3 ||
    release.rollout?.automaticProductionApply !== false
  )
    fail('release-manifest-mismatch');
  for (const role of ['jarvis-os', 'jarvis-gateway', 'jarvis-worker']) {
    const image = release.images.filter((entry) => entry.role === role);
    const repo =
      role === 'jarvis-os'
        ? 'qf-jarvis-os'
        : role === 'jarvis-gateway'
          ? 'qf-jarvis-gateway'
          : 'qf-jarvis-worker';
    if (
      image.length !== 1 ||
      image[0].sourceSha !== sourceHeadSha ||
      typeof image[0].ref !== 'string' ||
      !image[0].ref.startsWith('ghcr.io/quickfurno-maker/' + repo + '@sha256:') ||
      !DIGEST.test(image[0].ref.split('@sha256:')[1] ?? '') ||
      image[0].ref !==
        'ghcr.io/quickfurno-maker/' + repo + '@sha256:' + image[0].ref.split('@sha256:')[1]
    )
      fail('release-image-mismatch');
  }
  const corpusBytes = readFileSync(join(sourceDir, SOURCE_FILES[1]));
  const corpus = validateCorpus(JSON.parse(corpusBytes.toString('utf8')));
  const vendorBytes = readFileSync(join(sourceDir, VENDOR_CORPUS_FILE));
  const vendorRecords = validateVendorCorpus(vendorBytes);
  const vendorEvidence = JSON.parse(readFileSync(join(sourceDir, VENDOR_EVIDENCE_FILE), 'utf8'));
  const vendorAcceptance = bindVendorAcceptance(vendorEvidence, sourceHeadSha);
  const workerPatch = JSON.parse(readFileSync(workerPatchFile, 'utf8'));
  if (JSON.stringify(workerPatch) !== JSON.stringify(expectedWorkerPatch(sourceHeadSha, corpus)))
    fail('worker-image-config-patch-mismatch');
  const closure = CONTROLLER_CLOSURE.flatMap((path) => walk(sourceDir, path)).sort();
  const sources = [...new Set([...closure, ...SOURCE_FILES])].sort();
  mkdirSync(outputDir, { mode: 0o700 });
  const written = new Map();
  function put(path, bytes) {
    safePath(path);
    const target = join(outputDir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes, { flag: 'wx', mode: 0o600 });
    written.set(path, Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes));
  }
  for (const path of sources) {
    if (!lstatSync(join(sourceDir, path)).isFile()) fail('source-not-regular');
    put(path, readFileSync(join(sourceDir, path)));
  }
  put('SOURCE_SHA', sourceHeadSha + '\n');
  put('phase15-release.json', releaseBytes);
  put('riya-worker.patch.json', json(workerPatch));
  if (hash(written.get(VENDOR_CORPUS_FILE)) !== VENDOR_FILE_SHA256) fail('vendor-copy-mismatch');
  put('anisha-owner-v1.records.json', json(vendorRecords));
  put('anisha-owner-acceptance.ACCEPT.json', json(vendorAcceptance));
  put(
    'owner-acceptance.REVIEW_REQUIRED.json',
    json({
      schemaVersion: 1,
      decision: 'REVIEW_REQUIRED',
      ownerRef: 'owner.quickfurno',
      acceptedAt: null,
      knowledgeRevision: KNOWLEDGE_REVISION,
      corpusSha256: CORPUS_SHA256,
      sourceHeadSha,
      reviewRef: null,
    }),
  );
  put(
    'knowledge-publisher-config.template.json',
    json({
      schemaVersion: 1,
      sourceHeadSha,
      database: {
        connectionString:
          'postgresql://qf_jarvis_knowledge_ingestor:REPLACE_ON_HOST@DB_HOST/DB_NAME',
        tls: { mode: 'verify-full', caFile: '/run/secrets/postgres-ca.pem' },
      },
      embedding: {
        endpoint: 'https://api.openai.com/v1/embeddings',
        modelRef: 'text-embedding-3-small',
        executionClass: 'HOSTED',
        credentialFile: '/run/secrets/embedding-production.key',
      },
    }),
  );
  const controllerChecksums = closure
    .map((path) => hash(written.get(path)) + '  ' + path + '\n')
    .join('');
  put('phase15-controller.sha256', controllerChecksums);
  put(
    'INSTALL.md',
    [
      '# JARVIS Riya owner-v1: exact release handover',
      '',
      'Source SHA: ' + sourceHeadSha,
      '',
      'Set EXPECTED_SOURCE_SHA to this exact value before following the procedure:',
      '',
      '~~~bash',
      "export EXPECTED_SOURCE_SHA='" + sourceHeadSha + "'",
      '~~~',
      '',
      '| Component | Immutable image reference |',
      '| --- | --- |',
      ...release.images.map((entry) => '| ' + entry.role + ' | ' + entry.ref + ' |'),
      '',
      '- Canonical eleven-record corpus SHA-256: ' + CORPUS_SHA256,
      '- Corpus file bytes SHA-256: ' + hash(corpusBytes),
      '- Anisha canonical twenty-record corpus SHA-256: ' + VENDOR_CORPUS_SHA256,
      '- Anisha original file bytes SHA-256: ' + VENDOR_FILE_SHA256,
      '- Anisha projected records file SHA-256: ' + hash(json(vendorRecords)),
      '- Anisha source-bound ACCEPT file SHA-256: ' + hash(json(vendorAcceptance)),
      '- Phase15 manifest file SHA-256: ' + hash(releaseBytes),
      '- Controller checksum-list SHA-256: ' + hash(controllerChecksums),
      '- Worker patch file SHA-256: ' + hash(json(workerPatch)),
      '',
      'The archive-byte hash is in the separately signed archive verification material and sibling checksum file; it cannot be embedded in its own contents. Model-seal and private worker-config byte hashes are produced by the reviewed operator steps below.',
      '',
      '---',
      '',
      readFileSync(join(sourceDir, SOURCE_FILES[0]), 'utf8'),
      '',
      '---',
      '',
      readFileSync(join(sourceDir, 'docs/operations/anisha-vendor-support-install.md'), 'utf8'),
      '',
      '---',
      '',
      readFileSync(join(sourceDir, 'docs/operations/anisha-knowledge-lane-install.md'), 'utf8'),
      '',
      '---',
      '',
      readFileSync(join(sourceDir, 'docs/operations/anisha-day1-launch-install.md'), 'utf8'),
      '',
      '---',
      '',
      readFileSync(join(sourceDir, 'docs/contracts/riya-location-v1/README.md'), 'utf8'),
      '',
      '---',
      '',
      readFileSync(join(sourceDir, 'docs/contracts/aos-area-coverage-v2/README.md'), 'utf8'),
    ].join('\n'),
  );
  const files = [...written]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, bytes]) => ({
      path,
      sizeBytes: bytes.length,
      sha256: hash(bytes),
    }));
  const packageManifest = {
    schemaVersion: 1,
    protocol: PACKAGE_PROTOCOL,
    sourceHeadSha,
    knowledge: {
      revision: KNOWLEDGE_REVISION,
      recordCount: 11,
      corpusSha256: CORPUS_SHA256,
      corpusFileSha256: hash(corpusBytes),
      canonicalDigestDefinition:
        'sha256(UTF8(JSON.stringify(records.map(({id,text})=>({id,text})))))',
      records: corpus.map((record) => ({ id: record.id, textSha256: hash(record.text) })),
      allowedAgentScopes: ['CLIENT'],
      allowedPurposes: ['CLIENT_RESPONSE'],
      embeddingModel: 'text-embedding-3-small',
      embeddingDimensions: 1536,
    },
    vendorKnowledge: {
      revision: VENDOR_REVISION,
      recordCount: 20,
      corpusSha256: VENDOR_CORPUS_SHA256,
      corpusFileSha256: VENDOR_FILE_SHA256,
      projectedFileSha256: hash(json(vendorRecords)),
      acceptanceFileSha256: hash(json(vendorAcceptance)),
      originalAcceptedAt: vendorEvidence.originalAcceptedAt,
      confirmedAt: vendorEvidence.confirmedAt,
      records: vendorRecords.map((record) => ({ id: record.id, textSha256: hash(record.text) })),
      allowedAgentScopes: ['VENDOR'],
      allowedPurposes: ['VENDOR_RESPONSE'],
      packPricesAsOf: '2026-12-08',
      activation: 'CLAUDE_ONLY_AFTER_VERIFICATION',
    },
    images: release.images,
    phase15ManifestSha256: hash(releaseBytes),
    controllerChecksumsSha256: hash(controllerChecksums),
    workerPatchSha256: hash(json(workerPatch)),
    requiredControllerCapabilities: {
      protocol: 'qfj.phase15.controller-capabilities.v1',
      automaticWorkerActivation: false,
      heldCommands: ['promote-held', 'rollback-held', 'restore-current-held'],
    },
    ownerAcceptance: 'REQUIRED_ON_EXACT_CORPUS_AND_SOURCE',
    modelSeal: 'GENERATED_BY_CLAUDE_AFTER_ACTUAL_EVALUATION_AND_REVIEW',
    activation: 'CLAUDE_ONLY_AFTER_VERIFICATION',
    files,
  };
  put('package-manifest.json', json(packageManifest));
  put(
    'SHA256SUMS',
    [...written]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, bytes]) => hash(bytes) + '  ' + path + '\n')
      .join(''),
  );
  return packageManifest;
}
function options(args) {
  const allowed = ['--source-dir', '--head-sha', '--manifest', '--worker-patch', '--output-dir'];
  const values = new Map();
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index],
      value = args[index + 1];
    if (!allowed.includes(flag) || !value || value.startsWith('--') || values.has(flag))
      fail('invalid-package-arguments');
    values.set(flag, value);
  }
  if (values.size !== allowed.length) fail('missing-package-arguments');
  return {
    sourceDir: resolve(values.get('--source-dir')),
    sourceHeadSha: values.get('--head-sha'),
    manifestFile: resolve(values.get('--manifest')),
    workerPatchFile: resolve(values.get('--worker-patch')),
    outputDir: resolve(values.get('--output-dir')),
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const manifest = buildReleasePackage(options(process.argv.slice(2)));
    process.stdout.write(
      json({
        protocol: manifest.protocol,
        sourceHeadSha: manifest.sourceHeadSha,
        corpusSha256: manifest.knowledge.corpusSha256,
        controllerChecksumsSha256: manifest.controllerChecksumsSha256,
      }),
    );
  } catch (error) {
    process.stderr.write(
      (error instanceof Error ? error.message : 'release-package-failed') + '\n',
    );
    process.exitCode = 1;
  }
}
