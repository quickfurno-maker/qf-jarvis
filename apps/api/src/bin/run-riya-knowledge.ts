import { runRiyaKnowledgeCli, safeRiyaKnowledgeErrorCode } from '../riya-release/knowledge-cli.js';

try {
  const receipt = await runRiyaKnowledgeCli(process.argv.slice(2));
  process.stdout.write(JSON.stringify(receipt, null, 2) + '\n');
} catch (error) {
  process.stderr.write(
    JSON.stringify({ ok: false, code: safeRiyaKnowledgeErrorCode(error) }) + '\n',
  );
  process.exitCode = 1;
}
