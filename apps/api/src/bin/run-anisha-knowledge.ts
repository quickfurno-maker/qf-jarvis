#!/usr/bin/env node
import { runAnishaKnowledgeCli } from '../riya-release/knowledge-cli.js';
try {
  const receipt = await runAnishaKnowledgeCli(process.argv.slice(2));
  process.stdout.write(JSON.stringify(receipt) + '\n');
} catch {
  process.stderr.write('anisha-knowledge-command REFUSED\n');
  process.exitCode = 1;
}
