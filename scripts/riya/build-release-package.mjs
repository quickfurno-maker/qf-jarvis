#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KNOWLEDGE_REVISION = 'knowledge.quickfurno.riya.owner.v1.20261207';
export const CORPUS_SHA256 = 'f70e9d53ade433fe9e656dbb0377f19dcb809c8bed819812d7caa6152f03d4d9';
export const PACKAGE_PROTOCOL = 'qfj.riya-release-package.v1';
const SHA = /^[0-9a-f]{40}$/u;
const DIGEST = /^[0-9a-f]{64}$/u;
const SOURCE_FILES = [
  'docs/operations/riya-hybrid-release-install.md',
  'docs/operations/riya-owner-knowledge-v1.json',
  'packages/postgres-knowledge-index/src/migrations/0001_hybrid_knowledge_index.sql',
  'docs/operations/phase15-held-worker-install.md',
  'docs/operations/anisha-vendor-support-install.md',
  'docs/operations/anisha-knowledge-lane-install.md',
  'docs/operations/anisha-owner-acceptance.REVIEW_REQUIRED.json',
  'packages/postgres-knowledge-index/src/vendor-migrations/0001_vendor_active_release.sql',
  'docs/contracts/vendor-support-v1/README.md',
  'docs/contracts/vendor-support-v1/signed-fixtures.json',
  'apps/quickfurno-gateway/src/vendor-support-contract.ts',
  'packages/event-backbone/src/persistence/migrations/0021_vendor_support_turn_binding.sql',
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
