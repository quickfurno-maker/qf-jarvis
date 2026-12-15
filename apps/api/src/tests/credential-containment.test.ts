/**
 * QFJ-S2-D-B — containment for the credential process boundary (ADR-0064 §4, §7, §12).
 *
 * This is the slice that first makes `apps/api` capable of holding a real secret, so the envelope is
 * asserted rather than assumed: no environment read, `node:fs` confined to ONE designated adapter, no
 * network, no shell, no terminal, no logger, no timer, no raw-secret fixture — and every `packages/**`
 * API and dependency lock still exactly where S2-C-B left it.
 *
 * Scans read CODE, not documentation: these modules describe what they refuse to do, and a raw-text
 * scan would flag the description as the violation. Every test is offline — file reads and pure
 * functions only.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const APP_DIR = fileURLToPath(new URL('../../', import.meta.url));

function readRepo(relative: string): string {
  return readFileSync(join(REPO_ROOT, relative), 'utf8');
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (entry.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

const normalise = (p: string): string => p.replace(/\\/g, '/');

/**
 * Every TypeScript file in apps/api EXCEPT this scanner.
 *
 * This spec necessarily names every string it forbids — `process` `.env`, the staging-smoke package,
 * the protected directory. Scanning itself would flag the prohibition as the violation, which is the
 * recurring false positive in this repository's containment suites. Excluding the scanner keeps the
 * check honest: it still covers all production source and the behavioural spec.
 */
const SCANNER = 'src/tests/credential-containment.test.ts';
const allFiles = (): string[] =>
  walk(join(APP_DIR, 'src')).filter((f) => !normalise(f).endsWith(`/${SCANNER}`));
/** Production source only — the specs are held to their own, narrower rules below. */
const productionFiles = (): string[] => allFiles().filter((f) => !normalise(f).includes('/tests/'));

/**
 * THE two files permitted to import `node:fs`, each with a single narrow job.
 *
 * S2-D-B allowed exactly one, for the CREDENTIAL. S2-E-B adds exactly one more, for the NON-SECRET run
 * configuration and evidence artifact (ADR-0065 §5). They are separate modules deliberately: the
 * credential reader enforces a 514-byte ceiling and POSIX mode bits, the JSON reader does not, and
 * merging them would let a non-secret path inherit secret-file handling or the reverse.
 */
const DESIGNATED_FS_ADAPTERS: readonly string[] = Object.freeze([
  'src/secrets/credential-file-reader.ts',
  'src/shadow/shadow-json-reader.ts',
]);
const isDesignatedAdapter = (f: string): boolean =>
  DESIGNATED_FS_ADAPTERS.some((a) => normalise(f).endsWith(`/${a}`));

/**
 * The JF-5B certification process boundary (JF-5B-R1, ADR-0152).
 *
 * A SEPARATE list from the two adapters above, and deliberately so. Those two are read-only and are on
 * the serving path; these two are the offline certification executable's own seams, reachable from one
 * bin and from nothing else. Merging the lists would let a serving module inherit a write permission
 * that only an offline operator has any business holding.
 *
 * Every rule below still applies to them by name rather than by directory: `src/composition/` is where
 * this application assembles everything, so a directory exception would let a third file appear there
 * unnoticed.
 */
const OPENAI_CREDENTIAL_BINDING = 'src/secrets/file-openai-credential-binding.ts';
const OPENAI_PRODUCTION_SEAL_BINDING = 'src/quickfurno-whatsapp/openai-production-seal-binding.ts';
const JF5B_BIN = 'src/bin/run-jf5b-live-certification.ts';
const JF5B_CLI = 'src/cli/run-jf5b-live-certification.ts';
const JF5B_COMPOSITION = 'src/composition/jf5b-live-composition.ts';
const JF5B_REPOSITORY_FACTS = 'src/composition/jf5b-repository-facts.ts';
const JF5B_RUNNER_IMPL = 'src/composition/jf5b-certification-runner-impl.ts';
const JF5B_FILES: readonly string[] = Object.freeze([
  JF5B_BIN,
  JF5B_CLI,
  JF5B_COMPOSITION,
  JF5B_REPOSITORY_FACTS,
  JF5B_RUNNER_IMPL,
]);
const isJf5bFile = (f: string, only: readonly string[] = JF5B_FILES): boolean =>
  only.some((one) => normalise(f).endsWith(`/${one}`));

// OpenAI launch operators are offline deployment utilities. They may read/write bounded local
// artifacts and emit fixed status lines, but they are never imported by the serving worker.
const OPENAI_LAUNCH_SMOKE_BIN = 'src/bin/run-openai-launch-smoke.ts';
const OPENAI_LAUNCH_SMOKE_CLI = 'src/cli/run-openai-launch-smoke.ts';
const OPENAI_LAUNCH_FILES: readonly string[] = Object.freeze([
  OPENAI_LAUNCH_SMOKE_BIN,
  OPENAI_LAUNCH_SMOKE_CLI,
]);
const isOpenAILaunchFile = (f: string): boolean =>
  OPENAI_LAUNCH_FILES.some((one) => normalise(f).endsWith(`/${one}`));

// Owner-v1 release operators run only at Claude's explicit install boundary. Keep this inventory
// closed by filename: serving code and reusable packages must not inherit these operator capabilities.
const RIYA_KNOWLEDGE_CLI = 'src/riya-release/knowledge-cli.ts';
const RIYA_KNOWLEDGE_CONTRACT = 'src/riya-release/knowledge-contract.ts';
const RIYA_KNOWLEDGE_RUNNER = 'src/riya-release/knowledge-runner.ts';
const RIYA_KNOWLEDGE_STATE = 'src/riya-release/knowledge-state.ts';
const RIYA_MODEL_CLI = 'src/riya-release/model-cli.ts';
const RIYA_MODEL_CONTRACT = 'src/riya-release/model-contract.ts';
const RIYA_MODEL_EVALUATION = 'src/riya-release/model-evaluation.ts';
const RIYA_MODEL_SEAL = 'src/riya-release/model-seal.ts';
const RIYA_WORKER_CONFIG = 'src/riya-release/worker-config.ts';
const RIYA_RELEASE_FILES: readonly string[] = Object.freeze([
  RIYA_KNOWLEDGE_CLI,
  RIYA_KNOWLEDGE_CONTRACT,
  RIYA_KNOWLEDGE_RUNNER,
  RIYA_KNOWLEDGE_STATE,
  RIYA_MODEL_CLI,
  RIYA_MODEL_CONTRACT,
  RIYA_MODEL_EVALUATION,
  RIYA_MODEL_SEAL,
  RIYA_WORKER_CONFIG,
]);
const RIYA_RELEASE_BINS: readonly string[] = Object.freeze([
  'src/bin/run-riya-knowledge.ts',
  'src/bin/run-anisha-knowledge.ts',
  'src/bin/run-riya-model-evaluate.ts',
  'src/bin/run-riya-model-seal.ts',
  'src/bin/run-riya-worker-config.ts',
]);
const RIYA_RELEASE_DATABASE_FILES: readonly string[] = Object.freeze([
  'src/anisha-release/knowledge-runner.ts',
  'src/anisha-release/faq-contract.ts',
  'src/quickfurno-whatsapp/vendor-support-knowledge.ts',
  RIYA_KNOWLEDGE_CLI,
  RIYA_KNOWLEDGE_CONTRACT,
  RIYA_KNOWLEDGE_RUNNER,
  RIYA_KNOWLEDGE_STATE,
  RIYA_WORKER_CONFIG,
]);
const RIYA_RELEASE_OPENAI_FILES: readonly string[] = Object.freeze([
  RIYA_KNOWLEDGE_CLI,
  RIYA_KNOWLEDGE_CONTRACT,
  RIYA_KNOWLEDGE_RUNNER,
  RIYA_MODEL_CLI,
  RIYA_MODEL_EVALUATION,
  RIYA_MODEL_SEAL,
  RIYA_WORKER_CONFIG,
]);
const RIYA_RELEASE_FS_PRIMITIVES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  // Explicit publication command: bounded inputs, held-worker sentinel, schema checksum and receipts.
  [RIYA_KNOWLEDGE_CLI]: [
    'closeSync',
    'lstatSync',
    'mkdirSync',
    'openSync',
    'readFileSync',
    'writeFileSync',
  ],
  // Explicit evaluation/seal commands: bounded inputs and exclusive-create private evidence outputs.
  // The comparison operator also checks canonical file identity using metadata only;
  // no additional secret reader or serving-path filesystem access is authorized.
  [RIYA_MODEL_CLI]: [
    'existsSync',
    'mkdirSync',
    'readFileSync',
    'realpathSync',
    'statSync',
    'writeFileSync',
  ],
  // Offline candidate generation only; no install, pool, provider or active-pointer authority.
  [RIYA_WORKER_CONFIG]: ['mkdirSync', 'readFileSync', 'writeFileSync'],
});
const isRiyaReleaseFile = (file: string, only: readonly string[] = RIYA_RELEASE_FILES): boolean =>
  only.some((one) => normalise(file).endsWith(`/${one}`));

const JF7_BIN = 'src/bin/run-quickfurno-whatsapp-production-worker.ts';
const JF7_CONFIG = 'src/quickfurno-whatsapp/production-worker-config.ts';
const JF7_KILL_SWITCH = 'src/quickfurno-whatsapp/production-kill-switch.ts';
const JF7_NETWORK = 'src/quickfurno-whatsapp/production-network.ts';
const JF7_WORKER = 'src/quickfurno-whatsapp/production-worker.ts';
const JF7_OBSERVATION = 'src/quickfurno-whatsapp/production-observation.ts';
const AGENT_FLOW_TRACE_OBSERVATION = 'src/quickfurno-whatsapp/agent-flow-trace-observation.ts';
const JF7_FILES: readonly string[] = Object.freeze([
  JF7_BIN,
  JF7_CONFIG,
  JF7_KILL_SWITCH,
  JF7_NETWORK,
  JF7_WORKER,
  JF7_OBSERVATION,
]);
const isJf7File = (f: string, only: readonly string[] = JF7_FILES): boolean =>
  only.some((one) => normalise(f).endsWith(`/${one}`));

const AAROHI_PHASE2_BIN = 'src/bin/run-aarohi-phase2-worker.ts';
const AAROHI_PHASE2_CONFIG = 'src/aarohi-phase2/config.ts';
const AAROHI_PHASE2_CORE_CLIENT = 'src/aarohi-phase2/core-client.ts';
const AAROHI_PHASE2_DISCOVERY_HTTP = 'src/aarohi-phase2/http-json-provider.ts';
const AAROHI_PHASE2_SOCIAL_HTTP = 'src/aarohi-phase2/http-json-social-provider.ts';
const AAROHI_PHASE2_NETWORK = 'src/aarohi-phase2/network.ts';
const isAarohiPhase2File = (f: string, one: string): boolean => normalise(f).endsWith(`/${one}`);

