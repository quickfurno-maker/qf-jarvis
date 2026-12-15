import { createHash, createPrivateKey, createPublicKey, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { closeSync, lstatSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import {
  closeDatabasePool,
  createDatabaseConfig,
  createDatabasePool,
} from '@qf-jarvis/event-backbone';
import { createOpenAICompatibleEmbeddingPort } from '@qf-jarvis/openai-compatible-embedding-adapter';
import {
  createFetchOpenAITransport,
  createOpenAIProviderConfig,
  createSystemClock,
  OpenAIModelProvider,
} from '@qf-jarvis/model-gateway';
import { VENDOR_SUPPORT_PATHS } from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import { createVendorSupportCore } from '../quickfurno-whatsapp/vendor-support-core.js';
import { createFileOpenAICredentialBinding } from '../secrets/file-openai-credential-binding.js';
import {
  assertEvaluationCredentialRequest,
  parseEvaluationDataControlsAcceptance,
  verifyEvaluationCredentialPath,
} from '../riya-release/model-cli.js';
import {
  comparisonTelemetry,
  MODEL_COMPARISON_CATALOGUE,
} from '../riya-release/model-evaluation.js';
import { anishaReplyV2Schema } from '../anisha-release/conversation-v2.js';
import { anishaEvaluationPlanSchema, evaluateAnishaRag } from '../anisha-release/rag-evaluation.js';
import { createPostgresAnishaOwnerRagReader } from '../anisha-release/owner-rag-serving-v2.js';
import {
  createAnishaEvaluationBudget,
  ANISHA_EVAL_INPUT_TOKENS,
  ANISHA_EVAL_OUTPUT_TOKENS,
} from '../anisha-release/rag-evaluation-budget.js';

const keyFile = z.strictObject({ keyId: z.string().min(1), file: z.string().min(1) });
const configSchema = z.strictObject({
  plan: anishaEvaluationPlanSchema,
  capMicroUsd: z.number().int().positive(),
  credentialFile: z.string().min(1),
  core: z.strictObject({
    baseUrl: z.url(),
    requestKey: keyFile,
    responseKeys: z.array(keyFile).min(1).max(4),
  }),
  database: z.strictObject({ connectionString: z.string().min(1), caFile: z.string().min(1) }),
});
const approvalSchema = z.strictObject({
  configSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  ownerNumberSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  decision: z.literal('ACCEPT'),
  dataControls: z.unknown(),
});
const digest = (bytes: string) => createHash('sha256').update(bytes).digest('hex');
function privateText(path: string, max = 1_000_000): string {
  if (!isAbsolute(path)) throw new Error('absolute-private-file-required');
  const s = lstatSync(path);
  if (!s.isFile() || s.isSymbolicLink() || s.size < 1 || s.size > max)
    throw new Error('private-file-refused');
  return readFileSync(path, 'utf8');
}
async function main() {
  const [configPath, approvalPath, outputPath, ...extra] = process.argv.slice(2);
  if (!configPath || !approvalPath || !outputPath || extra.length || !isAbsolute(outputPath))
    throw new Error('usage');
  const configText = privateText(configPath);
  const config = configSchema.parse(JSON.parse(configText));
  const approval = approvalSchema.parse(JSON.parse(privateText(approvalPath)));
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (
    head !== config.plan.sourceHeadSha ||
    execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() ||
    approval.configSha256 !== digest(configText) ||
    approval.ownerNumberSha256 !== config.plan.ownerNumberSha256 ||
    new URL(config.core.baseUrl).protocol !== 'https:' ||
    decodeURIComponent(new URL(config.database.connectionString).username) !== 'qf_jarvis_runtime'
  )
    throw new Error('evaluation-approval-refused');
  const checkAcceptance = () =>
    parseEvaluationDataControlsAcceptance(approval.dataControls, head, new Date().toISOString());
  const accepted = checkAcceptance();
  assertEvaluationCredentialRequest(config.credentialFile, accepted.credentialReference);
  const credentialFile = verifyEvaluationCredentialPath(
    config.credentialFile,
    accepted.credentialFile,
  );
  const golden: unknown = JSON.parse(
    readFileSync(resolve('docs/operations/agent-knowledge/golden/anisha.v1.json'), 'utf8'),
  );
  const corpus = z
    .object({ records: z.array(z.strictObject({ id: z.string(), text: z.string() })) })
    .parse(
      JSON.parse(
        readFileSync(
          resolve('docs/evaluation/fixtures/anisha-v2-20261213.REVIEW_REQUIRED.json'),
          'utf8',
        ),
      ),
    );
  const budget = createAnishaEvaluationBudget(100, config.capMicroUsd);
  const fd = openSync(outputPath, 'wx', 0o600);
  console.log('ANISHA_RAG_EVAL_CAP_USD=' + (config.capMicroUsd / 1e6).toFixed(6));
  console.log('ANISHA_RAG_EVAL_MAX_RESERVED_USD=' + (budget.maximumMicroUsd / 1e6).toFixed(6));
  let pool: ReturnType<typeof createDatabasePool> | undefined;
  try {
    const apiKey = await createFileOpenAICredentialBinding({
      credentialReference: { ref: accepted.credentialReference },
      absoluteFilePath: credentialFile,
    }).resolver.resolve({ ref: accepted.credentialReference });
    const token = privateText(credentialFile, 8192).trim();
    if (!token || /[\r\n]/u.test(token)) throw new Error('evaluation-key-refused');
    const endpoint = 'https://api.openai.com/v1/embeddings';
    const embedding = createOpenAICompatibleEmbeddingPort({
      endpoint,
      modelRef: 'text-embedding-3-small',
      executionClass: 'HOSTED',
      bearerToken: token,
      timeoutMs: 8000,
      maxBatchItems: 1,
      maxInputChars: 600,
      fetchImpl: async (url, init) => {
        checkAcceptance();
        if (
          !(typeof url === 'string'
            ? url === endpoint
            : url instanceof URL && url.href === endpoint) ||
          typeof init?.body !== 'string' ||
          Buffer.byteLength(init.body) > 8192
        )
          throw new Error('embedding-request-refused');
        budget.reserve('EMBEDDING');
        return fetch(url, { ...init, redirect: 'error' });
      },
    });
    pool = createDatabasePool(
      createDatabaseConfig({
        connectionString: config.database.connectionString,
        maxConnections: 1,
        applicationName: 'qf-anisha-rag-evaluation',
        connectionTimeoutMillis: 10000,
        statementTimeoutMillis: 8000,
        tls: { mode: 'verify-full', caCertificatePem: privateText(config.database.caFile, 256000) },
      }),
    );
    const retrieve = createPostgresAnishaOwnerRagReader({
      pin: config.plan.ownerRag,
      sourceHeadSha: head,
      clock: Date.now,
      pool,
      embedding,
    });
    const core = createVendorSupportCore({
      baseUrl: config.core.baseUrl,
      requestKey: {
        keyId: config.core.requestKey.keyId,
        key: createPrivateKey(privateText(config.core.requestKey.file, 8192)),
      },
      responseKeys: config.core.responseKeys.map((k) => ({
        keyId: k.keyId,
        key: createPublicKey(privateText(k.file, 8192)),
      })),
      clock: Date.now,
      async post(url, request) {
        checkAcceptance();
        if (url !== new URL(VENDOR_SUPPORT_PATHS.material, config.core.baseUrl).toString())
          throw new Error('read-only-material-required');
        const response = await fetch(url, request);
        const raw = await response.text();
        if (Buffer.byteLength(raw) > 65536) throw new Error('material-response-too-large');
        return {
          status: response.status,
          raw,
          headers: Object.fromEntries(response.headers.entries()),
        };
      },
    });
    const report = await evaluateAnishaRag({
      plan: config.plan,
      golden,
      records: corpus.records,
      clock: Date.now,
      checkAcceptance,
      readSignedMaterial: (binding, deadline) => core.material(binding, deadline),
      retrieve,
      async invoke(tier, projection, signal) {
        const model = MODEL_COMPARISON_CATALOGUE[tier === 'LUNA' ? 0 : 1];
        let telemetry = comparisonTelemetry('');
        const transport = createFetchOpenAITransport();
        const provider = new OpenAIModelProvider(
          createOpenAIProviderConfig({
            providerId: 'openai',
            modelId: model.modelId,
            modelVersion: 'openai-catalogue-observed-2026-12-10',
            executionClass: 'HOSTED',
            maxInputTokens: ANISHA_EVAL_INPUT_TOKENS,
            maxCompletionTokens: ANISHA_EVAL_OUTPUT_TOKENS,
            supportsStrictJsonSchema: true,
            reasoningEffort: model.reasoningEffort,
            apiKey,
            dataControlsAttested: checkAcceptance().dataControlsAttested,
            transport: {
              async send(request, requestSignal) {
                checkAcceptance();
                if (Buffer.byteLength(request.body) > 16000)
                  throw new Error('model-input-budget-refused');
                budget.reserve(tier);
                const response = await transport.send(request, requestSignal);
                telemetry = comparisonTelemetry(response.bodyText);
                return response;
              },
            },
          }),
          createSystemClock(),
        );
        const result = await provider.invoke({
          runId: randomUUID(),
          messages: [
            { role: 'system', content: projection.system },
            { role: 'user', content: projection.user },
          ],
          resultMode: 'STRUCTURED',
          structuredJsonSchema: z.toJSONSchema(anishaReplyV2Schema),
          timeoutMs: 8000,
          maxCompletionTokens: ANISHA_EVAL_OUTPUT_TOKENS,
          signal,
        });
        return {
          value:
            result.status === 'completed' && result.output.mode === 'STRUCTURED'
              ? result.output.value
              : null,
          telemetry,
        };
      },
    });
    checkAcceptance();
    const evidence = {
      ...report,
      configSha256: approval.configSha256,
      reviewRef: accepted.reviewRef,
      completedAt: new Date().toISOString(),
      budget: budget.snapshot(),
    };
    const bytes = JSON.stringify(evidence, null, 2) + '\n';
    writeFileSync(fd, bytes, 'utf8');
    console.log('ANISHA_RAG_EVAL_REVIEW_REQUIRED_SHA256=' + digest(bytes));
  } catch {
    writeFileSync(
      fd,
      JSON.stringify({
        decision: 'REFUSED',
        productionApproval: false,
        sourceHeadSha: head,
        budget: budget.snapshot(),
      }) + '\n',
      'utf8',
    );
    throw new Error('evaluation-refused');
  } finally {
    closeSync(fd);
    if (pool !== undefined) await closeDatabasePool(pool);
  }
}
main().catch(() => {
  console.error('ANISHA_RAG_EVALUATION_REFUSED');
  process.exitCode = 1;
});
