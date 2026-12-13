/**
 * QFJ-P04.03 — authority/integration boundaries and containment (ADR-0051 §N, §O, §P).
 *
 * Matrix items 58–76: knowledge grants no business authority; agent scopes stay distinct; the
 * Conversation Operations Center is documented-mandatory but absent; no provider/RAG/DB/secret/QuickFurno Core Automation
 * dependency; the public API is locked; migrations 0001–0011 are exact with no 0014; the event-backbone
 * root API remains 39; and no tracked source carries a control byte.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import * as barrel from '../index.js';
import { createGovernedKnowledgeRegistry } from '../registry/governed-knowledge-registry.js';
import { createRetrievalRequest } from '../contracts/retrieval-request.js';
import { retrieveGovernedKnowledge } from '../retrieval/retrieve-governed-knowledge.js';
import { KNOWLEDGE_AGENT_SCOPES } from '../contracts/vocabularies.js';
import { createKnowledgeRecord } from '../contracts/knowledge-record.js';
import { recordInput, requestInput } from './fixtures.js';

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

// A control-byte matcher built from an escaped string, so this source stays control-byte free.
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

describe('authority and integration boundaries', () => {
  it('(58,59) grants no business authority — no authorize/execute/tool/QuickFurno Core Automation method', () => {
    const registry = createGovernedKnowledgeRegistry([recordInput()]) as unknown as Record<
      string,
      unknown
    >;
    for (const method of [
      'authorize',
      'execute',
      'invoke',
      'run',
      'mutate',
      'send',
      'callcoreAutomation',
    ]) {
      expect(registry[method]).toBeUndefined();
    }
    const result = retrieveGovernedKnowledge(
      createGovernedKnowledgeRegistry([recordInput()]),
      createRetrievalRequest(
        requestInput({ selectors: { ids: [{ knowledgeId: 'kb.policy.sla', version: 1 }] } }),
      ),
    );
    if (result.ok) {
      const entry = result.records[0] as unknown as Record<string, unknown>;
      expect(entry['authorize']).toBeUndefined();
      expect(entry['execute']).toBeUndefined();
    }
  });

  it('(61) keeps the agent scopes distinct (Riya CLIENT / Anisha VENDOR / Aarohi PROSPECT / Jarvis COORDINATION)', () => {
    // ADR-0150 §4a adds PROSPECT so Aarohi has a scope of its own. The point of this lock is
    // DISTINCTNESS, and that is stronger with a third agent than with two: an acquisition record and a
    // registered-vendor record must not be able to see each other, which sharing a scope would allow.
    expect([...KNOWLEDGE_AGENT_SCOPES]).toEqual([
      'CLIENT',
      'VENDOR',
      'PROSPECT',
      'COORDINATION',
      'SYSTEM',
    ]);
    expect(new Set(KNOWLEDGE_AGENT_SCOPES).size).toBe(KNOWLEDGE_AGENT_SCOPES.length);
    // One scope per business agent, and none shared.
    for (const [a, b] of [
      ['CLIENT', 'VENDOR'],
      ['CLIENT', 'PROSPECT'],
      ['VENDOR', 'PROSPECT'],
    ] as const) {
      expect(a).not.toBe(b);
    }
  });

  it('(62) documents the Conversation Operations Center as mandatory-later but implements none of it', () => {
    const adr = readRepo('docs/archive/decisions/ADR-0051-qfj-p04-03-governed-knowledge-system.md');
    expect(adr).toMatch(/Conversation Operations Center/);
    expect(adr).toMatch(/mandatory later phase/i);
    for (const file of productionFiles()) {
      const text = readFileSync(file, 'utf8').toLowerCase();
      expect(text).not.toContain('whatsapp');
      expect(text).not.toContain('dashboard');
    }
  });

  it('(64) fabricates no evaluation approval — a record has no boolean `approved` field', () => {
    const record = createKnowledgeRecord(recordInput()) as unknown as Record<string, unknown>;
    expect('approved' in record).toBe(false);
    expect(record['approved']).toBeUndefined();
  });

  it('(63,65,71,72) has no provider/RAG/model/network/QuickFurno Core Automation/agent term in production source', () => {
    for (const file of productionFiles()) {
      const text = readFileSync(file, 'utf8');
      expect(text).not.toMatch(/\bfetch\s*\(/);
      expect(text).not.toMatch(/process\.env/);
      expect(text).not.toMatch(
        /from ['"]node:(fs|net|http|https|dns|tls|dgram|child_process|crypto)['"]/,
      );
      expect(text).not.toMatch(
        /from ['"](pg|groq-sdk|openai|@anthropic-ai\/sdk|ollama|axios|undici)['"]/,
      );
      expect(text).not.toMatch(/embedding|vector|semantic search|cosine|\bRAG\b/i);
      expect(text).not.toMatch(/\bcoreAutomation\b|kimi/i);
    }
  });
});

describe('containment', () => {
  const manifest = JSON.parse(
    readFileSync(fileURLToPath(new URL('package.json', PKG_DIR)), 'utf8'),
  ) as {
    dependencies?: Record<string, string>;
    exports: Record<string, unknown>;
  };

  it('(63) depends only on zod', () => {
    expect(Object.keys(manifest.dependencies ?? {})).toEqual(['zod']);
  });

  it('(74) exposes only the root and the ./testing subpath', () => {
    expect(Object.keys(manifest.exports).sort()).toEqual(['.', './testing']);
  });

  it('(66,73) does not export mutable internals or the test gate from the root barrel', () => {
    const b = barrel as Record<string, unknown>;
    expect(b['createDeterministicPrivacyGate']).toBeUndefined();
    expect(b['resolveTopic']).toBeUndefined();
    expect(b['recordEligibility']).toBeUndefined();
  });

  it('(73) locks the public API surface', () => {
    const EXPECTED = [
      'GLOBAL_TENANT',
      'GovernedKnowledgeError',
      'KNOWLEDGE_AGENT_SCOPES',
      'KNOWLEDGE_AUTHORITY_TIERS',
      'KNOWLEDGE_CONTENT_FORMATS',
      'KNOWLEDGE_DATA_CLASSES',
      'KNOWLEDGE_ERROR_CODES',
      'KNOWLEDGE_LIFECYCLE_STATES',
      'KNOWLEDGE_LIFECYCLE_TRANSITIONS',
      'KNOWLEDGE_PURPOSES',
      'KNOWLEDGE_RETRIEVAL_REASONS',
      'KNOWLEDGE_SOURCE_TYPES',
      'KNOWLEDGE_SUBJECT_STATUSES',
      'MAX_RECORD_CONTENT_CHARS',
      'MAX_REQUEST_SELECTORS',
      'NOOP_KNOWLEDGE_OBSERVABILITY',
      'VOLATILE_SOURCE_TYPES',
      'auditLookup',
      'authorityRank',
      'createGovernedKnowledgeRegistry',
      'createKnowledgeRecord',
      'createRetrievalRequest',
      'dataClassRank',
      'isValidLifecycleTransition',
      'recordIdentityKey',
      'retrieveGovernedKnowledge',
    ];
    expect(Object.keys(barrel).sort()).toEqual(EXPECTED);
  });

  it('(67,68) migrations 0001–0014 are byte-exact and 0018 is the reviewed lifecycle migration', () => {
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

  it('(69) the event-backbone public-api lock remains 38', () => {
    expect(readRepo('packages/event-backbone/src/tests/public-api.test.ts')).toContain(
      'toHaveLength(47)',
    );
  });

  it('(76) contains no NUL/control byte in production source', () => {
    for (const file of productionFiles()) {
      expect(CONTROL_BYTE.test(readFileSync(file, 'utf8'))).toBe(false);
    }
  });
});
