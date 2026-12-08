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
    assert.ok(installNote.includes('Anisha vendor knowledge: held installation only'));
    const vendorPlaceholder = JSON.parse(
      readFileSync(
        join(ctx.options.outputDir, 'docs/operations/anisha-owner-acceptance.REVIEW_REQUIRED.json'),
        'utf8',
      ),
    );
    assert.equal(vendorPlaceholder.decision, 'REVIEW_REQUIRED');
    assert.equal(vendorPlaceholder.corpusSha256, null);
    assert.equal(vendorPlaceholder.pendingCount, 1);
    assert.equal(
      vendorPlaceholder.candidate.knowledgeRevision,
      'knowledge.quickfurno.anisha.owner.v1.20261208',
    );
    assert.equal(
      vendorPlaceholder.candidate.reportedCanonicalSha256,
      '156077e18d9e485574814f607c6964af6b3a39e728e79e0d1dd5cac7f83b43af',
    );
    assert.equal(vendorPlaceholder.candidate.contentVerified, false);
    assert.equal(vendorPlaceholder.candidate.correctionConfirmation, 'PENDING');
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
