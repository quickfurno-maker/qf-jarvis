#!/usr/bin/env node
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BYTES = 4 * 1024 * 1024;
async function main(args) {
  try {
    if (args.length !== 2 || args[0] !== '--input' || !isAbsolute(args[1]))
      throw new Error('weekly-input-refused');
    const stat = lstatSync(args[1]);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > MAX_BYTES)
      throw new Error('weekly-input-refused');
    const bytes = readFileSync(args[1]);
    if (bytes.length !== stat.size) throw new Error('weekly-input-refused');
    // Compact JSON removes duplicate-key ambiguity. No database, account ID,
    // provider payload, message text, live configuration, or output path.
    const raw = bytes.toString('utf8');
    const input = JSON.parse(raw);
    if (JSON.stringify(input) !== raw) throw new Error('weekly-input-refused');
    const { buildWeeklyQualityReport } =
      await import('../apps/api/dist/observability/weekly-quality-report.js');
    const { JARVIS_V1_OPENAI_MODEL_BY_TIER } =
      await import('../packages/jarvis-v1-production-profile/dist/index.js');
    const report = buildWeeklyQualityReport(input, JARVIS_V1_OPENAI_MODEL_BY_TIER);
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return 0;
  } catch {
    console.error('JARVIS_WEEKLY_QUALITY_REPORT=HOLD');
    return 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2));
