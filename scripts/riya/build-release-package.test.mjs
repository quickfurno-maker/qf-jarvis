import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  buildReleasePackage,
  CORPUS_SHA256,
  expectedWorkerPatch,
  validateCorpus,
  validateVendorCorpus,
  VENDOR_CORPUS_SHA256,
  VENDOR_FILE_SHA256,
  VENDOR_REVISION,
} from './build-release-package.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const sourceHeadSha = 'a'.repeat(40);
const corpus = JSON.parse(
  readFileSync(join(root, 'docs/operations/riya-owner-knowledge-v1.json'), 'utf8'),
);
function context() {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-riya-packet-'));
  const release = {
    protocol: 'qf.release.phase15.v1',
    system: 'JARVIS',
    sourceSha: sourceHeadSha,
    rollout: { automaticProductionApply: false },
    images: ['jarvis-os', 'jarvis-gateway', 'jarvis-worker'].map((role, index) => ({
      role,
      sourceSha: sourceHeadSha,
      ref: 'ghcr.io/quickfurno-maker/qf-' + role + '@sha256:' + String(index + 1).repeat(64),
    })),
  };
  const manifestFile = join(dir, 'release.json'),
    workerPatchFile = join(dir, 'patch.json');
  writeFileSync(manifestFile, JSON.stringify(release));
  writeFileSync(workerPatchFile, JSON.stringify(expectedWorkerPatch(sourceHeadSha, corpus)));
  return {
    dir,
    release,
    options: {
      sourceDir: root,
      sourceHeadSha,
      manifestFile,
      workerPatchFile,
      outputDir: join(dir, 'packet'),
    },
  };
}
test('packet binds exact corpus, every controller file and source-aligned images without inventing acceptance', () => {
  const ctx = context();
  try {
    const manifest = buildReleasePackage(ctx.options);
    assert.equal(manifest.knowledge.recordCount, 11);
    assert.equal(manifest.knowledge.corpusSha256, CORPUS_SHA256);
    assert.deepEqual(manifest.images, ctx.release.images);
    const installNote = readFileSync(join(ctx.options.outputDir, 'INSTALL.md'), 'utf8');
    assert.ok(installNote.includes(sourceHeadSha));
    for (const image of ctx.release.images) assert.ok(installNote.includes(image.ref));
    assert.ok(installNote.includes(manifest.controllerChecksumsSha256));
    assert.ok(installNote.includes('Anisha vendor support v1'));
    assert.ok(installNote.includes('Anisha Friday launch'));
    assert.ok(installNote.includes('No free leads or free trial.'));
    assert.ok(installNote.includes('a51371e468dbce2aa0a1d00301aedd362603594b'));
    assert.ok(installNote.includes('4791970132ae80d417c6f4ca8b72fcabbcc2247a'));
    assert.ok(installNote.includes('Do not install any PR image.'));
    assert.ok(!installNote.includes('One-time 5-credit free trial'));
    assert.ok(
      manifest.files.some((file) => file.path === 'docs/operations/anisha-day1-launch-install.md'),
    );

    assert.ok(
      installNote.includes('Migration 0021 is NOT required for Riya-only HYBRID activation'),
    );
    assert.ok(
      installNote.includes(
        'Migration 0021 IS required before starting either component with vendor support enabled',
      ),
    );
    assert.ok(installNote.includes('five-second hard exit deadline'));
    assert.ok(installNote.includes('Anisha vendor knowledge: held installation only'));
    const original = readFileSync(
      join(ctx.options.outputDir, 'docs/operations/anisha-vendor-knowledge-v1.json'),
    );
    const projection = JSON.parse(
      readFileSync(join(ctx.options.outputDir, 'anisha-owner-v1.records.json'), 'utf8'),
    );
    const accepted = JSON.parse(
      readFileSync(join(ctx.options.outputDir, 'anisha-owner-acceptance.ACCEPT.json'), 'utf8'),
    );
    assert.deepEqual(projection, validateVendorCorpus(original));
    assert.equal(createHash('sha256').update(original).digest('hex'), VENDOR_FILE_SHA256);
    assert.equal(
      createHash('sha256').update(JSON.stringify(projection)).digest('hex'),
      VENDOR_CORPUS_SHA256,
    );
    assert.equal(projection.length, 20);
    assert.equal(accepted.sourceHeadSha, sourceHeadSha);
    assert.equal(accepted.decision, 'ACCEPT');
    assert.equal(accepted.knowledgeRevision, VENDOR_REVISION);
    assert.equal(accepted.corpusSha256, VENDOR_CORPUS_SHA256);
    assert.equal(accepted.acceptedAt, '2026-12-08T13:58:00.000Z');
    assert.equal(manifest.vendorKnowledge.corpusSha256, VENDOR_CORPUS_SHA256);
    assert.equal(manifest.vendorKnowledge.corpusFileSha256, VENDOR_FILE_SHA256);
    assert.equal(manifest.vendorKnowledge.recordCount, 20);
    assert.deepEqual(manifest.vendorKnowledge.allowedAgentScopes, ['VENDOR']);
    assert.deepEqual(manifest.vendorKnowledge.allowedPurposes, ['VENDOR_RESPONSE']);
    assert.throws(
      () => validateVendorCorpus(Buffer.concat([original, Buffer.from('\n')])),
      /vendor-corpus-file-digest-mismatch/u,
    );
    assert.ok(
      manifest.files.some(
        (file) =>
          file.path ===
          'packages/postgres-knowledge-index/src/vendor-migrations/0001_vendor_active_release.sql',
      ),
    );
    assert.ok(
      manifest.files.some(
        (file) => file.path === 'docs/contracts/vendor-support-v1/signed-fixtures.json',
      ),
    );
    assert.ok(
      manifest.files.some(
        (file) => file.path === 'docs/operations/anisha-vendor-support-install.md',
      ),
    );
    for (const path of [
      'docs/contracts/riya-location-v1/README.md',
      'docs/contracts/riya-location-v1/signed-fixtures.json',
      'docs/contracts/aos-area-coverage-v2/README.md',
    ])
      assert.ok(manifest.files.some((file) => file.path === path));
    const acceptance = JSON.parse(
      readFileSync(join(ctx.options.outputDir, 'owner-acceptance.REVIEW_REQUIRED.json'), 'utf8'),
    );
    assert.equal(acceptance.decision, 'REVIEW_REQUIRED');
    assert.equal(acceptance.acceptedAt, null);
    assert.equal(acceptance.sourceHeadSha, sourceHeadSha);
    for (const file of manifest.files) {
      const bytes = readFileSync(join(ctx.options.outputDir, file.path));
      assert.equal(bytes.length, file.sizeBytes);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256);
    }
    assert.ok(
      manifest.files.some((file) => file.path === 'deploy/phase15/install-held-controller.sh'),
    );
    const closure = readFileSync(join(ctx.options.outputDir, 'phase15-controller.sha256'));
    assert.equal(
      createHash('sha256').update(closure).digest('hex'),
      manifest.controllerChecksumsSha256,
    );
    const checksums = readFileSync(join(ctx.options.outputDir, 'SHA256SUMS'), 'utf8');
    assert.match(checksums, /^[a-f0-9]{64} {2}package-manifest.json$/mu);
    assert.throws(() => buildReleasePackage(ctx.options), /EEXIST/u);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});