/**
 * The files permitted to touch `process` at all, and the exact member each may touch.
 *
 * `process.env` is never in this table: no file in `apps/api` may read the environment (ADR-0064 §7,
 * ADR-0065 §12), asserted separately and unconditionally below.
 */
const PROCESS_ALLOWLIST: Readonly<Record<string, readonly string[]>> = Object.freeze({
  // The credential reader asks the platform whether POSIX mode bits are meaningful. Nothing else.
  'src/secrets/credential-file-reader.ts': ['process.platform'],
  // The two bin entries are the ONLY modules that read argv or set an exit code.
  'src/bin/run-shadow-once.ts': ['process.exitCode', 'process.argv'],
  'src/bin/generate-shadow-evidence.ts': ['process.exitCode', 'process.argv'],
  // The default IO factories are the ONLY modules that touch a stream, and only for WRITING.
  'src/cli/run-shadow-once.ts': ['process.stdout'],
  'src/cli/generate-shadow-evidence.ts': ['process.stdout', 'process.stderr'],
  // JF-5B-R1 (ADR-0152). The certification bin reads argv and sets an exit code, exactly as the two
  // shadow bins do; its composition writes the operator's lines and reads the ONE typed confirmation.
  // `process.stdin` appears here and in no other file in this application -- see the stream lock below,
  // which explains why a live certification is the one operation that must read a terminal.
  'src/bin/run-jf5b-live-certification.ts': ['process.exitCode', 'process.argv'],
  'src/composition/jf5b-live-composition.ts': ['process.stdout', 'process.stderr', 'process.stdin'],
  [OPENAI_LAUNCH_SMOKE_BIN]: [
    'process.argv',
    'process.stdout',
    'process.stderr',
    'process.exitCode',
  ],
  // Four explicit release bins: no environment, input stream, signal handlers or process spawning.
  'src/bin/run-anisha-knowledge.ts': [
    'process.argv',
    'process.stdout',
    'process.stderr',
    'process.exitCode',
  ],
  'src/bin/run-riya-knowledge.ts': [
    'process.argv',
    'process.stdout',
    'process.stderr',
    'process.exitCode',
  ],
  'src/bin/run-riya-model-evaluate.ts': [
    'process.argv',
    'process.stdout',
    'process.stderr',
    'process.exitCode',
  ],
  'src/bin/run-riya-model-seal.ts': [
    'process.argv',
    'process.stdout',
    'process.stderr',
    'process.exitCode',
  ],
  'src/bin/run-riya-worker-config.ts': [
    'process.argv',
    'process.stdout',
    'process.stderr',
    'process.exitCode',
  ],
  // JF-7 production worker process boundary. It reads only argv, writes fixed status lines, and owns
  // signal registration/removal plus the exit code. It never reads environment variables.
  [JF7_BIN]: [
    'process.argv',
    'process.stdout',
    'process.stderr',
    'process.once',
    'process.removeListener',
    'process.exitCode',
    'process.exit',
  ],
  // Aarohi Phase 2 has one reviewed process boundary. It reads only argv, writes fixed status
  // lines, owns signal registration/removal and the exit code, and never reads process.env.
  [AAROHI_PHASE2_BIN]: [
    'process.argv',
    'process.stdout',
    'process.stderr',
    'process.once',
    'process.removeListener',
    'process.exitCode',
  ],
});

/** THE one file permitted to arm a timer: the single hard run deadline (ADR-0065 §11). */
const DESIGNATED_TIMER_MODULE = 'src/shadow/create-controlled-shadow-runner.ts';

/**
 * THE one PRODUCTION file permitted to reach a database (QFJ-P08-B3, ADR-0078).
 *
 * QFJ-P08-B2 made a human takeover durable; nothing composed it, so on merged `main` the only
 * authoritative state a real runtime could receive was an in-process fake. This module is that seam.
 * It is named here, singular, so "apps/api can talk to PostgreSQL" stays a decision about one file
 * rather than a property the application quietly acquired.
 */
const DESIGNATED_DATABASE_MODULE = 'src/runtime/durable-jarvis-runtime.ts';
const JF6_RIYA_SERVICE_COMPOSITION_MODULE =
  'src/jf6-private-process/create-riya-service-boundary.ts';
const KNOWLEDGE_FRESHNESS_COMPOSITION_MODULE =
  'src/knowledge-freshness/create-knowledge-freshness-coordinator.ts';
const isDesignatedDatabaseModule = (f: string): boolean =>
  normalise(f).endsWith(`/${DESIGNATED_DATABASE_MODULE}`);
const isJf6RiyaServiceComposition = (f: string): boolean =>
  normalise(f).endsWith(`/${JF6_RIYA_SERVICE_COMPOSITION_MODULE}`);

/**
 * The one production file permitted to NAME the durable approval queue (QFJ-P08, ADR-0082).
 *
 * Deliberately a separate list from the one above, and deliberately a weaker permission. The
 * operator boundary never REACHES a database: the queue arrives already built, and this module
 * imports it as a TYPE, which the compiler erases. What it may do is say the word — and the scan
 * below still holds it to every rule the designated database module is held to, plus one more:
 * the import must be `import type`.
 */
const DESIGNATED_QUEUE_TYPE_MODULE = 'src/runtime/approval-operator-service.ts';
const isDesignatedQueueTypeModule = (f: string): boolean =>
  normalise(f).endsWith(`/${DESIGNATED_QUEUE_TYPE_MODULE}`);

/**
 * THE one file permitted to read the environment, and it is TEST-ONLY (QFJ-P08-B3, ADR-0078).
 *
 * The durable composition tests need a real PostgreSQL, which needs a connection string, which has
 * to come from somewhere. It is confined to a single harness that `tsconfig.build.json` excludes
 * from the emitting build, exactly as `@qf-jarvis/postgres-conversation-state` confines its own.
 *
 * PRODUCTION source still reads NOTHING — that rule is unchanged and asserted unconditionally below.
 */
const DESIGNATED_TEST_ENV_MODULE = 'src/tests/durable-database-harness.ts';

function allowlistFor(file: string): readonly string[] {
  const key = Object.keys(PROCESS_ALLOWLIST).find((k) => normalise(file).endsWith(`/${k}`));
  return key === undefined ? [] : (PROCESS_ALLOWLIST[key] ?? []);
}

/**
 * Strip documentation so a containment scan reads CODE.
 *
 * Block comments and whole-line `//` comments go; a trailing comment stays, so nothing on a code line
 * can hide behind one.
 */
function codeOnly(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
}

describe('(67) the process boundary reads no environment', () => {
  it('no PRODUCTION file in apps/api touches process.env', () => {
    for (const file of productionFiles()) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/process\s*\.\s*env/);
    }
  });

  it('exactly one TEST-ONLY module reads the environment, and only DATABASE_URL', () => {
    const readers = allFiles().filter((file) =>
      /process\s*\.\s*env/.test(readFileSync(file, 'utf8')),
    );
    expect(readers.map((f) => normalise(f).split('/apps/api/')[1] ?? '')).toEqual([
      DESIGNATED_TEST_ENV_MODULE,
    ]);

    // Exactly one read, of exactly one variable. Not a general environment reader.
    const harness = readFileSync(readers[0] ?? '', 'utf8');
    expect(harness.match(/process\s*\.\s*env\s*\[[^\]]*\]/g)).toEqual([
      "process.env['DATABASE_URL']",
    ]);
    expect(harness).not.toMatch(/process\s*\.\s*env\s*\./);

    // And it cannot reach dist: the emitting build excludes the whole test tree.
    expect(readFileSync(join(APP_DIR, 'tsconfig.build.json'), 'utf8')).toContain(
      '"exclude": ["src/tests/**"]',
    );
  });

  it('every `process` access is on the allowlist, and only in its designated file', () => {
    const seen = new Set<string>();
    for (const file of productionFiles()) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      const allowed = allowlistFor(file);
      for (const raw of code.match(/(?<![A-Za-z0-9_/-])process\s*\.\s*[A-Za-z]+/g) ?? []) {
        const use = raw.replace(/\s/g, '');
        expect(allowed).toContain(use);
        seen.add(`${normalise(file).split('/src/')[1] ?? ''}:${use}`);
      }
    }
    // Every entry in the allowlist is actually used: a stale permission cannot linger unnoticed.
    const declared = Object.entries(PROCESS_ALLOWLIST).flatMap(([f, uses]) =>
      uses.map((u) => `${f.replace('src/', '')}:${u}`),
    );
    expect([...seen].sort()).toEqual([...declared].sort());
  });

  it('exactly ONE file reads a stream, and only to read a typed confirmation', () => {
    // NARROWED, not relaxed (JF-5B-R1, ADR-0152).
    //
    // The rule was "no file reads stdin", and it held for as long as this application had no operation
    // that a person had to authorise in the moment. The JF-5B live certification is that operation: it
    // spends real money against real providers, and its second gate is a phrase typed at a real
    // terminal. A gate that could be satisfied by a flag, a file or an environment variable is not a
    // second gate at all -- it is the first one wearing a different hat.
    //
    // So exactly one file may read a stream, it is named here, and what it reads is a PHRASE rather
    // than a secret: echo stays ON, because hiding it would make a deliberate acknowledgement look
    // like a password prompt. The credential ingress is a different seam entirely, and it stays inside
    // the governed masked-TTY primitive in `packages/groq-staging-smoke`.
    for (const file of allFiles()) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      if (isJf5bFile(file, [JF5B_COMPOSITION])) {
        // One import and one call, and the interface is closed on every path.
        expect(code.match(/createInterface\s*\(/g), file).toHaveLength(1);
        expect(code, file).toContain('rl.close()');
        // Still no raw mode: this is a line read, not a keystroke capture.
        expect(code, file).not.toMatch(/setRawMode/);
        continue;
      }
      expect(code, file).not.toMatch(/process\s*\.\s*stdin/);
      expect(code, file).not.toMatch(/\bprompt\s*\(|setRawMode|createInterface/);
    }
  });
});

