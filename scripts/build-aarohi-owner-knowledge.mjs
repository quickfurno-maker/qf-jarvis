#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SOURCE = 'docs/operations/wo-a3-aarohi-knowledge.OWNER_ACCEPTED.md';
const CANDIDATE = 'docs/operations/agent-knowledge/aarohi.v2.REVIEW_REQUIRED.json';
const MANIFEST = 'docs/operations/agent-knowledge/aarohi.v2.CONTENT_SEAL.json';
const sha = (value) => createHash('sha256').update(value, 'utf8').digest('hex');
const revision = 'knowledge.quickfurno.aarohi.owner.v2.20261212';
const ids = [
  'what-we-do',
  'verification',
  'coverage',
  'registration',
  'open-pricing',
  'purchase',
  'stop',
  'team-guidance',
  'lead-speed',
  'lead-credit-return',
];
export function buildAarohiOwnerKnowledge(source) {
  const text = source.replace(/\r\n/g, '\n');
  if (!text.includes('\nStatus: OWNER_ACCEPTED 2026-12-12\n'))
    throw new Error('owner-policy-not-accepted');
  const start = '<!-- aarohi-corpus:start -->\n';
  const end = '\n<!-- aarohi-corpus:end -->';
  if (text.split(start).length !== 2 || text.split(end).length !== 2)
    throw new Error('corpus-marker-invalid');
  const body = text.split(start)[1].split(end)[0];
  const records = body
    .trim()
    .split(/\n\n(?=### )/u)
    .map((block) => {
      const [heading, ...lines] = block.replace(/\n\n/u, '\n').split('\n');
      const id = heading.replace(/^### /u, '');
      if (!/^aarohi\.quickfurno\.v2\.faq\.[a-z-]+$/u.test(id) || lines.length !== 3)
        throw new Error('corpus-record-invalid');
      for (const [i, lang] of ['EN', 'HI', 'HINGLISH'].entries()) {
        const line = lines[i];
        const reply = line.startsWith(lang + ': ') ? line.slice(lang.length + 2) : '';
        if (
          reply.length < 1 ||
          reply.length > 600 ||
          reply.trim() !== reply ||
          /[\p{Cc}\p{Cf}\p{N}\p{Sc}]|\b(?:Core|Riya|owner approval|money back|refund to card)\b/iu.test(
            reply,
          )
        )
          throw new Error('corpus-reply-invalid:' + id);
      }
      return { id, text: lines.join('\n') };
    });
  if (
    JSON.stringify(records.map((r) => r.id)) !==
    JSON.stringify(ids.map((id) => 'aarohi.quickfurno.v2.faq.' + id))
  )
    throw new Error('corpus-inventory-invalid');
  const corpusSha256 = sha(JSON.stringify(records));
  const candidate = {
    schemaVersion: 1,
    agent: 'AAROHI',
    revision,
    reviewStatus: 'REVIEW_REQUIRED',
    defaultEnabled: false,
    recordCount: records.length,
    corpusSha256,
    records,
  };
  const manifest = {
    schemaVersion: 1,
    protocol: 'qfj.aarohi-owner-knowledge-content-seal.v1',
    agent: 'AAROHI',
    revision,
    policyStatus: 'OWNER_ACCEPTED',
    ownerAcceptedAt: '2026-12-12T04:20:00.000Z',
    ownerReviewRef:
      'https://github.com/quickfurno-maker/qf-jarvis/pull/394#issuecomment-7644282534',
    source: SOURCE,
    sourceSha256: sha(text),
    candidate: CANDIDATE,
    corpusSha256,
    recordCount: records.length,
    localizedCopyReviewRequired: true,
    operationalSealIssued: false,
    defaultEnabled: false,
  };
  return { candidate, manifest };
}
const formatted = (value) => JSON.stringify(value, null, 2) + '\n';
function main(args) {
  if (args.length !== 1 || !['--check', '--write'].includes(args[0]))
    throw new Error('usage: --check or --write');
  const result = buildAarohiOwnerKnowledge(readFileSync(resolve(ROOT, SOURCE), 'utf8'));
  for (const [path, value] of [
    [CANDIDATE, result.candidate],
    [MANIFEST, result.manifest],
  ]) {
    const bytes = formatted(value),
      target = resolve(ROOT, path);
    if (args[0] === '--write') writeFileSync(target, bytes, 'utf8');
    else if (readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== bytes)
      throw new Error('generated-artifact-drift:' + path);
  }
  console.log('AAROHI_OWNER_KNOWLEDGE_CONTENT=' + result.candidate.corpusSha256);
  console.log('AAROHI_OWNER_KNOWLEDGE_SERVING=OFF');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));
