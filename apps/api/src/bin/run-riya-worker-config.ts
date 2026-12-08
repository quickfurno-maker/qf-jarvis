#!/usr/bin/env node
import { runRiyaWorkerConfigCli } from '../riya-release/worker-config.js';

try {
  runRiyaWorkerConfigCli(process.argv.slice(2));
  process.stdout.write('riya-worker-config-prepared; activation not performed\n');
} catch {
  // Inputs include the private base configuration. Never print exception data.
  process.stderr.write(
    'riya-worker-config-failed; review inputs and use a fresh output directory\n',
  );
  process.exitCode = 1;
}