describe('(68) node:fs is confined to one designated adapter', () => {
  it('only the designated adapters and the certification boundary import a filesystem module', () => {
    for (const file of productionFiles()) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      if (isDesignatedAdapter(file)) {
        expect(code).toMatch(/from 'node:fs\/promises'/);
        continue;
      }
      // The certification operator writes its run artifacts and reads the repository's own facts. Both
      // are synchronous and both are offline; neither is on any serving path.
      if (isJf5bFile(file, [JF5B_COMPOSITION, JF5B_REPOSITORY_FACTS])) {
        expect(code, file).toMatch(/from 'node:fs'/);
        continue;
      }
      if (isJf7File(file, [JF7_CONFIG])) {
        expect(code, file).toMatch(
          /import \{ closeSync, constants, fstatSync, openSync, readFileSync \} from 'node:fs'/,
        );
        expect(code, file).not.toMatch(
          /writeFile|appendFile|createWriteStream|unlinkSync|chmodSync/,
        );
        continue;
      }
      if (isJf7File(file, [JF7_KILL_SWITCH])) {
        expect(code, file).toMatch(/import \{ statSync \} from 'node:fs'/);
        continue;
      }
      if (isJf7File(file, [JF7_OBSERVATION])) {
        expect(code, file).toMatch(
          /import \{ mkdir, rename, writeFile \} from 'node:fs\/promises'/,
        );
        // Reviewed content-free worker observation writer; it has no credential-reading primitive.
        expect(code, file).not.toMatch(/readFile|open\(|createReadStream/);
        continue;
      }
      if (normalise(file).endsWith(`/${AGENT_FLOW_TRACE_OBSERVATION}`)) {
        expect(code, file).toMatch(
          /import \{ mkdir, readFile, rename, writeFile \} from 'node:fs\/promises'/,
        );
        // Phase 2 trace persistence may hydrate only its own strict content-free snapshot. It holds
        // no secret, provider, network, database or business-authority surface.
        expect(code, file).not.toMatch(
          /credential|secret|provider|fetch\s*\(|postgres|process\.env/i,
        );
        continue;
      }
      if (normalise(file).endsWith(`/${OPENAI_LAUNCH_SMOKE_CLI}`)) {
        expect(code, file).toMatch(/import \{ mkdirSync, writeFileSync \} from 'node:fs'/);
        continue;
      }
      const releaseFs = Object.entries(RIYA_RELEASE_FS_PRIMITIVES).find(([one]) =>
        normalise(file).endsWith(`/${one}`),
      );
      if (releaseFs !== undefined) {
        const fsImports = [...code.matchAll(/import\s*\{([^}]+)\}\s*from ['"]node:fs['"]/g)];
        expect(fsImports, file).toHaveLength(1);
        expect(
          fsImports[0]?.[1]
            ?.split(',')
            .map((name) => name.trim())
            .filter(Boolean)
            .sort(),
          file,
        ).toEqual([...releaseFs[1]].sort());
        expect(code, file).not.toMatch(
          /node:fs\/promises|appendFile|unlink|\brm\s*\(|rmdir|rename|chmod|chown|copyFile|createWriteStream|truncate/,
        );
        continue;
      }
      if (isAarohiPhase2File(file, AAROHI_PHASE2_CONFIG)) {
        expect(code, file).toMatch(/from 'node:fs'/);
        for (const primitive of [
          'lstatSync',
          'openSync',
          'fstatSync',
          'readFileSync',
          'closeSync',
        ]) {
          expect(code, file).toContain(primitive);
        }
        expect(code, file).not.toMatch(
          /writeFile|appendFile|unlink|rm\(|rmdir|mkdir|rename|chmod|chown|copyFile|createWriteStream|truncate/,
        );
        continue;
      }
      expect(code).not.toMatch(/from ['"]node:fs(\/promises)?['"]/);
    }
  });

  it('the designated adapters exist and are exactly the two declared files', () => {
    expect(productionFiles().filter(isDesignatedAdapter)).toHaveLength(
      DESIGNATED_FS_ADAPTERS.length,
    );
    expect(DESIGNATED_FS_ADAPTERS).toHaveLength(2);
  });

  it('neither adapter writes, deletes or changes a file', () => {
    for (const adapter of productionFiles().filter(isDesignatedAdapter)) {
      const code = codeOnly(readFileSync(adapter, 'utf8'));
      // Read-only by construction: `open` in the default 'r' mode, `lstat`, and nothing else.
      expect(code).toMatch(/import \{ open, lstat \} from 'node:fs\/promises'/);
      for (const mutation of [
        'writeFile',
        'appendFile',
        'unlink',
        'rm(',
        'rmdir',
        'mkdir',
        'rename',
        'chmod',
        'chown',
        'copyFile',
        'createWriteStream',
        'truncate',
      ]) {
        expect(code).not.toContain(mutation);
      }
    }
  });
});

describe('(69, 70) no network, shell, terminal, store, logger, timer or watcher', () => {
  const FORBIDDEN_MODULES =
    /from ['"]node:(net|http|https|dns|tls|dgram|child_process|readline|repl|worker_threads|cluster)['"]/;

  /**
   * The ONE production directory permitted to import `node:http`.
   *
   * ADR-0097's private Riya web ingress is a PROCESS boundary: speaking HTTP and verifying an
   * Ed25519 signature are exactly what it exists to do, and pushing either into a workspace package
   * would make a reusable library environment-dependent. The exception is narrow and stays narrow:
   * the ingress may name `node:http` and `node:crypto`; every other production file in this app may
   * not, and the ingress still may not `fetch`, `exec` or `spawn` -- all asserted below. It also
   * still starts nothing: `private-riya-web-ingress-containment.test.ts` proves no `listen`, no
   * `createServer` and no environment read anywhere in it.
   */
  const INGRESS_DIR = 'src/private-riya-web-ingress/';
  const isIngress = (file: string): boolean => normalise(file).includes(INGRESS_DIR);
  const JF6_PRIVATE_PROCESS = 'src/jf6-private-process/create-private-process.ts';
  const isJf6PrivateProcess = (file: string): boolean =>
    normalise(file).endsWith(`/${JF6_PRIVATE_PROCESS}`);

  it('production source imports no network, shell or terminal module', () => {
    for (const file of productionFiles()) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      if (isIngress(file)) {
        expect(code, file).not.toMatch(
          /from ['"]node:(net|https|dns|tls|dgram|child_process|readline|repl|worker_threads|cluster)['"]/,
        );
      } else if (isJf6PrivateProcess(file)) {
        expect(code, file).toMatch(/from 'node:http'/);
        expect(code, file).not.toMatch(
          /from ['"]node:(net|https|dns|tls|dgram|child_process|readline|repl|worker_threads|cluster)['"]/,
        );
      } else if (isJf5bFile(file, [JF5B_REPOSITORY_FACTS])) {
        // `node:child_process` for `git`, and nothing else from the forbidden set. No network module,
        // no terminal module, no worker and no cluster.
        expect(code, file).not.toMatch(
          /from ['"]node:(net|http|https|dns|tls|dgram|readline|repl|worker_threads|cluster)['"]/,
        );
      } else if (isJf5bFile(file, [JF5B_COMPOSITION])) {
        // `node:readline/promises` for the ONE typed confirmation, and nothing else. No child process,
        // no socket module: the single bounded GET uses the platform `fetch`, which the next
        // assertion counts.
        expect(code, file).not.toMatch(
          /from ['"]node:(net|http|https|dns|tls|dgram|child_process|repl|worker_threads|cluster)['"]/,
        );
      } else {
        expect(code, file).not.toMatch(FORBIDDEN_MODULES);
      }
      // The one live HTTP call a SHADOW run makes is issued by the gateway's Groq transport inside
      // `packages/model-gateway`. `apps/api` supplies the credential and the composition; it never
      // opens a socket itself.
      //
      // SCALE-P11 replaces JF-7's two direct fetch calls with the shared reviewed bounded
      // transport. apps/api still opens no socket itself: the network seam only aliases
      // boundedNodeHttpPost from the authority-neutral cross-system contract package.
      if (isJf7File(file, [JF7_NETWORK])) {
        expect(code, file).not.toMatch(/\bfetch\s*\(/);
        expect(code, file).toContain('@qf-jarvis/cross-system-scale-contract');
        expect(code, file).toContain('boundedNodeHttpPost');
      } else if (isAarohiPhase2File(file, AAROHI_PHASE2_NETWORK)) {
        expect(code.match(/\bfetch\s*\(/g), file).toHaveLength(1);
      } else {
        expect(code, file).not.toMatch(/\bfetch\s*\(/);
      }
      if (isJf5bFile(file, [JF5B_REPOSITORY_FACTS])) {
        // `execFileSync` only: an argument vector, never a shell string, so nothing is interpreted.
        expect(code, file).not.toMatch(/\bexecSync\s*\(|\bspawn\w*\s*\(/);
        expect(code, file).toContain('execFileSync');
      } else {
        expect(code, file).not.toMatch(
          /\b(?:exec|execSync|execFile|execFileSync|spawn|spawnSync|fork)\s*\(/,
        );
      }
    }
  });

  it('production source contains no clipboard, keychain, cloud-secret or Docker access', () => {
    for (const file of productionFiles()) {
      const code = codeOnly(readFileSync(file, 'utf8')).toLowerCase();
      for (const forbidden of [
        'clipboard',
        'keychain',
        'keytar',
        'secretsmanager',
        'keyvault',
        'secretmanager',
        'dotenv',
        'vault',
        'dockerode',
        // Supabase is the DEPLOYMENT target and is never named in source, B3 included.
        'supabase',
        'groq-sdk',
        'openai',
      ]) {
        // The certification runner PINS one exact Groq model id, and that id is namespaced
        // `openai/gpt-oss-20b`. The rule this list enforces is "no vendor SDK, no vendor client" --
        // naming the exact model a certification run measured is the opposite of that failure, and a
        // floating alias would be the real one. The narrow exception is the model-id constant.
        if (
          forbidden === 'openai' &&
          isJf7File(file, [JF7_WORKER]) &&
          code.includes('@qf-jarvis/openai-compatible-embedding-adapter')
        ) {
          // ADR-0159: production RAG uses our provider-neutral OpenAI-compatible embeddings protocol
          // adapter. This exception authorizes only that exact workspace package name; the serving
          // boundary still may not import the OpenAI SDK/client or name any OpenAI credential.
          expect(code, file).not.toContain("from 'openai'");
          expect(code, file).not.toContain('openai.com');
          continue;
        }
        if (forbidden === 'openai' && isJf5bFile(file, [JF5B_RUNNER_IMPL])) {
          // CANDIDATE UPDATED, rule unchanged (JF-5B-R10). The rule is "a model id may be hard-coded in
          // exactly one JF-5B constant and nowhere else", and that is untouched. What changed is WHICH
          // model JF-5B certifies: run-12 proved `openai/gpt-oss-20b` cannot hold Riya's schema under
          // strict constrained generation, and `openai/gpt-oss-120b` is already permitted on the same
          // project at the same limits. One constant, one model, still pinned and never floating.
          expect(code, file).toContain("jf5b_groq_model_id = 'openai/gpt-oss-120b'");
          // Still no SDK and no client: the id is a string, and the transport stays in the gateway.
          expect(code, file).not.toContain("from 'openai");
          continue;
        }
        if (forbidden === 'openai' && normalise(file).endsWith(`/${OPENAI_CREDENTIAL_BINDING}`)) {
          expect(code, file).not.toContain("from 'openai'");
          expect(code, file).not.toContain('openai.com');
          continue;
        }
        if (
          forbidden === 'openai' &&
          normalise(file).endsWith(`/${OPENAI_PRODUCTION_SEAL_BINDING}`)
        ) {
          // Pure artifact verification only: no provider construction, credential seam, network, SDK,
          // filesystem, or transport is permitted here.
          expect(code, file).not.toContain("from 'openai'");
          expect(code, file).not.toContain('openai.com');
          expect(code, file).not.toMatch(
            /credentialResolver|fetch\(|transport|new OpenAIModelProvider/,
          );
          continue;
        }
        if (
          forbidden === 'openai' &&
          normalise(file).endsWith('/src/aarohi-phase2/inbound-v2-seal.ts')
        ) {
          // WO-A4: pure artifact verifier pins the exact existing two model identities.
          // The separate inbound planner uses only an injected gateway; no SDK,
          // credential resolution, model invocation, network or filesystem in this verifier.
          expect(code, file).not.toMatch(/from ['"]openai(?:\/[^'"]*)?['"]|openai\.com/);
          expect(code, file).not.toMatch(
            /credentialresolver|fetch\(|transport|new\s+openaimodelprovider|validatemodelrequest|\.invoke\(|node:fs|process\.env/,
          );
          continue;
        }
        if (
          forbidden === 'openai' &&
          normalise(file).endsWith('/src/observability/release-check.ts')
        ) {
          // WO-9: pure offline artifact verification against existing sealed model identities.
          expect(code, file).not.toMatch(/from ['"]openai(?:\/[^'"]*)?['"]|openai\.com/);
          expect(code, file).not.toMatch(
            /credentialresolver|fetch\(|transport|new\s+openaimodelprovider|validatemodelrequest|\.invoke\(|node:fs|process\.env|child_process/,
          );
          continue;
        }
        if (forbidden === 'openai' && isJf7File(file, [JF7_CONFIG])) {
          // The config parser may name the selected provider and governed artifact paths. It does not
          // construct a provider, resolve the OpenAI credential, or own network transport.
          expect(code, file).not.toContain("from 'openai'");
          expect(code, file).not.toContain('openai.com');
          expect(code, file).not.toMatch(
            /OpenAIModelProvider|createFetchOpenAITransport|credentialResolver/,
          );
          continue;
        }
        if (forbidden === 'openai' && isOpenAILaunchFile(file)) {
          // The two offline OpenAI launch operators are allowed to name the provider and its governed
          // artifact paths, but still cannot import the vendor SDK/client or shell out.
          expect(code, file).not.toContain("from 'openai'");
          expect(code, file).not.toContain('openai.com');
          expect(code, file).not.toMatch(/child_process|exec\(|spawn\(/);
          continue;
        }
        if (forbidden === 'openai' && isRiyaReleaseFile(file, RIYA_RELEASE_OPENAI_FILES)) {
          // Only the two operator composition roots construct approved workspace transports.
          // The other modules name artifact schemas, the pure seal binder or a fixed endpoint.
          expect(code, file).not.toMatch(/from ['"]openai(?:\/[^'"]*)?['"]/);
          if (isRiyaReleaseFile(file, [RIYA_KNOWLEDGE_CONTRACT, RIYA_WORKER_CONFIG])) {
            expect(code.match(/https:\/\/api\.openai\.com\/v1\/embeddings/g), file).toHaveLength(1);
            expect(code.replace('https://api.openai.com/v1/embeddings', ''), file).not.toContain(
              'openai.com',
            );
          } else {
            expect(code, file).not.toContain('openai.com');
          }
          if (!isRiyaReleaseFile(file, [RIYA_MODEL_CLI, RIYA_KNOWLEDGE_CLI])) {
            expect(code, file).not.toMatch(
              /new\s+openaimodelprovider|createfetchopenaitransport\s*\(|createfileopenaicredentialbinding\s*\(|createopenaicompatibleembeddingport\s*\(/,
            );
          }
          continue;
        }
        expect(code, `${file}: ${forbidden}`).not.toContain(forbidden);
      }
      // Serving database permissions remain unchanged. The separate owner-v1 operator inventory
      // adds one bounded publication pool and one read-only schema/release snapshot, never a driver
      // import or migration executor. Each capability is constrained by exact filename below.
      if (
        !isDesignatedDatabaseModule(file) &&
        !isJf6RiyaServiceComposition(file) &&
        normalise(file).split('/apps/api/')[1] !== KNOWLEDGE_FRESHNESS_COMPOSITION_MODULE &&
        !isDesignatedQueueTypeModule(file) &&
        !isJf7File(file, [JF7_CONFIG, JF7_WORKER]) &&
        !isRiyaReleaseFile(file, RIYA_RELEASE_DATABASE_FILES)
      ) {
        expect(code, file).not.toContain('postgres');
      }
    }
  });

  it('only the exact serving and release-operator modules name a database', () => {
    const touching = productionFiles().filter((file) => {
      const code = codeOnly(readFileSync(file, 'utf8')).toLowerCase();
      return (
        code.includes('postgres') ||
        code.includes('event-backbone') ||
        code.includes('conversation-state')
      );
    });
    // An EXACT set, not a superset. JF-7 adds one bounded database-config parser and one worker
    // composition that creates a pool through event-backbone. No other app module gains persistence.
    expect(touching.map((f) => normalise(f).split('/apps/api/')[1] ?? '').sort()).toEqual(
      [
        DESIGNATED_DATABASE_MODULE,
        JF6_RIYA_SERVICE_COMPOSITION_MODULE,
        KNOWLEDGE_FRESHNESS_COMPOSITION_MODULE,
        DESIGNATED_QUEUE_TYPE_MODULE,
        JF7_CONFIG,
        JF7_WORKER,
        ...RIYA_RELEASE_DATABASE_FILES,
      ].sort(),
    );

    // All connections use public workspace APIs: no driver, raw Pool constructor or HTTP server.
    // Serving modules still contain no SQL or migration logic. The publication operator's one
    // read-only snapshot is isolated below; its writer is the existing reviewed knowledge adapter.
    for (const file of touching) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      const label = normalise(file).split('/apps/api/')[1] ?? '';
      expect(code, label).not.toMatch(/from ['"]pg['"]/);
      expect(code, label).not.toMatch(/\bnew\s+Pool\b/);
      if (isRiyaReleaseFile(file, [RIYA_KNOWLEDGE_STATE])) {
        // The one operator snapshot reader receives an injected pool and cannot write.
        // INSERT/UPDATE strings occur only as privilege names inside a SELECT audit.
        expect(code, label).toContain('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        expect(code, label).toContain("client.query('COMMIT')");
        expect(code, label).toContain("client.query('ROLLBACK')");
        expect(code, label).toContain('client.release()');
        expect(code, label).not.toMatch(
          /\b(?:INSERT\s+INTO|UPDATE\s+[\w."]+\s+SET|DELETE\s+FROM|CREATE\s+(?:TABLE|SCHEMA|ROLE|EXTENSION)|ALTER\s+(?:TABLE|SCHEMA|ROLE|DATABASE)|DROP\s+|TRUNCATE\s+|GRANT\s+|REVOKE\s+|COPY\s+|SET\s+(?:ROLE|SESSION))/i,
        );
        expect(code, label).toMatch(
          /import type \{ DatabasePool \} from '@qf-jarvis\/event-backbone'/,
        );
        expect(code, label).not.toMatch(/createDatabasePool|createDatabaseConfig|connectionString/);
      } else {
        expect(code, label).not.toMatch(
          /\b(SELECT|INSERT|UPDATE|DELETE|CREATE TABLE|ALTER TABLE)\b/,
        );
        expect(code, label).not.toMatch(/\.query\s*(?:<[^;]*?>)?\s*\(|\.connect\s*\(/);
      }
      if (
        !isRiyaReleaseFile(file, [
          RIYA_KNOWLEDGE_CLI,
          RIYA_KNOWLEDGE_CONTRACT,
          RIYA_KNOWLEDGE_STATE,
        ])
      ) {
        expect(code, label).not.toMatch(/migrat/i);
      } else {
        // Naming and hashing the already-installed schema is permitted; applying one is not.
        expect(code, label).not.toMatch(/\b(?:run|apply|execute)Migration\w*\s*\(/i);
      }
      if (
        !isJf7File(file, [JF7_CONFIG]) &&
        !isRiyaReleaseFile(file, [RIYA_KNOWLEDGE_CLI, RIYA_KNOWLEDGE_CONTRACT])
      ) {
        expect(code, label).not.toMatch(/connectionString/);
      }
      expect(code, label).not.toMatch(/createServer|express|fastify/i);
    }
    const jf7Config = touching.find((file) => isJf7File(file, [JF7_CONFIG])) ?? '';
    expect(codeOnly(readFileSync(jf7Config, 'utf8'))).toContain('createDatabaseConfig');
    expect(codeOnly(readFileSync(jf7Config, 'utf8'))).not.toContain('createDatabasePool');

    const poolCreators = touching.filter((file) =>
      codeOnly(readFileSync(file, 'utf8')).includes('createDatabasePool'),
    );
    expect(poolCreators.map((f) => normalise(f).split('/apps/api/')[1] ?? '').sort()).toEqual(
      [DESIGNATED_DATABASE_MODULE, JF7_WORKER, RIYA_KNOWLEDGE_CLI].sort(),
    );

    // And the operator boundary names the queue as a TYPE ONLY -- erased at compile time, so it
    // holds no reference to the adapter at runtime and receives one already built.
    const operator = touching.find(isDesignatedQueueTypeModule) ?? '';
    const operatorCode = codeOnly(readFileSync(operator, 'utf8'));
    expect(operatorCode).toMatch(
      /import type \{[\s\S]*?\} from '@qf-jarvis\/postgres-approval-queue';/,
    );
    expect(operatorCode).not.toMatch(
      /^import \{[^}]*\} from '@qf-jarvis\/postgres-approval-queue'/m,
    );
    // It composes; it does not configure. Nothing here builds a pool or reads a database setting.
    expect(operatorCode).not.toMatch(/createDatabasePool|createDatabaseConfig|DATABASE_URL/);
  });

  it('production source creates no watcher or polling loop, and logs nothing', () => {
    for (const file of productionFiles()) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      expect(code).not.toMatch(/setInterval|setImmediate/);
      expect(code).not.toMatch(/watchFile|fs\.watch|\bwatch\s*\(/);
      expect(code).not.toMatch(/console\s*\./);
      // No logging library is imported, and no error is serialised for output.
      expect(code).not.toMatch(/from ['"](pino|winston|bunyan|debug|log4js)['"]/);
    }
  });

  it('only reviewed modules arm timers, and every arm has its clear', () => {
    // The certification composition (JF-5B-R1, ADR-0152) owns its bounded discovery deadline and
    // evaluation-only pacing delay. JF-6 retains one abort deadline in the injected Core availability
    // reader. SCALE-P11 removes the former quickfurno-http local timer entirely: its absolute deadline
    // and cancellation now belong to the shared cross-system bulkhead. The RULE remains unchanged --
    // every remaining timer arm is one-shot, paired with a clear, and never self-reschedules.
    const ARMS_BY_FILE: Readonly<Record<string, number>> = Object.freeze({
      [DESIGNATED_TIMER_MODULE]: 1,
      [JF5B_COMPOSITION]: 1,
      'src/jf6-private-process/create-core-service-availability-reader.ts': 1,
      // Signed media content reads use the same one-shot abort deadline. The reader receives
      // bounded QuickFurno-owned bytes only; it has no retry loop, provider credential or URL.
      'src/quickfurno-whatsapp/media-content-http.ts': 1,
      // ADR-0170: the parallel scheduler owns one abortable idle-poll delay. It does not repeat via
      // setInterval or self-reschedule; every arm is cleared on abort before the promise resolves.
      'src/quickfurno-whatsapp/parallel-turn-scheduler.ts': 1,
      // AOS marketplace intelligence owns one reviewed abortable cadence delay. The loop is SHADOW-only,
      // arms only after a completed cycle, clears on abort, and grants no execution or business authority.
      'src/quickfurno-whatsapp/production-worker.ts': 1,
      // Signed public catalogue poller: one explicit abortable one-shot cadence, OFF by default.
      // No repeating timer, provider invocation, release activation or serving startup edge.
      'src/knowledge-freshness/core-knowledge-catalogue-service.ts': 1,
      // Single bounded fatal cleanup deadline; callback is only process exit, never work/retry.
      'src/quickfurno-whatsapp/production-worker-failure.ts': 1,
      // Offline OpenAI launch smoke owns one hard provider-call deadline and clears it in finally.
      [OPENAI_LAUNCH_SMOKE_CLI]: 1,
      // Owner-v1 evaluation operator: one provider-call deadline, always cleared in finally.
      [RIYA_MODEL_CLI]: 1,
      // Aarohi Phase 2: one abortable Core call, one discovery provider call, one social provider
      // call, and one abortable worker idle delay. Every timer is one-shot and cleared exactly once.
      [AAROHI_PHASE2_CORE_CLIENT]: 1,
      [AAROHI_PHASE2_DISCOVERY_HTTP]: 1,
      [AAROHI_PHASE2_SOCIAL_HTTP]: 1,
      [AAROHI_PHASE2_BIN]: 1,
    });
    const timerFiles = productionFiles().filter((file) =>
      codeOnly(readFileSync(file, 'utf8')).includes('setTimeout'),
    );
    expect(timerFiles.map((f) => normalise(f).split('/apps/api/')[1] ?? '').sort()).toEqual(
      Object.keys(ARMS_BY_FILE).sort(),
    );
    for (const file of timerFiles) {
      const expected = ARMS_BY_FILE[normalise(file).split('/apps/api/')[1] ?? ''] ?? 0;
      const code = codeOnly(readFileSync(file, 'utf8'));
      // Each arm released, on every path.
      expect(code.match(/setTimeout/g), file).toHaveLength(expected);
      expect(code.match(/clearTimeout/g), file).toHaveLength(expected);
      // Not a repeating or rescheduling timer.
      expect(code, file).not.toMatch(/setInterval|refresh\s*\(\s*\)/);
    }
  });
});

describe('owner-v1 release operators stay outside serving and reusable packages', () => {
  it('keeps the exact operator inventory and import boundary closed', () => {
    const relative = (file: string): string => normalise(file).split('/apps/api/')[1] ?? '';
    const files = productionFiles();
    expect(
      files
        .filter((file) => relative(file).startsWith('src/riya-release/'))
        .map(relative)
        .sort(),
    ).toEqual([...RIYA_RELEASE_FILES].sort());
    expect(
      files
        .filter((file) => isRiyaReleaseFile(file, RIYA_RELEASE_BINS))
        .map(relative)
        .sort(),
    ).toEqual([...RIYA_RELEASE_BINS].sort());

    const packageFiles = readdirSync(join(REPO_ROOT, 'packages'))
      .filter((name) => statSync(join(REPO_ROOT, 'packages', name)).isDirectory())
      .flatMap((name) => {
        const root = join(REPO_ROOT, 'packages', name, 'src');
        return walk(root).filter((file) => !normalise(file).includes('/tests/'));
      });
    for (const file of [...files, ...packageFiles]) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      const imports = [...code.matchAll(/(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)];
      for (const statement of imports) {
        const specifier = statement[1] ?? '';
        if (!specifier.startsWith('.')) continue;
        const target = normalise(join(file, '..', specifier));
        if (!target.includes('/apps/api/src/riya-release/')) continue;
        expect(isRiyaReleaseFile(file, [...RIYA_RELEASE_FILES, ...RIYA_RELEASE_BINS]), file).toBe(
          true,
        );
      }
    }
  });

  it('grants each release module only its reviewed composition capability', () => {
    for (const file of productionFiles().filter((one) => isRiyaReleaseFile(one))) {
      const code = codeOnly(readFileSync(file, 'utf8'));
      if (!isRiyaReleaseFile(file, [RIYA_KNOWLEDGE_CLI])) {
        expect(code, file).not.toMatch(
          /createDatabasePool|createDatabaseConfig|createOpenAICompatibleEmbeddingPort/,
        );
      }
      if (!isRiyaReleaseFile(file, [RIYA_MODEL_CLI])) {
        expect(code, file).not.toMatch(
          /new\s+OpenAIModelProvider|createFetchOpenAITransport|createFileOpenAICredentialBinding/,
        );
      }
      if (!isRiyaReleaseFile(file, [RIYA_KNOWLEDGE_RUNNER])) {
        expect(code, file).not.toMatch(/createPostgresKnowledgeIndexWriter/);
      }
      if (!isRiyaReleaseFile(file, [RIYA_KNOWLEDGE_STATE])) {
        expect(code, file).not.toMatch(/\.query\s*(?:<[^;]*?>)?\s*\(|\.connect\s*\(/);
      }
    }
  });
});

describe('the staging smoke stays out of the production boundary', () => {
  it('exactly ONE file reaches the staging smoke, and the serving boundary still never does', () => {
    // NARROWED, not relaxed (JF-5B-R1, ADR-0152).
    //
    // The rule was "the staging smoke stays out of the production boundary", and the reason was that a
    // SERVING process must not acquire an interactive credential ingress. That reason is untouched:
    // the one file permitted to name this package is the offline certification composition, reachable
    // from one bin and from no route, runtime or startup path.
    //
    // Reuse was the whole point. The alternative was a second connectivity check and a second
    // credential policy living in this application, and two credential policies drift the first time
    // either is corrected.
    const SMOKE_TOKENS = [
      '@qf-jarvis/groq-staging-smoke',
      'createNodeMaskedSecretSource',
      'createMaskedTtyCredentialResolver',
    ];
    const namers: string[] = [];
    for (const file of allFiles()) {
      const text = readFileSync(file, 'utf8');
      if (SMOKE_TOKENS.some((token) => text.includes(token))) {
        namers.push(normalise(file).split('/apps/api/')[1] ?? '');
      }
    }
    // The composition names the package and both primitives; its own spec names neither.
    expect(namers.sort()).toEqual([JF5B_COMPOSITION]);
    const manifest = JSON.parse(readFileSync(join(APP_DIR, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    // S2-E-B promotes the composition to a RUNTIME dependency: the controlled SHADOW runner is
    // production source that composes the real gateway (ADR-0065 §6). `zod` is the schema validator
    // already pinned by nine other workspace packages — no new third-party resolution (ADR-0065 §14).
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual([
      // JF-4 (ADR-0149): the customer orchestration boundary. `@mastra/core` is pinned to the
      // EXACT version already in the repository lock for the JAO operations lane, so this is an
      // application dependency delta and not a new third-party resolution. A spec asserts both
      // manifests carry the same exact version, and `packages/**` remain Mastra-free.
      '@mastra/core',
      // ADR-0153: the shared Action Kernel is the deterministic proposal-submission firewall used by
      // API/Temporal composition. It adds no authority and is a workspace-only dependency.
      '@qf-jarvis/action-kernel',
      // Agent Flow Phase 2: strict content-free observational trace contract only.
      '@qf-jarvis/agent-flow-trace-contract',
      // ADR-0097 adds exactly two, both genuinely used by the private ingress: the conversation
      // SERVICE it delegates to, and `agent-runtime` for the closed `RUNTIME_DATA_CLASSES`
      // vocabulary its classification-policy output is validated against. No web framework, and no
      // new third-party resolution.
      '@qf-jarvis/agent-runtime',
      // QFJ-P08 (ADR-0082): the authenticated operator boundary. `contracts` is a real runtime edge
      // -- the service validates an identifier and two instants with the governed schemas -- while
      // `approval-core-adapter` and `postgres-approval-queue` are named as TYPES ONLY, because both
      // are INJECTED. They are declared as production edges because the emitted declarations
      // reference them, not because a line of either executes here. Still an EXACT set match, and
      // still no new third-party resolution.
      '@qf-jarvis/approval-core-adapter',
      // Client OS: pure read-only next-best-action/context projection; no execution authority.
      '@qf-jarvis/client-intelligence',
      '@qf-jarvis/contracts',
      // JF-5B-R1 (ADR-0152): the offline certification executable, and nothing else, needs these six.
      // Every one is an existing workspace package -- there is no new third-party resolution, and the
      // set is still matched EXACTLY rather than as a superset.
      //
      //   core-decision-adapter        the synthetic certification Core boundary (TYPE only)
      //   core-service-availability-read  builds the synthetic snapshot through Core's OWN parser
      //   groq-staging-smoke           the reused connectivity check and masked-TTY primitive
      //   jarvis-v1-provider-certification-live  the evaluation-only operator library
      //   model-reply-adapter          the gateway invoker and prompt-binding TYPES
      //   riya-prompts                 her three task-class variants, for her dedicated capability
      '@qf-jarvis/core-data-tools',
      '@qf-jarvis/core-decision-adapter',
      // JF-6 prep: the private process composes the signed QuickFurno Core transport through the
      // existing adapter. Workspace-only dependency; no new third-party resolution and no provider.
      '@qf-jarvis/core-decision-http-transport',
      // ADR-0161: the structured Riya application boundary accepts the canonical Core-owned intake
      // port as a TYPE. The business mapping remains injected; this dependency grants no endpoint,
      // credential or Core mutation authority.
      '@qf-jarvis/core-riya-intake',
      '@qf-jarvis/core-service-availability-read',
      '@qf-jarvis/core-tools-v1',
      // SCALE-P11: the shared QuickFurno↔Jarvis transport contract owns only signed metadata,
      // bounded HTTP, deadlines and fail-fast isolation. It contributes no credential source,
      // database access, business state or execution authority.
      '@qf-jarvis/cross-system-scale-contract',
      // ADR-0154: the API owns only the content-minimized Temporal client contract. Workflow state
      // and execution authority remain outside this app boundary.
      '@qf-jarvis/durable-orchestration-contracts',
      // QFJ-P08-B3 (ADR-0078): the three -- and only three -- new production edges the durable
      // composition needs, to create a pool, build the durable adapter, and compose the runtime.
      '@qf-jarvis/event-backbone',
      // JF-4 (ADR-0149): the JF-3 provisioning boundary the governed-RAG port calls, and the
      // governed request/result TYPES that port adapts between. Still an EXACT set match; both
      // are workspace packages already in this repository, and neither is a knowledge authority
      // here -- the authority stays inside governed-knowledge, reached through JF-3.
      '@qf-jarvis/governed-knowledge',
      // ADR-0161: the durable composition can construct the policy-gated memory runtime, while the
      // default policy still refuses durable reads/writes.
      '@qf-jarvis/governed-memory-foundation',
      '@qf-jarvis/groq-staging-smoke',
      '@qf-jarvis/jarvis-runtime',
      // JF-7 serving consumes immutable release/profile facts and a finished owner seal. The live
      // certification operator remains a separate offline dependency used only by the JF-5B bin.
      '@qf-jarvis/jarvis-v1-production-profile',
      '@qf-jarvis/jarvis-v1-production-seal',
      '@qf-jarvis/jarvis-v1-provider-certification-live',
      // ADR-0171: the WhatsApp production boundary may compose TypeSafe Jev only as bounded
      // decision SHADOW intelligence. The adapter owns no database, action, execution or Core
      // authority and is separately containment-locked to the two reviewed production files.
      '@qf-jarvis/jev-decision-adapter',
      // ADR-0161: deterministic freshness orchestration uses the authority-free fingerprint engine
      // and the existing ingestion normalizer. It can only build a sealed inactive candidate.
      '@qf-jarvis/knowledge-freshness',
      // ADR-0159 production RAG composition: the API worker owns the hybrid retriever, the
      // provider-neutral embedding adapter, and the PostgreSQL implementation. All three are existing
      // workspace packages and add no third-party SDK/client dependency to the serving boundary.
      '@qf-jarvis/knowledge-index',
      '@qf-jarvis/knowledge-ingestion',
      '@qf-jarvis/model-evaluation',
      '@qf-jarvis/model-gateway',
      '@qf-jarvis/model-gateway-composition',
      // ADR-0174: bounded complexity classification and certified-release routing are pure policy
      // controls. The package holds no provider credential, network client, database or execution port.
      '@qf-jarvis/model-intelligence-control',
      '@qf-jarvis/model-reply-adapter',
      // Phase 14: vendor-neutral telemetry runtime only. It adds no business authority and the
      // serving bin still reads no environment directly; the package is pinned as an exact edge.
      '@qf-jarvis/observability',
      '@qf-jarvis/openai-compatible-embedding-adapter',
      '@qf-jarvis/postgres-approval-queue',
      '@qf-jarvis/postgres-conversation-state',
      // ADR-0161: the same caller-owned pool may back derived, non-authoritative memory. The schema
      // remains separately migration-gated and importing the adapter connects to nothing.
      '@qf-jarvis/postgres-governed-memory-store',
      '@qf-jarvis/postgres-knowledge-index',
      // JF-6 serving composition: these are the existing durable implementations of the two ports
      // Riya already requires. They receive the caller-owned pool and add no environment authority.
      '@qf-jarvis/postgres-riya-conversation-continuity-store',
      '@qf-jarvis/postgres-riya-turn-coordinator',
      // AOS marketplace SHADOW composition only. It contributes deterministic observation/recommendation
      // orchestration and no credential source, Core mutation, customer send, or execution authority.
      '@qf-jarvis/proactive-worker',
      // QFJ-S3-I-B (ADR-0073): the SHADOW runner's fixed synthetic prompt is now a real
      // `PromptDefinition`, so its identity and its bytes cannot drift apart. Still an EXACT set.
      '@qf-jarvis/prompt-registry',
      // JF-7 reuses only the durable-turn-spool subpath from the signed QuickFurno gateway package.
      '@qf-jarvis/quickfurno-gateway',
      '@qf-jarvis/rag-provisioning',
      // Client OS: canonical continuity/evolution contracts consumed by the private Riya serving seam.
      '@qf-jarvis/riya-conversation-continuity',
      '@qf-jarvis/riya-conversation-evolution',
      // Owner-v1 release evaluation reuses the existing pure production input serializer.
      // Provider invocation remains in the separately reviewed model CLI.
      '@qf-jarvis/riya-model-interaction',
      '@qf-jarvis/riya-prompts',
      '@qf-jarvis/riya-web-conversation-service',
      // ADR-0174: context compression and the bounded public-knowledge cache are authority-free
      // transformations. Production persistence and live business truth remain outside this package.
      '@qf-jarvis/semantic-context-engine',
      // ADR-0159: pure, strict content-free telemetry schema shared by the private worker writer and
      // Jarvis OS reader. It grants no database, provider, transport or business authority.
      '@qf-jarvis/worker-observation-contract',
      // Exact Temporal client version is pinned in the app manifest; it is used only by the native
      // durable-orchestration client and does not grant business authority.
      '@temporalio/client',
      'zod',
    ]);
    // QFJ-P08-B3: dev dependencies exist now, and are EXACTLY the test-only fixture packages the
    // proofs need. An EXACT set, not merely a superset. QFJ-P08 (ADR-0082) adds two: the operator
    // boundary's specs build a REAL governed recommendation and a REAL approval request rather than
    // hand-assembling fixtures, which would prove only that the service agrees with a fixture.
    // JF-5B-R1 (ADR-0152) MOVES two of these rather than adding any: `core-decision-adapter` and
    // `model-reply-adapter` are now named by production source, so they are production edges and a
    // package may not be both. The set shrinks; it does not grow.
    expect(Object.keys(manifest.devDependencies ?? {}).sort()).toEqual([
      '@qf-jarvis/approval-runtime',
      '@qf-jarvis/conversation-control',
      '@qf-jarvis/recommendation-runtime',
    ]);
    // And neither appears twice: a package declared in both lists is a dependency with a note that
    // says otherwise.
    for (const both of ['@qf-jarvis/core-decision-adapter', '@qf-jarvis/model-reply-adapter']) {
      expect(manifest.devDependencies?.[both], both).toBeUndefined();
      expect(manifest.dependencies?.[both], both).toBe('workspace:*');
    }
    // `pg` is absent from BOTH lists: the app composes a pool through event-backbone's public API
    // and never touches the driver.
    expect(manifest.dependencies?.['pg']).toBeUndefined();
    expect(manifest.devDependencies?.['pg']).toBeUndefined();
    expect(manifest.dependencies?.['zod']).toBe('4.6.6');
  });

  it('the composition is reached only through its declared entry points', () => {
    // Production source may import the composition root and the ONE internal subpath ADR-0065 §5
    // authorises. A deep `dist/` or `src/` reach-around would bypass the package boundary.
    const ALLOWED = new Set([
      '@qf-jarvis/model-gateway-composition',
      '@qf-jarvis/model-gateway-composition/internal/evidence-registry',
    ]);
    for (const file of allFiles()) {
      const text = readFileSync(file, 'utf8');
      for (const specifier of text.match(/@qf-jarvis\/[a-z-]+(?:\/[A-Za-z0-9/_.-]+)?/g) ?? []) {
        if (!specifier.startsWith('@qf-jarvis/model-gateway-composition')) {
          continue;
        }
        expect(ALLOWED.has(specifier)).toBe(true);
      }
      expect(text).not.toMatch(/@qf-jarvis\/[a-z-]+\/(dist|src)\//);
    }
  });
});

describe('no raw-secret fixture is committed', () => {
  it('every credential-shaped literal is an unmistakable synthetic fake', () => {
    for (const file of allFiles()) {
      const text = readFileSync(file, 'utf8');
      // A real Groq key is `gsk_` followed by a long opaque run. Nothing of that shape may exist.
      expect(text).not.toMatch(/gsk_[A-Za-z0-9]{8,}/);
      expect(text).not.toMatch(/sk-[A-Za-z0-9]{16,}/);
      expect(text).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY/);
      // Any fixture that looks like a credential must announce itself.
      // Only a credential-LENGTH literal must announce itself; a short probe like a bare prefix used
      // to assert ABSENCE is not credential-shaped and needs no marker.
      for (const literal of text.match(/'FAKE[A-Z0-9_]{20,}'/g) ?? []) {
        expect(literal).toContain('DO_NOT_USE');
      }
    }
  });

  it('no source file carries a literal control byte', () => {
    // Built numerically so this assertion does not itself contain one.
    // eslint-disable-next-line no-control-regex -- detecting control bytes IS this scan's purpose.
    const control = new RegExp('[\\u0000-\\u0008\\u000b-\\u001f\\u007f]');
    for (const file of allFiles()) {
      expect(control.test(readFileSync(file, 'utf8'))).toBe(false);
    }
  });
});

describe('(71-77) package API and dependency locks are untouched', () => {
  it('(71, 72) leaf package dependencies are unchanged', () => {
    for (const pkg of ['model-gateway', 'model-evaluation']) {
      const manifest = JSON.parse(readRepo(`packages/${pkg}/package.json`)) as {
        dependencies?: Record<string, string>;
      };
      expect(Object.keys(manifest.dependencies ?? {})).toEqual(['zod']);
    }
    const composition = JSON.parse(readRepo('packages/model-gateway-composition/package.json')) as {
      dependencies?: Record<string, string>;
    };
    expect(Object.keys(composition.dependencies ?? {}).sort()).toEqual([
      '@qf-jarvis/model-evaluation',
      '@qf-jarvis/model-gateway',
      '@qf-jarvis/model-reply-adapter',
    ]);
  });

  it('(73-77) every package-root runtime API count is unchanged', async () => {
    const expected: Readonly<Record<string, number>> = {
      // ADR-0160: 35 -> 41. Production intelligence adds six pure, authority-free root
      // functions/constants: evaluation-impact classification plus evidence-gated model, embedding
      // and combined cost estimation/selection. No transport, secret, environment read, serving
      // mutation or approval authority.
      'model-evaluation': 41,
      // MVP-P2A.2 HF4-R7: 71 -> 74. The Groq strict-schema projection —
      // `projectGroqStrictJsonSchema`, `renderStructuredJsonSchema`, `GROQ_STRICT_PROJECTION_REASONS`.
      // RUN S9's nine ordinary safety requests were rejected HTTP 400 because the raw Zod rendering
      // forwarded keywords Groq's strict documentation does not establish. Pure functions and a closed
      // vocabulary over a JSON Schema document: no credential, no transport, no configuration.
      // POST-MD120B3: 74 -> 77. The DIAGNOSTIC-ONLY Groq Responses API surface —
      // `GROQ_RESPONSES_ENDPOINT`, `createFetchGroqResponsesTransport`,
      // `createGroqResponsesDiagnosticProvider`. MD120B3 reproduced the strict Chat Completions
      // rejection across BOTH governed GPT-OSS models, so the next diagnostic moves the OUTPUT
      // CONTRACT. Nothing registers a provider, declares a capability or joins the routing table;
      // the serving path stays Chat Completions and a spec proves no production composition builds
      // either factory.
      // POST-RSP20B2 FORENSICS: 77 -> 79. The DIAGNOSTIC-ONLY Chat Completions reasoning-effort
      // adapter and the documented GPT-OSS default. Production still sends no reasoning field, and
      // the diagnostic's own spec asserts that before it asserts anything else.
      // POST-RBD1: 79 -> 80. The DIAGNOSTIC-ONLY best-effort `json_schema` adapter. Production's
      // `buildResponseFormat` is untouched -- its non-strict branch still returns `json_object` --
      // and no production path can ask for `strict: false` with a schema.
      // JF-2A (ADR-0146): 80 -> 93. The NaraRouter hosted provider (6 symbols) and the V1
      // provider-SELECTION mode (7). This lock only tracks that package's count; the reasoning is
      // recorded in its own containment spec. Nothing about this app changes, and production
      // inference stays OFF.
      // JF-5B (ADR-0152): 93 -> 95. The Nara alias guard and its frozen refusal list become
      // reachable so an operator outside the gateway can refuse a router alias returned by
      // authenticated discovery. A pure predicate: no key, no transport, no behaviour change.
      // Phase 1 OpenAI (ADR-0172): 95 -> 101 for six reviewed composition-only exports. No bridge,
      // Core, JAO, production-worker, tool, or activation authority is added by this count change.
      'model-gateway': 101,
      'model-gateway-composition': 2,
      // MVP-P2A.2 HF1: 24 -> 27. The semantic approval-digest helper and its two readable parts.
      // Pure functions over an already-parsed SmokeConfig -- no filesystem, no clock, no network, no
      // credential.
      // MVP-P2A.2 HF4-R4: 27 -> 28. `createSystemSmokeWireDeps`, the ONE pairing of the instrumented
      // transport with the recorder that owns its wire milestones. RUN S5's smoke PASSED while
      // printing every wire milestone ABSENT because that pairing was a convention duplicated across
      // two composition roots and the second one got it wrong. It exposes no internals, reads no
      // environment, holds no credential, and changes no request, timer or retry semantic.
      // Restated exactly; the count is still pinned.
      // MVP-P2A.2 HF4-R5: 28 -> 30. `createClipboardCredentialResolver` and
      // `createWindowsPowerShellClipboardSource`, the one-shot Windows clipboard credential ingress
      // the owner asked for so the credential is copied once instead of typed twice. Both are needed
      // by the candidate evidence operator, which is the composition root that selects an ingress;
      // the helper program, its arguments, its exit codes and its output bound stay module-private.
      // Restated exactly; the count is still pinned.
      'groq-staging-smoke': 30,
      // D2a (ADR-0138) removed exactly one root symbol: `storeValidatedEvent`, the
      // accepted-event write authority. It is now reachable only through the governed
      // `internal/event-write` subpath, which lint restricts to the ingestion bridge.
      // SCALE-P09: 38 -> 47. Nine reviewed root values expose only connection-budget
      // and lifecycle policy/validation; no raw pool, delete authority, or business effect.
      'event-backbone': 47,
      // QFJ-S3-D-A (ADR-0070): the new Anisha behaviour package, locked from the day it lands.
      'anisha-agent': 14,
      // QFJ-S3-I-A (ADR-0072): the prompt registry foundation, locked from the day it lands.
      'prompt-registry': 7,
      // QFJ-P08-A (ADR-0074): the conversation control foundation, locked from the day it lands.
      'conversation-control': 9,
      // QFJ-P08-B2 (ADR-0077): the durable adapter, locked from the day it lands.
      'postgres-conversation-state': 3,
      // QFJ-P05.05 (ADR-0079): the governed recommendation runtime, locked from the day it lands.
      'recommendation-runtime': 4,
      // QFJ-P08 (ADR-0080): the approval runtime foundation, locked from the day it lands.
      'approval-runtime': 3,
      // QFJ-P08 (ADR-0081): the durable approval queue, locked from the day it lands.
      'postgres-approval-queue': 3,
      // QFJ-P08 (ADR-0082): the Core approval submission adapter, locked from the day it lands.
      'approval-core-adapter': 3,
      // QFJ-P08 (ADR-0083): the communication authorization correlation runtime, locked from the
      // day it lands.
      'communication-authorization-runtime': 3,
      // QFJ-P09.01 (ADR-0084): the execution intent correlation runtime, locked from the day it
      // lands. It validates Core's intent; it issues none.
      'execution-intent-runtime': 3,
      // QFJ-P09.02 (ADR-0090): the test-only Core -> QuickFurno Core Automation execution dispatch boundary, locked from
      // the day it lands. Seven root symbols: the verifier, the key registry and its two error
      // types, the closed reason set, and the two protocol constants that make the B4 domain and
      // key purpose distinct from event ingestion. No transport, no fake and no bridge is exported.
      'execution-dispatch-runtime': 7,
      // RWC-P2A (ADR-0093): Riya's conversational continuity contract, locked from the day it
      // lands. Five root symbols: the two frozen vocabularies, the constructor, the closed
      // error-code set and the error class. The schemas, the provenance precedence ranks and the
      // discovery-field mapping are internal -- exporting the ranks would be exporting the first
      // half of the merge RWC-P4 owns.
      'riya-conversation-continuity': 5,
      // RWC-P2C (ADR-0094): the private Riya web conversation service, locked from the day it
      // lands. Four root symbols: the factory, the closed disposition set, the closed error-code
      // set and the error class. The turn schema, the envelope builder, the outcome mapper and the
      // in-memory store fake are all internal or test-only.
      //
      // RWC-P6B (ADR-0102): 4 -> 7. A SECOND capability lives in the same package now -- the
      // structured-action service -- and it adds exactly three: its factory and its two closed
      // vocabularies. The four action schemas, the deterministic idempotency-key helper and the
      // discovery projection stay internal, and the first of those matters most: a caller able to
      // derive a submission key could submit under one the service never checked.
      //
      // RWC-P8 (ADR-0104): 7 -> 9. The channel-neutral surface adds exactly two runtime values --
      // the closed channel vocabulary and the closed begin-outcome vocabulary. The channel turn
      // schema, the channel result and the coordinator port are TYPES; the port has no
      // implementation in this package at all, and `createRiyaWebConversationService` remains the
      // ONE factory. `handleTurn` and `RiyaWebConversationResultV2` are unchanged.
      //
      // RWC-P9 (ADR-0105): 9 -> 11, and both additions are OBSERVABILITY -- the closed operational
      // event vocabulary and its no-op default. The admission gate itself is deliberately NOT here:
      // `maxConcurrentTextTurns` is configuration, and the gate, its counter and its release token
      // stay internal, because a caller able to reach the gate could hand this process capacity it
      // does not have.
      'riya-web-conversation-service': 11,
      // QFJ-P09.03 (ADR-0091): the durable execution replay / idempotency store, locked from the
      // day it lands. Three root symbols: the factory, the closed error-code set and the error
      // class. The SQL, the table name, the input validator, the error classifier and the pool are
      // all internal, and the returned object is exactly an ExecutionReplayGuard -- one method.
      'postgres-execution-replay-store': 3,
      // JOS-01B (ADR-0086): the read-only control-plane snapshot contract, locked from the day it
      // lands. The schemas are deliberately NOT exported, so every payload goes through one entry
      // point.
      //
      // 4 -> 6 at AVG-11 (ADR-0129), and the two that joined are a second version literal and its
      // parser. ADR-0086's change-control rule says a breaking snapshot-shape change requires a new
      // VERSION rather than an edit in place, so V2 was added beside V1 and V1 was left byte for
      // byte. Nothing that can act joined the surface: still no schema, no builder, no mutator.
      'control-plane-read-contract': 6,
      // QFJ-P08-A (ADR-0075): agent-runtime 45 -> 46 (the operations snapshot constructor) and
      // jarvis-runtime unchanged at 6. Both are named here so the composition phase that touched
      // them is locked centrally, not only in their own packages.
      'agent-runtime': 46,
      'jarvis-runtime': 6,
    };
    for (const [pkg, count] of Object.entries(expected)) {
      const barrel = (await import(
        `../../../../packages/${pkg}/dist/index.js`
      )) as unknown as Record<string, unknown>;
      expect(Object.keys(barrel)).toHaveLength(count);
    }
    // Nineteen real dynamic imports of built bundles, each pulling its own module graph. This
    // takes over four seconds on its own against the 5s default, so it was already one busy
    // machine away from a timeout that says nothing about the API counts it exists to lock.
    // Given an explicit budget rather than left to lose a race with whatever runs beside it.
  }, 30_000);

  it('apps/api adds no package-root runtime export of its own', async () => {
    const barrel = (await import('../index.js')) as unknown as Record<string, unknown>;
    expect(Object.keys(barrel)).toHaveLength(0);
  });
});

describe('(78, 79, 80, 81) repository invariants', () => {
  it('(78, 79) migrations 0001-0012 are byte-identical and 0013 is absent', () => {
    const LOCKED: Record<string, string> = {
      '0001_event_log.sql': 'dbca835c394dc67f015176af8ae0582faa78e0c1299593ac8970c5abf4389d6a',
      '0002_event_runtime_grants.sql':
        '4a6536afc23e53eb8f4ab91516e8bdc6700495a27ec386a99dbfb072719f736c',
      '0003_ingestion_rejection_and_event_conflict.sql':
        '407bea56929b592d93337892f6ee95ac006f3b4001dedb135151ccfb5b36ab0c',
      '0004_projection_foundation.sql':
        '148b31ea95f3ae90274cdc74381b8d1fb3be9caa0dfe7ff96771240a7c29cc30',
      '0005_projection_event_positions.sql':
        '96d641ad0c3ea47843ab9de00cf4ab9847fad6a0164bbacadf5c7ed439ccccae',
      '0006_projection_failure_operations.sql':
        'e97059a506ec4377fa39194de4fdc54e7d2f237941fb1e5243a0b01ff40a83d4',
      '0007_subject_activity_projection.sql':
        '8823b528d9e5aaccad7ddb6e16ebe254662c9759d14321fd3a6fa2e62b6dee49',
      '0008_conversation_control_persistence.sql':
        'e79f1f097407f4e630ce13858545dde80ec7ba5cc155bc117b1a62aa7d2b8a10',
      '0009_durable_approval_queue.sql':
        'e834bc3cd0bc8fd30b04f4849a00d29d49b5a19d1636b912535fdbd6d86f20f6',
      '0010_execution_replay_claim.sql':
        '1add85e08e43dafe85f124b886790cd3495d3f54b3579ad89efe40e2849a8b05',
      '0011_riya_conversation_continuity.sql':
        '80149f8d636aa85eaff7d98f924220107eaa3d539e5d13d5133873154926cc93',
      // RWC-P8 (ADR-0104): the ONE authorized addition. Durable logical-turn idempotency, sitting
      // BELOW the ingress transport replay guard rather than replacing it. Repository and
      // LOCAL/CI only; nothing is applied to a managed database.
      '0012_riya_logical_turn_idempotency.sql':
        '5d1b7fe68401a664cea3116ff0900499a1f20d659d4935c586b4ac0f923aaf3e',
      '0013_communication_state_projection.sql':
        '4f533fb60ea96bedd11bf2f5b3177376517c07633d3b7e71e0341b43c1a72919',
      '0014_conversation_prospect_party_type.sql':
        '572ba13764cffed600d8580e00b781502ddc85c19126e3621d0a8127e5dc536e',
      '0015_correlation_timeline_projection.sql':
        '31517791c0e8f382f6dff1d0d25f01d8244cc0fabb06c27694246cd1905ba952',
      '0016_client_lifetime_projection.sql':
        'e389afa44ef080e3808845ee8900463f94e130448e4beed3d5dbcd243440539e',
      '0017_quickfurno_durable_turn_spool.sql':
        'fb14e55292eaac4682c2b6f431e718d33aefbe1f7dfa6c7f78be9bf36b4bcb09',
      // SCALE-P09: reviewed lifecycle migration. Canonical event deletion remains absent;
      // the maintenance-only prune path is limited to terminal opaque turn-spool rows.
      '0018_scale_phase09_data_lifecycle.sql':
        '1170c1b6b126871108b6a5a7326dcf2619fe3eadd2400c85a8580966a555dc74',
      '0019_scale_phase12_horizontal_worker_ordering.sql':
        '89354da09dc79313556b4b673f97444bac86b248184b045bb9b36cec9d60a6ad',
      '0020_scale_phase14_trace_context.sql':
        'ea34c690b4298b82348a722f4f250bd723b76ccd0133252fa88af0fa417b52ab',
      '0021_vendor_support_turn_binding.sql':
        '0da82e50128a6aae40ee845b4778a3507f08cff93eeb9c83299fff1acfa68da2',
      '0022_core_tools_client_lead_binding.sql':
        '3e4e3256c45222b7831a41c7a218f9dda01e1598a717caef49e738c784765a92',
    };
    const dir = join(REPO_ROOT, 'packages/event-backbone/src/persistence/migrations');
    const sql = readdirSync(dir)
      .filter((name) => name.endsWith('.sql'))
      .sort();
    expect(sql).toEqual(Object.keys(LOCKED));
    for (const [name, hash] of Object.entries(LOCKED)) {
      expect(
        createHash('sha256')
          .update(readFileSync(join(dir, name)))
          .digest('hex'),
      ).toBe(hash);
    }
    // SCALE-P09 explicitly authorizes 0018 and pins its exact bytes above. The exact-set
    // equality remains fail-closed: any 0019 or unreviewed migration still fails this test.
    expect(sql.at(-1)).toBe('0022_core_tools_client_lead_binding.sql');
  });

  it('(80) no source references the protected reconciliation directory', () => {
    for (const file of allFiles()) {
      expect(readFileSync(file, 'utf8')).not.toContain('qfj-managed-reconciliation');
    }
  });

  it('(81) the specs import nothing database-, container- or network-capable', () => {
    const dir = join(APP_DIR, 'src', 'tests');
    const specs = readdirSync(dir).filter((name) => name.endsWith('.ts'));
    expect(specs.length).toBeGreaterThan(0);
    /**
     * The specs permitted to spawn a process, and only `node:child_process`.
     *
     * `deployment-containment.test.ts` proves the merged-main deployment guard by RUNNING it: a
     * guard deciding whether unreviewed code can reach production is worth executing against real
     * commits — including a real unmerged one — rather than pattern-matching its source.
     *
     * `jf5b-pacing-liveness.test.ts` is the second, added in JF-5B-R7 and for the same kind of
     * reason. Run-9 died at the first pacing wait because the production sleeper `unref`ed the timer
     * its awaited promise depended on, and NO in-process assertion could have caught it: whether a
     * timer holds Node's event loop open is a property of a process, observable only by running one
     * and seeing whether it survives. Every R6 pacing spec passed against a fake sleeper that
     * resolves a microtask. So this spec writes the production sleeper's own bytes to a temporary
     * module and runs it under a real top-level `await`.
     *
     * The exception is narrow on purpose, for both. It buys process spawning and nothing else: the
     * network modules below stay forbidden for these specs too. The deployment fixture is a throwaway
     * git repository whose `origin` is a local bare repo, so it reaches no network even while
     * exercising a code path that fetches; the liveness child imports nothing, opens no socket, reads
     * no credential, and is deleted with its directory. Every other spec remains fully hermetic.
     */
    const PROCESS_CAPABLE: readonly string[] = Object.freeze([
      'deployment-containment.test.ts',
      'jf5b-pacing-liveness.test.ts',
      'production-worker-failure.test.ts',
    ]);

    /**
     * The ONE spec permitted to import `node:http`, and only that.
     *
     * The ADR-0097 ingress spec runs the REAL handler behind a real ephemeral loopback server. A
     * hand-rolled `IncomingMessage` double would prove the function works on the object the test
     * built; chunked bodies, duplicated headers, byte-exact signatures, status codes and response
     * headers are properties of HTTP, so HTTP is what they are proved against. It reaches no
     * network: the server binds 127.0.0.1 on an ephemeral port and is closed after each case, and
     * the only `fetch` in the file targets that loopback server. Every other network module stays
     * forbidden for it.
     */
    const LOOPBACK_HTTP_CAPABLE: ReadonlySet<string> = new Set([
      'private-riya-web-ingress.test.ts',
      'private-riya-qualification-ingress.test.ts',
      'jf6-private-process.test.ts',
      'jf6-core-decision-boundary.test.ts',
    ]);

    for (const name of specs) {
      const text = readFileSync(join(dir, name), 'utf8');
      // Anchored to line starts: unanchored, `import` also matches `import.meta.url`.
      const statements = text.match(/^import[\s\S]*?from\s*['"][^'"]+['"]/gm) ?? [];
      expect(statements.length).toBeGreaterThan(0);
      for (const statement of statements) {
        if (PROCESS_CAPABLE.includes(name)) {
          expect(statement, name).not.toMatch(/node:(net|http|https|dns|tls|dgram)/);
        } else if (LOOPBACK_HTTP_CAPABLE.has(name)) {
          expect(statement, name).not.toMatch(/node:(net|https|dns|tls|dgram|child_process)/);
        } else {
          expect(statement, name).not.toMatch(/node:(net|http|https|dns|tls|dgram|child_process)/);
        }
        if (statement.startsWith('import type')) {
          // A TYPE import is erased: it grants a spec no capability at all, only a name for a shape
          // it must build a fake of. QFJ-P08 (ADR-0082): the operator spec names the durable queue's
          // result types so its fake cannot drift from the real contract. `pg` itself is still
          // forbidden here -- a driver type would mean the spec was reasoning about rows.
          expect(statement, name).not.toMatch(/from ['"]pg['"]/);
          expect(statement, name).not.toMatch(/\b(supabase|dockerode|groq-sdk|openai)\b/);
          continue;
        }
        if (
          name === 'riya-knowledge-publication.integration.test.ts' &&
          statement.includes("from '@qf-jarvis/postgres-knowledge-index/vendor-release'")
        ) {
          expect(statement).toMatch(
            /import \{\s*applyVendorLaneMigration,\s*readVendorLane,\s*vendorSha,?\s*\} from/,
          );
          expect(text).toContain("from './durable-database-harness.js'");
          expect(text.indexOf('const databaseUrl = requireTestDatabaseUrl()')).toBeLessThan(
            text.indexOf('createDatabasePool('),
          );
          continue;
        }
        if (
          name === 'riya-knowledge-publication.integration.test.ts' &&
          statement.includes("from '@qf-jarvis/postgres-knowledge-index'")
        ) {
          // Explicit disposable-database suite only. The shared harness must reject nonlocal and
          // nontest targets before pool construction, roles or migration setup; no provider calls.
          // The candidate store proves actual restricted-role lexical/vector retrieval after publish.
          expect(statement).toMatch(
            /import \{\s*applyKnowledgeIndexMigration,\s*assertPostgresKnowledgeReleaseReady,\s*createPostgresHybridCandidateStore,?\s*\} from/,
          );
          expect(text).toContain("from './durable-database-harness.js'");
          expect(text.indexOf('const databaseUrl = requireTestDatabaseUrl()')).toBeGreaterThan(-1);
          expect(text.indexOf('const databaseUrl = requireTestDatabaseUrl()')).toBeLessThan(
            text.indexOf('createDatabasePool('),
          );
          expect(text).toContain("from '@qf-jarvis/knowledge-index/testing'");
          continue;
        }
        if (
          name === 'file-openai-credential-binding.test.ts' &&
          statement.includes('../secrets/file-openai-credential-binding.js')
        ) {
          continue;
        }
        if (
          name === 'openai-launch-smoke-riya-guard.test.ts' &&
          statement.includes('../cli/run-openai-launch-smoke.js')
        ) {
          // This guard regression imports the legacy operator only with the credential seam mocked.
          expect(text).toContain("vi.mock('../secrets/file-openai-credential-binding.js'");
          expect(text).toContain('not.toHaveBeenCalled()');
          continue;
        }
        if (
          name === 'riya-model-release.test.ts' &&
          statement.includes('../quickfurno-whatsapp/openai-production-seal-binding.js')
        ) {
          // Pure artifact verification; its production containment above forbids all I/O.
          continue;
        }
        if (
          name === 'quickfurno-whatsapp-riya-hybrid-runtime.test.ts' &&
          statement.includes("from '@qf-jarvis/jarvis-v1-provider-certification-live/openai-v1'")
        ) {
          // This exact constructor only builds reviewed release/evaluation values. The regression
          // injects its gateway and signed Core transports; no credential or live provider is used.
          expect(statement).toBe(
            "import { createOpenAIV1Binding } from '@qf-jarvis/jarvis-v1-provider-certification-live/openai-v1'",
          );
          continue;
        }
        expect(statement).not.toMatch(/\b(pg|postgres|supabase|dockerode|groq-sdk|openai)\b/);
      }
      if (!LOOPBACK_HTTP_CAPABLE.has(name)) {
        expect(text, name).not.toMatch(/\bfetch\s*\(/);
      }
    }
  });
});
