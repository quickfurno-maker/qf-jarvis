import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { evaluateTrivyReport } from './enforce-trivy-report.mjs';

const high = {
  VulnerabilityID: 'CVE-FIXTURE-HIGH',
  PkgName: 'fixture-package',
  InstalledVersion: '1.0.0',
  Severity: 'HIGH',
};
const critical = { ...high, VulnerabilityID: 'CVE-FIXTURE-CRITICAL', Severity: 'CRITICAL' };
const report = (vulnerabilities) => ({
  SchemaVersion: 2,
  Results: [{ Target: 'fixture-image', Class: 'os-pkgs', Vulnerabilities: vulnerabilities }],
});
const cli = fileURLToPath(new URL('./enforce-trivy-report.mjs', import.meta.url));

test('all fixable and unfixed high/critical findings remain in review output', () => {
  const result = evaluateTrivyReport(
    report([
      { ...high, FixedVersion: '1.0.1' },
      { ...critical, FixedVersion: '' },
      { ...high, VulnerabilityID: 'CVE-FIXTURE-NO-FIX', Severity: 'HIGH' },
      { ...high, Severity: 'MEDIUM' },
    ]),
  );
  assert.equal(result.findings.length, 3);
  assert.equal(result.fixable.length, 1);
  assert.equal(result.unfixed.length, 2);
  assert.equal(result.unfixed[0].fixed, null);
  assert.equal(result.findings[0].fixed, '1.0.1');
});

test('missing/empty reports, malformed findings and non-array vulnerability data fail closed', () => {
  for (const input of [
    null,
    {},
    { SchemaVersion: 2, Results: [] },
    { SchemaVersion: 2, Results: [{ Target: 'fixture', Vulnerabilities: 'hidden' }] },
    report([{ Severity: 'HIGH' }]),
    report([{ ...high, FixedVersion: 1 }]),
  ])
    assert.throws(() => evaluateTrivyReport(input));
  assert.deepEqual(evaluateTrivyReport(report([])), { findings: [], fixable: [], unfixed: [] });
});

test('CLI blocks fixable findings, reports unfixed findings and checks every report even after failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jarvis-trivy-fixture-'));
  try {
    const paths = ['a.json', 'b.json', 'c.json'].map((name) => join(dir, name));
    writeFileSync(paths[0], JSON.stringify(report([{ ...high, FixedVersion: '1.0.1' }])));
    writeFileSync(paths[1], JSON.stringify(report([{ ...critical, FixedVersion: '' }])));
    writeFileSync(
      paths[2],
      JSON.stringify(report([{ ...high, VulnerabilityID: 'CVE-FIXTURE-THIRD' }])),
    );
    const result = spawnSync(process.execPath, [cli, ...paths], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    for (const id of [high.VulnerabilityID, critical.VulnerabilityID, 'CVE-FIXTURE-THIRD'])
      assert.ok(result.stdout.includes(id));
    assert.match(result.stderr, /fixable HIGH\/CRITICAL vulnerabilities/);
    const unresolved = spawnSync(process.execPath, [cli, paths[1]], { encoding: 'utf8' });
    assert.equal(unresolved.status, 0);
    assert.match(unresolved.stdout, /1 HIGH\/CRITICAL \(0 fixable; 1 no fix reported\)/);
    assert.match(unresolved.stderr, /UNRESOLVED/);
    assert.doesNotMatch(unresolved.stdout, /zero vulnerabilities/);
    const missing = spawnSync(process.execPath, [cli, join(dir, 'missing.json')], {
      encoding: 'utf8',
    });
    assert.equal(missing.status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
