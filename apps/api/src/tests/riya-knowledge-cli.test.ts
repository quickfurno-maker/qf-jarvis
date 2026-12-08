import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  assertRiyaWorkerHoldFile,
  parseRiyaKnowledgeArguments,
  safeRiyaKnowledgeErrorCode,
} from '../riya-release/knowledge-cli.js';
import {
  parseRiyaKnowledgeConfig,
  RiyaKnowledgeError,
} from '../riya-release/knowledge-contract.js';

const head = 'a'.repeat(40);
const common = [
  '--config',
  '/run/secrets/knowledge-publisher.json',
  '--head-sha',
  head,
  '--output-dir',
  '/evidence/preflight',
];
const config = {
  schemaVersion: 1,
  sourceHeadSha: head,
  database: {
    connectionString:
      'postgresql://qf_jarvis_knowledge_ingestor:fixture-password@db.example.invalid:5432/postgres',
    tls: { mode: 'verify-full', caFile: '/run/secrets/database-ca.pem' },
  },
  embedding: {
    endpoint: 'https://api.openai.com/v1/embeddings',
    modelRef: 'text-embedding-3-small',
    executionClass: 'HOSTED',
    credentialFile: '/run/secrets/embedding-production.key',
  },
};

describe('Riya knowledge CLI explicit boundaries', () => {
  it('accepts preflight without corpus or acceptance and refuses legacy approval flags', () => {
    expect(parseRiyaKnowledgeArguments(['preflight', ...common])).toMatchObject({
      command: 'preflight',
      sourceHeadSha: head,
    });
    for (const tail of [
      ['--approve-production', 'true'],
      ['--head-sha', head],
      ['--acceptance-file', '/accept.json'],
      ['--hold-file', '/run/secrets/DISABLE_MODEL'],
    ])
      expect(() => parseRiyaKnowledgeArguments(['preflight', ...common, ...tail])).toThrow(
        'knowledge-cli-arguments-invalid',
      );
  });

  it('requires explicit acceptance, hold and corpus for publication', () => {
    const required = [
      '--corpus-file',
      '/corpus.json',
      '--acceptance-file',
      '/owner.json',
      '--hold-file',
      '/run/secrets/DISABLE_MODEL',
    ];
    expect(parseRiyaKnowledgeArguments(['publish', ...common, ...required]).command).toBe(
      'publish',
    );
    for (let index = 0; index < required.length; index += 2) {
      const incomplete = [...required.slice(0, index), ...required.slice(index + 2)];
      expect(() => parseRiyaKnowledgeArguments(['publish', ...common, ...incomplete])).toThrow();
    }
  });

  it('requires a separately supplied seal and previous pointer for activation', () => {
    const base = [
      'activate',
      ...common,
      '--corpus-file',
      '/corpus.json',
      '--acceptance-file',
      '/owner.json',
      '--hold-file',
      '/run/secrets/DISABLE_MODEL',
    ];
    expect(() => parseRiyaKnowledgeArguments(base)).toThrow();
    expect(() =>
      parseRiyaKnowledgeArguments([...base, '--model-seal-file', '/seal.json']),
    ).toThrow();
    expect(
      parseRiyaKnowledgeArguments([
        ...base,
        '--model-seal-file',
        '/seal.json',
        '--expected-active-revision',
        'NONE',
      ]),
    ).toMatchObject({ command: 'activate', expectedActiveRevision: 'NONE' });
  });

  it('accepts only the release head and fixed hosted embedding descriptor with explicit verified TLS', () => {
    expect(parseRiyaKnowledgeConfig(config, head)).toEqual(config);
    for (const changed of [
      { ...config, sourceHeadSha: 'b'.repeat(40) },
      { ...config, approveProduction: true },
      { ...config, database: { ...config.database, tls: { mode: 'disabled' } } },
      {
        ...config,
        database: {
          ...config.database,
          connectionString: config.database.connectionString.replace('knowledge_ingestor', 'admin'),
        },
      },
      {
        ...config,
        embedding: { ...config.embedding, endpoint: 'https://other.example/embeddings' },
      },
      { ...config, embedding: { ...config.embedding, modelRef: 'text-embedding-3-large' } },
      { ...config, embedding: { ...config.embedding, credentialFile: '/other.key' } },
    ])
      expect(() => parseRiyaKnowledgeConfig(changed, head)).toThrow();
  });

  it('requires a real regular hold file and treats a missing path or directory as absent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qf-riya-knowledge-hold-'));
    try {
      const file = join(dir, 'DISABLE_MODEL');
      expect(() => {
        assertRiyaWorkerHoldFile(undefined);
      }).toThrow('knowledge-worker-hold-required');
      expect(() => {
        assertRiyaWorkerHoldFile(file);
      }).toThrow('knowledge-worker-hold-required');
      expect(() => {
        assertRiyaWorkerHoldFile(dir);
      }).toThrow('knowledge-worker-hold-required');
      writeFileSync(file, '', { flag: 'wx' });
      expect(() => {
        assertRiyaWorkerHoldFile(file);
      }).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('never exposes raw database/provider error messages as receipt or stderr codes', () => {
    const secret = 'postgresql://user:fixture-secret@host/db sk-fixture-token';
    expect(safeRiyaKnowledgeErrorCode(new Error(secret))).toBe('knowledge-command-failed');
    expect(safeRiyaKnowledgeErrorCode(new RiyaKnowledgeError(secret))).toBe(
      'knowledge-command-failed',
    );
    expect(
      safeRiyaKnowledgeErrorCode(new RiyaKnowledgeError('knowledge-worker-hold-required')),
    ).toBe('knowledge-worker-hold-required');
  });
});
