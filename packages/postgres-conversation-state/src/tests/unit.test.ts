/**
 * QFJ-P08-B2 — the adapter's pure boundaries (ADR-0077).
 *
 * Everything here runs without a database: error classification and redaction, input validation, row
 * canonicalization, and the vocabulary conformance that keeps this package's private copies honest.
 *
 * The durability, concurrency and idempotency claims are proven against a real PostgreSQL in
 * `postgres.integration.test.ts` — they cannot be proven here, and nothing in this file pretends to.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  RUNTIME_DATA_CLASSES,
  RUNTIME_PARTY_TYPES,
  RUNTIME_SUBJECT_STATUSES,
} from '@qf-jarvis/agent-runtime';
import {
  CONVERSATION_CONTROL_ACTIONS_FROZEN,
  CONVERSATION_CONTROL_OUTCOMES_FROZEN,
  CONVERSATION_CONTROL_REASONS_FROZEN,
} from '@qf-jarvis/conversation-control';

import * as barrel from '../index.js';
import {
  POSTGRES_CONVERSATION_STATE_ERROR_CODES,
  PostgresConversationStateError,
  createPostgresConversationStateAdapter,
} from '../index.js';
import { classifyDatabaseError } from '../contracts/errors.js';
import { canonicalizeCommandRow, canonicalizeStateRow, isSameCommand } from '../internal/rows.js';
import {
  DATA_CLASSES,
  PARTY_TYPES,
  SUBJECT_STATUSES,
  isCanonicalInstant,
  parseBigintRevision,
  toCanonicalInstant,
} from '../internal/validation.js';

const PKG_DIR = new URL('../../', import.meta.url);
const REPO_ROOT = new URL('../../../../', import.meta.url);
const AT = '2026-08-01T00:00:00.000Z';

function stateRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tenant_id: 'tenant.a',
    conversation_id: 'conv.1',
    revision: '3',
    party_type: 'CLIENT',
    data_class: 'HOSTED_ALLOWED',
    human_takeover: false,
    ai_paused: false,
    cancelled: false,
    subject_status: 'clear',
    subject_ref: null,
    observed_at: '2026-07-25T00:00:00Z',
    ...over,
  };
}

function commandRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tenant_id: 'tenant.a',
    command_id: 'ctrl.1',
    conversation_id: 'conv.1',
    control_version: 1,
    expected_revision: '3',
    action: 'TAKE_OWNERSHIP',
    operator_ref: 'op.1',
    reason_ref: null,
    issued_at: new Date(AT),
    outcome: 'APPLIED',
    reason: 'applied',
    observed_revision: '3',
    resulting_revision: '4',
    resulting_human_takeover: true,
    resulting_ai_paused: true,
    record_version: 1,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Vocabulary conformance — the private copies must not drift.
// ---------------------------------------------------------------------------

describe('private vocabularies match their governed originals', () => {
  it('mirrors the agent-runtime party, data-class and subject-status vocabularies exactly', () => {
    // These are duplicated so the package keeps no PRODUCTION dependency on agent-runtime. That is
    // only safe if drift fails loudly, which is what this asserts.
    //
    // `PROSPECT` joined both sides with migration `0014` (ADR-0150 §2a), so this is an exact mirror
    // again. Drift still fails loudly, which is the only thing that makes the duplication safe.
    expect([...PARTY_TYPES]).toEqual([...RUNTIME_PARTY_TYPES]);
    expect([...DATA_CLASSES]).toEqual([...RUNTIME_DATA_CLASSES]);
    expect([...SUBJECT_STATUSES]).toEqual([...RUNTIME_SUBJECT_STATUSES]);
  });

  it('the migration CHECK constraints name exactly those vocabularies', () => {
    // The EFFECTIVE constraint, not one file's version of it. `0008` wrote the original three-value
    // party CHECK and `0014` (ADR-0150 §2a) widened it to four, so reading `0008` alone would now
    // report a `PROSPECT` gap that the applied schema does not have. Both are read, in order.
    const migration = (name: string): string =>
      readFileSync(
        fileURLToPath(
          new URL(`packages/event-backbone/src/persistence/migrations/${name}`, REPO_ROOT),
        ),
        'utf8',
      );
    const control = migration('0008_conversation_control_persistence.sql');
    const prospect = migration('0014_conversation_prospect_party_type.sql');
    const sql = [control, prospect].join('\n');

    for (const value of [
      ...RUNTIME_PARTY_TYPES,
      ...RUNTIME_DATA_CLASSES,
      ...RUNTIME_SUBJECT_STATUSES,
    ]) {
      expect(sql).toContain(`'${value}'`);
    }

    // And `0014` is narrow: it widens the party CHECK and touches nothing else. A migration that also
    // granted a privilege or added a column would be a very different review.
    //
    // STATEMENTS only: `0014`'s header explains what it does not do, and a scan over prose would read
    // that explanation as the thing it forbids.
    const statements = prospect
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(statements).toContain('conversation_runtime_state_party_type_known');
    expect(statements).toContain(
      "CHECK (party_type IN ('CLIENT', 'VENDOR', 'PROSPECT', 'UNKNOWN'))",
    );
    // A WIDENING, and provably not a removal. Naming the constraint and quoting the new CHECK is not
    // enough on its own: a migration that only DROPPED the constraint, with the widened text left in a
    // comment or a dead clause, would satisfy both assertions above and leave the column accepting any
    // string forever. So the ADD is required, and exactly one DROP and one ADD are permitted.
    expect(statements).toContain('ADD CONSTRAINT');
    expect(statements.match(/ADD CONSTRAINT/g)).toHaveLength(1);
    expect(statements.match(/DROP CONSTRAINT/g)).toHaveLength(1);
    expect(statements.indexOf('DROP CONSTRAINT')).toBeLessThan(
      statements.indexOf('ADD CONSTRAINT'),
    );
    for (const forbidden of [
      'GRANT',
      'REVOKE',
      'CREATE TABLE',
      'ADD COLUMN',
      'DROP COLUMN',
      'CREATE INDEX',
      'UPDATE ',
      'DELETE ',
      'INSERT ',
      'SET DEFAULT',
      'rm_communication_state',
    ]) {
      expect({ forbidden, present: statements.includes(forbidden) }).toEqual({
        forbidden,
        present: false,
      });
    }
    for (const value of [
      ...CONVERSATION_CONTROL_ACTIONS_FROZEN,
      ...CONVERSATION_CONTROL_OUTCOMES_FROZEN,
      ...CONVERSATION_CONTROL_REASONS_FROZEN,
    ]) {
      expect(sql).toContain(`'${value}'`);
    }
  });
});

// ---------------------------------------------------------------------------
// Errors.
// ---------------------------------------------------------------------------

describe('the error contract', () => {
  it('exposes exactly seven codes with fixed, content-free messages', () => {
    expect([...POSTGRES_CONVERSATION_STATE_ERROR_CODES]).toEqual([
      'invalid-input',
      'state-not-found',
      'provisioning-conflict',
      'command-conflict',
      'repository-invariant',
      'database-unavailable',
      'schema-incompatible',
    ]);
    expect(Object.isFrozen(POSTGRES_CONVERSATION_STATE_ERROR_CODES)).toBe(true);
    for (const code of POSTGRES_CONVERSATION_STATE_ERROR_CODES) {
      const message = new PostgresConversationStateError(code).message;
      expect(message.length).toBeGreaterThan(0);
      // No identifier, no SQL, no driver vocabulary.
      expect(message).not.toMatch(/select|insert|update|constraint|relation|column|pg_|tenant\./i);
    }
  });

  it('classifies SQLSTATEs without ever surfacing the driver error', () => {
    const cases: readonly [string, string][] = [
      ['08006', 'database-unavailable'],
      ['08003', 'database-unavailable'],
      ['53300', 'database-unavailable'],
      ['57P01', 'database-unavailable'],
      ['40001', 'database-unavailable'],
      ['40P01', 'database-unavailable'],
      ['42P01', 'schema-incompatible'],
      ['42703', 'schema-incompatible'],
      ['42883', 'schema-incompatible'],
      ['23514', 'repository-invariant'],
      ['23503', 'repository-invariant'],
      ['23505', 'repository-invariant'],
    ];
    for (const [sqlState, expected] of cases) {
      const raw = Object.assign(new Error('duplicate key value violates unique constraint "x"'), {
        code: sqlState,
        table: 'conversation_runtime_state',
        constraint: 'conversation_runtime_state_pk',
        detail: 'Key (tenant_id, conversation_id)=(tenant.secret, conv.secret) already exists.',
      });
      const classified = classifyDatabaseError(raw);
      expect(classified.code, sqlState).toBe(expected);
      // The whole point: nothing from the driver reaches the message.
      expect(classified.message).not.toContain('tenant.secret');
      expect(classified.message).not.toContain('conversation_runtime_state');
      expect(classified.message).not.toContain('duplicate key');
    }
  });

  it('passes an adapter error through rather than re-classifying it', () => {
    const original = new PostgresConversationStateError('command-conflict');
    expect(classifyDatabaseError(original)).toBe(original);
  });

  it('treats an unrecognised throw as database-unavailable', () => {
    expect(classifyDatabaseError(new Error('socket hang up')).code).toBe('database-unavailable');
    expect(classifyDatabaseError('nope').code).toBe('database-unavailable');
  });
});

// ---------------------------------------------------------------------------
// Value parsing.
// ---------------------------------------------------------------------------

describe('BIGINT and TIMESTAMPTZ handling', () => {
  it('parses only revisions a JavaScript number represents exactly', () => {
    // `pg` returns BIGINT as a STRING precisely because the range exceeds a safe integer. Coercing
    // blindly would round a revision, and a revision that rounds compares equal when it should not.
    expect(parseBigintRevision('0')).toBe(0);
    expect(parseBigintRevision('9007199254740991')).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseBigintRevision(7)).toBe(7);
    for (const bad of ['9007199254740993', '-1', '1.5', 'x', '', null, undefined, 1.5, -1]) {
      expect(parseBigintRevision(bad), String(bad)).toBeUndefined();
    }
  });

  it('renders a TIMESTAMPTZ back to the exact canonical UTC millisecond form', () => {
    expect(toCanonicalInstant(new Date(AT))).toBe(AT);
    expect(isCanonicalInstant(toCanonicalInstant(new Date(AT)) ?? '')).toBe(true);
    for (const bad of [AT, '2026-08-01', 7, null, undefined, new Date('nope')]) {
      expect(toCanonicalInstant(bad)).toBeUndefined();
    }
  });
});

// ---------------------------------------------------------------------------
// Row canonicalization.
// ---------------------------------------------------------------------------

describe('state row canonicalization', () => {
  it('rebuilds a frozen state and maps SQL NULL subject_ref to undefined', () => {
    const state = canonicalizeStateRow(stateRow());
    expect(Object.isFrozen(state)).toBe(true);
    expect(state.revision).toBe(3);
    expect(state.subjectRef).toBeUndefined();
    expect(state.observedAt).toBe('2026-07-25T00:00:00Z');
    expect(canonicalizeStateRow(stateRow({ subject_ref: 'subject.opaque' })).subjectRef).toBe(
      'subject.opaque',
    );
  });

  it('refuses a row that could not have come from migration 0008', () => {
    // "The CHECK constraints prevent that" is a claim about a schema this process did not verify.
    const bad: readonly [string, Record<string, unknown>][] = [
      ['unsafe revision', stateRow({ revision: '9007199254740993' })],
      ['negative revision', stateRow({ revision: '-1' })],
      ['unknown party', stateRow({ party_type: 'SUPPLIER' })],
      ['unknown data class', stateRow({ data_class: 'PUBLIC' })],
      ['unknown subject status', stateRow({ subject_status: 'fine' })],
      ['non-boolean flag', stateRow({ human_takeover: 'yes' })],
      ['wildcard tenant', stateRow({ tenant_id: '*' })],
      ['prose observed_at', stateRow({ observed_at: 'last tuesday' })],
      ['prose subject_ref', stateRow({ subject_ref: 'Jane Smith' })],
    ];
    for (const [label, row] of bad) {
      expect(() => canonicalizeStateRow(row), label).toThrow(PostgresConversationStateError);
    }
    expect(() => canonicalizeStateRow(null)).toThrow(PostgresConversationStateError);
  });
});

describe('command row canonicalization', () => {
  it('rebuilds a frozen decision and audit record', () => {
    const record = canonicalizeCommandRow(commandRow());
    expect(Object.isFrozen(record.decision)).toBe(true);
    expect(Object.isFrozen(record.decision.nextState)).toBe(true);
    expect(Object.isFrozen(record.decision.auditRecord)).toBe(true);
    expect(record.decision.outcome).toBe('APPLIED');
    expect(record.decision.nextState.revision).toBe(4);
    expect(record.decision.auditRecord.issuedAt).toBe(AT);
    expect('reasonRef' in record.decision.auditRecord).toBe(false);
  });

  it('carries reasonRef only when the stored row had one', () => {
    const withRef = canonicalizeCommandRow(commandRow({ reason_ref: 'reason.x' }));
    expect(withRef.decision.auditRecord.reasonRef).toBe('reason.x');
    expect(withRef.identity.reasonRef).toBe('reason.x');
    expect(canonicalizeCommandRow(commandRow()).identity.reasonRef).toBeUndefined();
  });

  it('refuses durable evidence that contradicts itself', () => {
    const bad: readonly [string, Record<string, unknown>][] = [
      ['wrong outcome/reason pair', commandRow({ reason: 'already-satisfied' })],
      ['APPLIED without a bump', commandRow({ resulting_revision: '3' })],
      ['APPLIED post-state a TAKE cannot produce', commandRow({ resulting_human_takeover: false })],
      [
        'RELEASE that resumed AI',
        commandRow({
          action: 'RELEASE_OWNERSHIP',
          resulting_human_takeover: false,
          resulting_ai_paused: false,
        }),
      ],
      [
        'mismatch while revisions agree',
        commandRow({ outcome: 'REFUSED', reason: 'revision-mismatch', resulting_revision: '3' }),
      ],
      [
        'takeover-active on a non-RESUME action',
        commandRow({
          outcome: 'REFUSED',
          reason: 'human-takeover-active',
          resulting_revision: '3',
          resulting_human_takeover: true,
          resulting_ai_paused: true,
        }),
      ],
      [
        'exhausted below the ceiling',
        commandRow({
          outcome: 'REFUSED',
          reason: 'revision-exhausted',
          resulting_revision: '3',
        }),
      ],
      ['foreign control version', commandRow({ control_version: 2 })],
      ['foreign record version', commandRow({ record_version: 2 })],
      ['non-canonical issued_at', commandRow({ issued_at: AT })],
    ];
    for (const [label, row] of bad) {
      expect(() => canonicalizeCommandRow(row), label).toThrow(PostgresConversationStateError);
    }
  });

  it('accepts every legitimate outcome/reason pairing', () => {
    const MAX = String(Number.MAX_SAFE_INTEGER);
    const good: readonly Record<string, unknown>[] = [
      commandRow(),
      commandRow({
        outcome: 'NO_CHANGE',
        reason: 'already-satisfied',
        resulting_revision: '3',
      }),
      commandRow({
        outcome: 'REFUSED',
        reason: 'revision-mismatch',
        observed_revision: '9',
        resulting_revision: '9',
        resulting_human_takeover: false,
        resulting_ai_paused: false,
      }),
      commandRow({
        action: 'RESUME_AI',
        outcome: 'REFUSED',
        reason: 'human-takeover-active',
        resulting_revision: '3',
        resulting_human_takeover: true,
        // Deliberately NOT paused: ADR-0074 accepts takeover-without-pause and RESUME still refuses.
        resulting_ai_paused: false,
      }),
      commandRow({
        outcome: 'REFUSED',
        reason: 'revision-exhausted',
        expected_revision: MAX,
        observed_revision: MAX,
        resulting_revision: MAX,
        resulting_human_takeover: false,
        resulting_ai_paused: false,
      }),
    ];
    for (const row of good) {
      expect(() => canonicalizeCommandRow(row)).not.toThrow();
    }
  });
});

describe('exact-duplicate identity comparison', () => {
  const command = {
    controlVersion: 1 as const,
    commandId: 'ctrl.1',
    conversationId: 'conv.1',
    expectedRevision: 3,
    action: 'TAKE_OWNERSHIP' as const,
    operatorRef: 'op.1',
    issuedAt: AT,
  };

  it('treats an absent reasonRef and a supplied one as different commands', () => {
    // Different intents, not a formatting difference.
    const stored = canonicalizeCommandRow(commandRow()).identity;
    expect(isSameCommand(stored, command)).toBe(true);
    expect(isSameCommand(stored, { ...command, reasonRef: 'reason.x' })).toBe(false);

    const storedWithRef = canonicalizeCommandRow(commandRow({ reason_ref: 'reason.x' })).identity;
    expect(isSameCommand(storedWithRef, command)).toBe(false);
    expect(isSameCommand(storedWithRef, { ...command, reasonRef: 'reason.x' })).toBe(true);
    expect(isSameCommand(storedWithRef, { ...command, reasonRef: 'reason.y' })).toBe(false);
  });

  it('compares every other pure command field', () => {
    const stored = canonicalizeCommandRow(commandRow()).identity;
    for (const over of [
      { conversationId: 'conv.OTHER' },
      { expectedRevision: 4 },
      { action: 'PAUSE_AI' as const },
      { operatorRef: 'op.other' },
      { issuedAt: '2026-08-02T00:00:00.000Z' },
    ]) {
      expect(isSameCommand(stored, { ...command, ...over })).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// Input validation — nothing reaches the database.
// ---------------------------------------------------------------------------

describe('input validation happens before any SQL', () => {
  /** A pool that fails the test if it is ever touched. */
  const forbiddenPool = {
    query: () => {
      throw new Error('the database must not be reached for invalid input');
    },
    connect: () => {
      throw new Error('the database must not be reached for invalid input');
    },
  } as unknown as Parameters<typeof createPostgresConversationStateAdapter>[0]['pool'];

  const adapter = createPostgresConversationStateAdapter({ pool: forbiddenPool });

  it('rejects an invalid key on read', async () => {
    for (const key of [
      { tenantId: '', conversationId: 'conv.1' },
      { tenantId: '*', conversationId: 'conv.1' },
      { tenantId: 'latest', conversationId: 'conv.1' },
      { tenantId: 'has space', conversationId: 'conv.1' },
      { tenantId: 'tenant.a', conversationId: '' },
      { tenantId: 'tenant.a', conversationId: 'a'.repeat(129) },
    ]) {
      await expect(adapter.read(key)).rejects.toMatchObject({ code: 'invalid-input' });
    }
    await expect(
      adapter.read(undefined as unknown as { tenantId: string; conversationId: string }),
    ).rejects.toMatchObject({ code: 'invalid-input' });
  });

  it('rejects invalid provisioning input, including a defaulted Core fact', async () => {
    const base = {
      tenantId: 'tenant.a',
      conversationId: 'conv.1',
      partyType: 'CLIENT',
      dataClass: 'HOSTED_ALLOWED',
      cancelled: false,
      subjectStatus: 'clear',
      observedAt: AT,
    };
    for (const over of [
      { partyType: 'SUPPLIER' },
      { dataClass: 'PUBLIC' },
      { subjectStatus: 'fine' },
      { cancelled: 'no' as unknown as boolean },
      { observedAt: 'last tuesday' },
      { subjectRef: 'Jane Smith' },
      { tenantId: '*' },
    ]) {
      await expect(adapter.provision({ ...base, ...over })).rejects.toMatchObject({
        code: 'invalid-input',
      });
    }
  });

  it('rejects a command whose conversation disagrees with the key', async () => {
    await expect(
      adapter.applyControlCommand(
        { tenantId: 'tenant.a', conversationId: 'conv.1' },
        {
          controlVersion: 1,
          commandId: 'ctrl.1',
          conversationId: 'conv.OTHER',
          expectedRevision: 0,
          action: 'TAKE_OWNERSHIP',
          operatorRef: 'op.1',
          issuedAt: AT,
        },
      ),
    ).rejects.toMatchObject({ code: 'invalid-input' });
  });

  /**
   * A MATERIALIZED command is not evidence of anything.
   *
   * `ConversationControlCommand` is a structural interface, so an untyped caller, a JSON body or a
   * value that crossed a worker boundary all arrive as a plain object TypeScript never inspected.
   * The pure reducer does revalidate — but only at step 3, after the ledger lookup and the row lock
   * have already gone to the database. Everything below must be refused before a connection is even
   * requested, which the counting pool makes a measurement rather than an inference.
   */
  const KEY = { tenantId: 'tenant.a', conversationId: 'conv.1' };
  const VALID = {
    controlVersion: 1,
    commandId: 'ctrl.1',
    conversationId: 'conv.1',
    expectedRevision: 0,
    action: 'TAKE_OWNERSHIP',
    operatorRef: 'op.1',
    issuedAt: AT,
  };

  function countingAdapter(): {
    readonly adapter: ReturnType<typeof createPostgresConversationStateAdapter>;
    touches: () => number;
  } {
    let touched = 0;
    const pool = {
      query: () => {
        touched += 1;
        throw new Error('unreachable for invalid input');
      },
      connect: () => {
        touched += 1;
        throw new Error('unreachable for invalid input');
      },
    } as unknown as Parameters<typeof createPostgresConversationStateAdapter>[0]['pool'];
    return { adapter: createPostgresConversationStateAdapter({ pool }), touches: () => touched };
  }

  it('refuses an unknown action before any SQL', async () => {
    const { adapter: counting, touches } = countingAdapter();
    for (const action of ['ASSIGN', 'APPROVE', 'SEND', 'take_ownership', 'RESUME', '']) {
      await expect(
        counting.applyControlCommand(KEY, { ...VALID, action } as never),
      ).rejects.toMatchObject({ code: 'invalid-input' });
    }
    expect(touches()).toBe(0);
  });

  it('refuses a non-canonical or impossible issuedAt before any SQL', async () => {
    const { adapter: counting, touches } = countingAdapter();
    for (const issuedAt of [
      '2026-08-01T00:00:00Z', // second precision
      '2026-08-01T00:00:00.000+00:00', // offset form
      '2026-08-01T00:00:00.000', // no zone
      '2026-08-01 00:00:00.000Z', // space separator
      '2026-08-01T00:00:00.0000Z', // microseconds
      // Shaped correctly and still not a date. `Date.parse` rolls these over silently, so the
      // round-trip check is the only thing that catches them.
      '2026-02-30T00:00:00.000Z',
      '2026-13-01T00:00:00.000Z',
      '2026-08-32T00:00:00.000Z',
      'not-an-instant',
      '',
    ]) {
      await expect(
        counting.applyControlCommand(KEY, { ...VALID, issuedAt } as never),
      ).rejects.toMatchObject({ code: 'invalid-input' });
    }
    expect(touches()).toBe(0);
  });

  it('refuses an unknown own key before any SQL', async () => {
    // An extra key is how a content-free contract stops being content-free.
    const { adapter: counting, touches } = countingAdapter();
    for (const extra of [
      { message: 'the customer sounded upset' },
      { note: 'x' },
      { tenantId: 'tenant.a' },
      { recordVersion: 1 },
    ]) {
      await expect(
        counting.applyControlCommand(KEY, { ...VALID, ...extra } as never),
      ).rejects.toMatchObject({ code: 'invalid-input' });
    }
    // A MISSING required key is equally refused; the key set is exact in both directions.
    for (const missing of [
      'controlVersion',
      'commandId',
      'conversationId',
      'expectedRevision',
      'action',
      'operatorRef',
      'issuedAt',
    ]) {
      const partial: Record<string, unknown> = { ...VALID };
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete partial[missing];
      await expect(counting.applyControlCommand(KEY, partial as never)).rejects.toMatchObject({
        code: 'invalid-input',
      });
    }
    expect(touches()).toBe(0);
  });

  it('refuses a foreign controlVersion, a bad revision and an inherited object before any SQL', async () => {
    const { adapter: counting, touches } = countingAdapter();
    for (const over of [
      { controlVersion: 2 },
      { controlVersion: '1' },
      { expectedRevision: -1 },
      { expectedRevision: 1.5 },
      { expectedRevision: Number.NaN },
      { expectedRevision: Number.MAX_SAFE_INTEGER + 2 },
      { commandId: 'latest' },
      { operatorRef: '*' },
      { reasonRef: 'has space' },
    ]) {
      await expect(
        counting.applyControlCommand(KEY, { ...VALID, ...over } as never),
      ).rejects.toMatchObject({ code: 'invalid-input' });
    }

    // A prototype-carrying object supplies the fields through inheritance, which is a different
    // object than the one whose own keys were checked.
    const inherited = Object.create(VALID) as Record<string, unknown>;
    await expect(counting.applyControlCommand(KEY, inherited as never)).rejects.toMatchObject({
      code: 'invalid-input',
    });
    for (const value of [null, undefined, 'x', 7, [VALID], new Date()]) {
      await expect(counting.applyControlCommand(KEY, value as never)).rejects.toMatchObject({
        code: 'invalid-input',
      });
    }
    expect(touches()).toBe(0);
  });

  it('still accepts a valid canonical command, and only then reaches the database', async () => {
    // The control for every refusal above: a legitimate command DOES get as far as a connection,
    // so the checks are refusing malformed input rather than refusing everything.
    const { adapter: counting, touches } = countingAdapter();
    await expect(counting.applyControlCommand(KEY, VALID as never)).rejects.toMatchObject({
      code: 'database-unavailable',
    });
    expect(touches()).toBe(1);
    // `reasonRef` is optional, not forbidden.
    await expect(
      counting.applyControlCommand(KEY, { ...VALID, reasonRef: 'reason.escalation' } as never),
    ).rejects.toMatchObject({ code: 'database-unavailable' });
    expect(touches()).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// API surface and containment.
// ---------------------------------------------------------------------------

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

function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('API surface, dependencies and containment', () => {
  it('publishes exactly three root runtime symbols and no default export', () => {
    expect(Object.keys(barrel).sort()).toEqual([
      'POSTGRES_CONVERSATION_STATE_ERROR_CODES',
      'PostgresConversationStateError',
      'createPostgresConversationStateAdapter',
    ]);
    expect(Object.keys(barrel)).toHaveLength(3);
    expect('default' in barrel).toBe(false);
  });

  it('locks the type-export count at four', () => {
    const source = readFileSync(fileURLToPath(new URL('src/index.ts', PKG_DIR)), 'utf8');
    const names = [...source.matchAll(/export type \{([\s\S]*?)\}/g)].flatMap((match) =>
      (match[1] ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0),
    );
    expect([...new Set(names)].sort()).toEqual([
      'PostgresConversationStateAdapter',
      'PostgresConversationStateErrorCode',
      'TrustedConversationStateProvisioningInput',
      'TrustedConversationStateProvisioningResult',
    ]);
  });

  it('declares exactly the intended production and dev dependencies', () => {
    const manifest = JSON.parse(
      readFileSync(fileURLToPath(new URL('package.json', PKG_DIR)), 'utf8'),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    // PRODUCTION: the reducer, the M5 type contracts, and the driver. Nothing else.
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual([
      '@qf-jarvis/conversation-control',
      '@qf-jarvis/jarvis-runtime',
      'pg',
    ]);
    // DEV only: vocabulary conformance and the real-DB migration harness.
    expect(Object.keys(manifest.devDependencies ?? {}).sort()).toEqual([
      '@qf-jarvis/agent-runtime',
      '@qf-jarvis/event-backbone',
      '@types/pg',
    ]);
    expect(manifest.dependencies?.['pg']).toBe('8.22.0');
  });

  it('imports no dev-only package from production source', () => {
    // The build config already omits them as project references; this makes the rule visible.
    for (const file of productionFiles()) {
      const code = withoutComments(readFileSync(file, 'utf8'));
      expect(code).not.toMatch(/from '@qf-jarvis\/event-backbone/);
      expect(code).not.toMatch(/from '@qf-jarvis\/agent-runtime/);
    }
  });

  it('reads no environment and starts nothing in production source', () => {
    for (const file of productionFiles()) {
      const code = withoutComments(readFileSync(file, 'utf8'));
      // DATABASE_URL lives in the test harness alone.
      expect(code).not.toMatch(/process\.env/);
      expect(code).not.toMatch(/DATABASE_URL/);
      expect(code).not.toMatch(/new\s+Pool\s*\(/);
      expect(code).not.toMatch(/\bfetch\s*\(/);
      expect(code).not.toMatch(/setInterval|setTimeout/);
      expect(code).not.toMatch(/Date\.now|Math\.random/);
      // No module-level store.
      const topLevel = code.split('\n').filter((line) => /^[A-Za-z]/.test(line));
      expect(topLevel.some((line) => /=\s*new\s+(Map|Set|WeakMap|WeakSet)/.test(line))).toBe(false);
    }
  });

  it('exposes no operations projection, Core synchronization, consent or approval surface', () => {
    for (const file of productionFiles()) {
      const code = withoutComments(readFileSync(file, 'utf8'));
      expect(code).not.toMatch(/readOperationsProjection/);
      expect(code).not.toMatch(
        /\b(consent|optOut|suppression|approval|entitlement|payment|refund)\b/i,
      );
      expect(code).not.toMatch(/\bcoreAutomation\b|whatsapp|groq/i);
      expect(code).not.toMatch(/\b(send|deliver|execute|authorize|dispatch)\s*\(/);
    }
    expect(
      'readOperationsProjection' in
        createPostgresConversationStateAdapter({
          pool: { query: () => undefined } as unknown as Parameters<
            typeof createPostgresConversationStateAdapter
          >[0]['pool'],
        }),
    ).toBe(false);
  });

  it('exposes exactly the four port methods', () => {
    const adapter = createPostgresConversationStateAdapter({
      pool: { query: () => undefined } as unknown as Parameters<
        typeof createPostgresConversationStateAdapter
      >[0]['pool'],
    });
    // QFJ-P08-B3 (ADR-0078) adds `assertReady`, the non-mutating startup probe. Still an EXACT set
    // match, and still nothing that sends, delivers, executes, migrates or authorizes.
    expect(Object.keys(adapter).sort()).toEqual([
      'applyControlCommand',
      'assertReady',
      'provision',
      'read',
    ]);
    expect(Object.isFrozen(adapter)).toBe(true);
    const surface = adapter as unknown as Record<string, unknown>;
    for (const forbidden of [
      'migrate',
      'createSchema',
      'send',
      'deliver',
      'execute',
      'authorize',
      'readOperationsProjection',
    ]) {
      expect(surface[forbidden], forbidden).toBeUndefined();
    }
  });

  it('locks the complete migration ledger through 0016', () => {
    const dir = fileURLToPath(
      new URL('packages/event-backbone/src/persistence/migrations/', REPO_ROOT),
    );
    expect(
      readdirSync(dir)
        .filter((f) => f.endsWith('.sql'))
        .sort(),
    ).toEqual([
      '0001_event_log.sql',
      '0002_event_runtime_grants.sql',
      '0003_ingestion_rejection_and_event_conflict.sql',
      '0004_projection_foundation.sql',
      '0005_projection_event_positions.sql',
      '0006_projection_failure_operations.sql',
      '0007_subject_activity_projection.sql',
      '0008_conversation_control_persistence.sql',
      '0009_durable_approval_queue.sql',
      '0010_execution_replay_claim.sql',
      '0011_riya_conversation_continuity.sql',
      // RWC-P8 (ADR-0104): the ONE authorized addition, repository and LOCAL/CI only.
      '0012_riya_logical_turn_idempotency.sql',
      '0013_communication_state_projection.sql',
      '0014_conversation_prospect_party_type.sql',
      '0015_correlation_timeline_projection.sql',
      '0016_client_lifetime_projection.sql',
      '0017_quickfurno_durable_turn_spool.sql',
      '0018_scale_phase09_data_lifecycle.sql',
      '0019_scale_phase12_horizontal_worker_ordering.sql',
      '0020_scale_phase14_trace_context.sql',
      '0021_vendor_support_turn_binding.sql',
      '0022_core_tools_client_lead_binding.sql',
    ]);
  });

  it('the migration grants no UPDATE on any Core-derived column', () => {
    const sql = readFileSync(
      fileURLToPath(
        new URL(
          'packages/event-backbone/src/persistence/migrations/0008_conversation_control_persistence.sql',
          REPO_ROOT,
        ),
      ),
      'utf8',
    );
    // The column-level UPDATE grant names exactly the four operator-owned columns. A future Core
    // synchronization path needs its own separately governed grant.
    expect(sql).toContain('GRANT UPDATE (revision, human_takeover, ai_paused, observed_at)');
    expect(sql).not.toMatch(/GRANT UPDATE \([^)]*party_type/);
    expect(sql).not.toMatch(/GRANT UPDATE \([^)]*data_class/);
    expect(sql).not.toMatch(/GRANT UPDATE \([^)]*subject_/);
    expect(sql).not.toMatch(/GRANT UPDATE \([^)]*cancelled/);
    expect(sql).not.toMatch(/GRANT (DELETE|TRUNCATE)|,\s*DELETE|,\s*TRUNCATE/);
    // No conversation-only unique index would silently re-impose global uniqueness.
    expect(sql).not.toMatch(/UNIQUE\s*\(\s*conversation_id\s*\)/);
  });
});