test('changed corpus, omitted records and unauthorized worker lanes fail closed', () => {
  const changed = structuredClone(corpus);
  changed[0].text += ' changed';
  assert.throws(() => validateCorpus(changed), /digest/u);
  assert.throws(() => validateCorpus(corpus.slice(1)), /corpus/u);
  const ctx = context();
  try {
    const patch = expectedWorkerPatch(sourceHeadSha, corpus);
    patch.agentLanes.push('AAROHI');
    writeFileSync(ctx.options.workerPatchFile, JSON.stringify(patch));
    assert.throws(() => buildReleasePackage(ctx.options), /worker-image-config-patch-mismatch/u);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});
test('packet refuses mutable tags or image/source disagreement', () => {
  for (const override of [
    { ref: 'ghcr.io/quickfurno-maker/qf-jarvis-worker:latest' },
    { sourceSha: 'b'.repeat(40) },
    {
      ref: 'ghcr.io/quickfurno-maker/qf-jarvis-worker@sha256:' + '3'.repeat(64) + '@sha256:garbage',
    },
  ]) {
    const ctx = context();
    try {
      ctx.release.images[2] = { ...ctx.release.images[2], ...override };
      writeFileSync(ctx.options.manifestFile, JSON.stringify(ctx.release));
      assert.throws(() => buildReleasePackage(ctx.options), /release-image-mismatch/u);
    } finally {
      rmSync(ctx.dir, { recursive: true, force: true });
    }
  }
});
