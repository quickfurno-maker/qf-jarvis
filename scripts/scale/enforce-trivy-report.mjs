#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

/** Disclose every HIGH/CRITICAL finding. Preserve the existing hard gate for
 * findings with an available fix; unresolved findings require operator review. */
export function evaluateTrivyReport(report) {
  if (
    !report ||
    report.SchemaVersion !== 2 ||
    !Array.isArray(report.Results) ||
    report.Results.length === 0
  )
    throw new Error('Trivy report missing valid scan results');
  const findings = [];
  for (const result of report.Results) {
    if (
      !result ||
      typeof result.Target !== 'string' ||
      result.Target.length === 0 ||
      (result.Vulnerabilities !== undefined &&
        result.Vulnerabilities !== null &&
        !Array.isArray(result.Vulnerabilities))
    )
      throw new Error('Trivy report contains invalid result');
    for (const vuln of result.Vulnerabilities ?? []) {
      if (!vuln || typeof vuln.Severity !== 'string')
        throw new Error('Trivy report contains invalid vulnerability');
      const severity = vuln.Severity.toUpperCase();
      if (severity !== 'HIGH' && severity !== 'CRITICAL') continue;
      if (
        typeof vuln.VulnerabilityID !== 'string' ||
        !vuln.VulnerabilityID ||
        typeof vuln.PkgName !== 'string' ||
        !vuln.PkgName ||
        typeof vuln.InstalledVersion !== 'string' ||
        !vuln.InstalledVersion ||
        (vuln.FixedVersion !== undefined &&
          vuln.FixedVersion !== null &&
          typeof vuln.FixedVersion !== 'string')
      )
        throw new Error('Trivy report contains malformed high/critical finding');
      const fixed = (vuln.FixedVersion ?? '').trim();
      findings.push({
        target: result.Target,
        id: vuln.VulnerabilityID,
        package: vuln.PkgName,
        installed: vuln.InstalledVersion,
        fixed: fixed || null,
        severity,
      });
    }
  }
  return {
    findings,
    fixable: findings.filter((f) => f.fixed !== null),
    unfixed: findings.filter((f) => f.fixed === null),
  };
}

async function run(paths) {
  if (paths.length === 0) {
    console.error('usage: enforce-trivy-report.mjs <trivy-report.json> [...]');
    return 64;
  }
  let failed = false;
  for (const path of paths) {
    try {
      const { findings, fixable, unfixed } = evaluateTrivyReport(
        JSON.parse(await readFile(path, 'utf8')),
      );
      console.log(
        path +
          ': ' +
          findings.length +
          ' HIGH/CRITICAL (' +
          fixable.length +
          ' fixable; ' +
          unfixed.length +
          ' no fix reported)',
      );
      for (const finding of findings) {
        // JSON encoding prevents scanner data from forging workflow log commands or extra lines.
        console.log(JSON.stringify(finding));
      }
      if (unfixed.length)
        console.warn(
          'UNRESOLVED: no fix reported; review every listed finding before release acceptance.',
        );
      if (fixable.length) {
        console.error('REFUSED: fixable HIGH/CRITICAL vulnerabilities detected.');
        failed = true;
      }
    } catch {
      console.error('REFUSED: missing or invalid scan report: ' + JSON.stringify(path));
      failed = true;
    }
  }
  if (failed) return 1;
  console.log(
    'Trivy policy PASS: no fixable HIGH/CRITICAL vulnerabilities. Any unresolved findings remain disclosed; this is not zero-vulnerability certification.',
  );
  return 0;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.exitCode = await run(process.argv.slice(2));
}
