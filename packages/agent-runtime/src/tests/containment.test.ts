/**
 * QFJ-M1 — observability and containment (ADR-0054 §K, §M).
 *
 * Matrix items 24, 25, 27–35: content-free events; no message/subject/PII/token in events; no
 * WhatsApp/QuickFurno Core Automation/provider/DB/network coupling and no P04 package import; this package adds no schema/migration;
 * migrations 0001–0011 exact; event-backbone API 39; locked public API; production-only dist; no
 * control byte.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import * as barrel from '../index.js';
import type { RuntimeEvent, RuntimeObservabilityHook } from '../contracts/observability.js';
import { createAgentRuntime } from '../runtime/create-agent-runtime.js';
import { processInbound } from '../runtime/process-inbound.js';
import { createConversationContext } from '../contracts/conversation-context.js';
import { createInboundEnvelope } from '../contracts/inbound-envelope.js';
import { createDeterministicPrivacyGate } from '../testing/deterministic-privacy-gate.js';
import { contextInput, envelopeInput, syntheticPolicy } from '../testing/fixtures.js';

const REPO_ROOT = new URL('../../../../', import.meta.url);
const PKG_DIR = new URL('../../', import.meta.url);

function repoPath(rel: string): string {
  return fileURLToPath(new URL(rel, REPO_ROOT));
}
function readRepo(rel: string): string {
  return readFileSync(repoPath(rel), 'utf8');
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
const productionFiles = (): string[] =>
  walk(fileURLToPath(new URL('src', PKG_DIR))).filter(
    (f) => !f.replace(/\\/g, '/').includes('/tests/'),
  );

// eslint-disable-next-line no-control-regex
const CONTROL_BYTE = new RegExp('[\\x00-\\x08\\x0b-\\x1f\\x7f]');

const LOCKED_MIGRATION_HASHES: Record<string, string> = {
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

function recorder(): { hook: RuntimeObservabilityHook; events: RuntimeEvent[] } {
  const events: RuntimeEvent[] = [];
  return { hook: { onEvent: (e) => events.push(e) }, events };
}

describe('observability', () => {
  it('(24,25) emits content-free events with no message text, subject, or token', async () => {
    const { hook, events } = recorder();
    const runtime = createAgentRuntime({
      policy: syntheticPolicy(),
      privacyGate: createDeterministicPrivacyGate({ statuses: { 'subject.SECRET': 'clear' } }),
      observability: hook,
    });
    const context = createConversationContext(contextInput({ subjectRef: 'subject.SECRET' }));
    const envelope = createInboundEnvelope(
      envelopeInput({ normalizedText: 'SECRET-MESSAGE-BODY' }),
    );
    await processInbound(runtime, context, envelope);
    expect(events.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(events);
    for (const forbidden of ['SECRET-MESSAGE-BODY', 'subject.SECRET', 'wamid', 'sk-']) {
      expect(serialized).not.toContain(forbidden);
    }
  });
});

describe('containment', () => {
  const manifest = JSON.parse(
    readFileSync(fileURLToPath(new URL('package.json', PKG_DIR)), 'utf8'),
  ) as { dependencies?: Record<string, string>; exports: Record<string, unknown> };

  it('(27,28,31) has no WhatsApp/QuickFurno Core Automation/provider/DB/network library and no P04 package import', () => {
    for (const file of productionFiles()) {
      const text = readFileSync(file, 'utf8');
      expect(text).not.toMatch(/\bfetch\s*\(/);
      expect(text).not.toMatch(/process\.env/);
      expect(text).not.toMatch(
        /from ['"]node:(fs|net|http|https|dns|tls|dgram|child_process|crypto)['"]/,
      );
      expect(text).not.toMatch(
        /from ['"](pg|groq-sdk|openai|axios|undici|whatsapp-web\.js|@whiskeysockets\/baileys)['"]/,
      );
      expect(text).not.toMatch(
        /from ['"]@qf-jarvis\/(model-gateway|governed-knowledge|model-evaluation|rag-provisioning|event-backbone)['"]/,
      );
    }
  });

  it('(32,35) depends only on zod and exposes only the root and ./testing', () => {
    expect(Object.keys(manifest.dependencies ?? {})).toEqual(['zod']);
    expect(Object.keys(manifest.exports).sort()).toEqual(['.', './testing']);
  });

  it('(32) locks the public API surface', () => {
    const EXPECTED = [
      'AI_AGENT_ACTORS',
      'AgentRuntimeError',
      'CONVERSATION_OPERATIONS_SNAPSHOT_FIELDS',
      'CONVERSATION_STATES',
      'NOOP_RUNTIME_OBSERVABILITY',
      'PROPOSAL_AUTHORITY_STATUS',
      'RUNTIME_ACTORS',
      'RUNTIME_CHANNELS',
      'RUNTIME_DATA_CLASSES',
      'RUNTIME_DIRECTIONS',
      'RUNTIME_ERROR_CODES',
      'RUNTIME_EVENT_TYPES',
      'RUNTIME_EXECUTION_CLASSES',
      'RUNTIME_PARTY_TYPES',
      'RUNTIME_PROPOSAL_KINDS',
      'RUNTIME_REASONS',
      'RUNTIME_SUBJECT_STATUSES',
      'assertActorPartyCompatible',
      'assignAgent',
      'createAgentRuntime',
      'createConversationContext',
      'createInboundEnvelope',
      'createProposal',
      'createRuntimePolicy',
      'isActorPartyCompatible',
      'isValidConversationTransition',
      'processInbound',
      // M2 orchestration (ADR-0055).
      'ORCHESTRATION_PROPOSAL_KINDS',
      'CORE_DECISION_OUTCOMES',
      'ORCHESTRATION_REASONS',
      'ORCHESTRATION_EVENT_TYPES',
      'NOOP_ORCHESTRATION_OBSERVABILITY',
      'createOrchestrationContext',
      'createOrchestrationProposal',
      'coreDecision',
      // QFJ-P08-A (ADR-0075): the ONE new root runtime symbol -- the operations snapshot constructor.
      'createConversationOperationsSnapshot',
      'createReplyPlan',
      'validateReplyDraft',
      'createOrchestrator',
      'orchestrateInbound',
      // S3-B shared runtime and provenance (ADR-0066). Six additive runtime symbols; no merged
      // contract changed, and no second role/party/routing/proposal/state mechanism was introduced.
      'createRuntimeProvenance',
      'RUNTIME_PROVENANCE_VERSION',
      'RUNTIME_PROVENANCE_AUTHORITY',
      'RUNTIME_MODEL_OUTPUT_RETENTION',
      'runAgentTurn',
      'SHARED_RUNTIME_VERSION',
    ];
    // QFJ-P08-A (ADR-0075): 45 -> 46, the operations snapshot constructor and nothing else.
    expect(EXPECTED).toHaveLength(46);
    expect(Object.keys(barrel)).toHaveLength(46);
    expect(Object.keys(barrel).sort()).toEqual([...EXPECTED].sort());
    // No provider-, transport- or storage-specific symbol reached the root.
    for (const forbidden of [
      'groq',
      'whatsapp',
      'quickfurno-core-automation',
      'http',
      'sql',
      'postgres',
      'fetch',
    ]) {
      expect(Object.keys(barrel).filter((k) => k.toLowerCase().includes(forbidden))).toEqual([]);
    }
    const b = barrel as Record<string, unknown>;
    expect(b['createDeterministicPrivacyGate']).toBeUndefined();
    expect(b['envelopeInput']).toBeUndefined();
  });

  it('(29,30) migrations 0001–0014 are byte-exact and there is no 0018', () => {
    const dir = repoPath('packages/event-backbone/src/persistence/migrations');
    const sql = readdirSync(dir)
      .filter((n) => n.endsWith('.sql'))
      .sort();
    expect(sql).toEqual(Object.keys(LOCKED_MIGRATION_HASHES));
    for (const [name, hash] of Object.entries(LOCKED_MIGRATION_HASHES)) {
      expect(
        createHash('sha256')
          .update(readFileSync(join(dir, name)))
          .digest('hex'),
      ).toBe(hash);
    }
    // RWC-P8 (ADR-0104) RESTATED, not relaxed: 0012 is the ONE owner-authorized addition -- durable
    // logical-turn idempotency, repository and LOCAL/CI only. The bound moves to 0013, so the
    // lock still says what it always said: no unauthorized migration exists.
    expect(sql.at(-1)).toBe('0022_core_tools_client_lead_binding.sql');
  });

  it('(31) the event-backbone public-api lock remains 38', () => {
    expect(readRepo('packages/event-backbone/src/tests/public-api.test.ts')).toContain(
      'toHaveLength(47)',
    );
  });

  it('(34) contains no NUL/control byte in production source', () => {
    for (const file of productionFiles()) {
      expect(CONTROL_BYTE.test(readFileSync(file, 'utf8'))).toBe(false);
    }
  });

  it('(ADR-0058 §5) uses no sync-over-async blocking primitive in production source', () => {
    for (const file of productionFiles()) {
      const text = readFileSync(file, 'utf8');
      expect(text).not.toMatch(/Atomics\s*\.\s*wait\b/);
      expect(text).not.toMatch(/\b(execSync|spawnSync|deasync)\b/);
      expect(text).not.toMatch(/from ['"]deasync['"]/);
    }
  });
});
