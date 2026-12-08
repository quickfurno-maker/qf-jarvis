#!/usr/bin/env node
import { runRiyaModelEvaluateCli } from '../riya-release/model-cli.js';

try {
  await runRiyaModelEvaluateCli(process.argv.slice(2), {
    out: (line) => {
      process.stdout.write(line);
    },
  });
} catch {
  process.stderr.write('RIYA_MODEL_EVALUATION=FAIL\n');
  process.exitCode = 1;
}
