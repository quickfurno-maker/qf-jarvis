import { readFileSync } from 'node:fs';
import type { AnishaV2KnowledgeRecord } from '../../anisha-release/knowledge-adapter-v2.js';

function read(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL('./anisha-v2-20261213/' + name, import.meta.url), 'utf8'),
  ) as unknown;
}

export function readV2Corpus(): AnishaV2KnowledgeRecord[] {
  const raw = readFileSync(
    new URL(
      '../../../../../docs/evaluation/fixtures/anisha-v2-20261213.REVIEW_REQUIRED.json',
      import.meta.url,
    ),
    'utf8',
  );
  const candidate = JSON.parse(raw) as {
    records: AnishaV2KnowledgeRecord[];
  };
  return candidate.records;
}

interface GoldenQuestion {
  id: string;
  agent: string;
  question: string;
  verification: string;
  knowledgeId: string | null;
}

export function readGoldenQuestions(): GoldenQuestion[] {
  const agents = ['anisha', 'riya', 'aarohi'];
  return agents.flatMap((agent) => read(agent + '.v1.json') as GoldenQuestion[]);
}
