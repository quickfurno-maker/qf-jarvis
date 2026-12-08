#!/usr/bin/env node
import { runRiyaModelSealCli } from '../riya-release/model-cli.js';

try {
  runRiyaModelSealCli(process.argv.slice(2), {
    out: (line) => {
      process.stdout.write(line);
    },
  });
} catch {
  process.stderr.write('RIYA_MODEL_SEAL=FAIL\n');
  process.exitCode = 1;
}
