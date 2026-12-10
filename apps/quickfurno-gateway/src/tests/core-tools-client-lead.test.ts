import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  parseWhatsAppTurn,
  verifyWhatsAppTurnSignature,
  whatsAppTurnSigningInput,
  type WhatsAppTurnV1,
} from '../whatsapp-turn-protocol.js';
const date = '2026-12-10T12:00:00.000Z';
const turn: WhatsAppTurnV1 = {
  protocol: 'qfj.whatsapp.turn',
  version: 1,
  caller: 'quickfurno-core',
  audience: 'qf-jarvis',
  requestId: randomUUID(),
  issuedAt: date,
  conversationId: randomUUID(),
  conversationRevision: 7,
  inboundMessageId: randomUUID(),
  receivedAt: date,
  assignedActor: 'RIYA',
  subjectType: 'client',
  normalizedText: 'Status please',
};
describe('strict signed client lead admission', () => {
  it('preserves the optional client lead only from a valid signed Riya client turn', () => {
    const lead = randomUUID();
    const value = { ...turn, clientLeadId: lead };
    const parsed = parseWhatsAppTurn(value);
    if (parsed === null) throw Error('fixture');
    expect(parsed.clientLeadId).toBe(lead);
    const key = generateKeyPairSync('ed25519');
    const raw = Buffer.from(JSON.stringify(value));
    const keyId = 'core.synthetic';
    const signature = sign(
      null,
      Buffer.from(
        whatsAppTurnSigningInput({
          requestId: parsed.requestId,
          issuedAt: parsed.issuedAt,
          keyId,
          bodyDigest: createHash('sha256').update(raw).digest('base64url'),
        }),
      ),
      key.privateKey,
    ).toString('base64url');
    const args = {
      rawBody: raw,
      turn: parsed,
      keyId,
      signature,
      verificationKeys: [{ keyId, publicKey: key.publicKey }],
      nowMs: Date.parse(date),
      maxClockSkewMs: 30_000,
    };
    expect(verifyWhatsAppTurnSignature(args)).toBe(true);
    const altered = { ...value, clientLeadId: randomUUID() };
    const alteredParsed = parseWhatsAppTurn(altered);
    if (alteredParsed === null) throw Error('fixture');
    expect(
      verifyWhatsAppTurnSignature({
        ...args,
        rawBody: Buffer.from(JSON.stringify(altered)),
        turn: alteredParsed,
      }),
    ).toBe(false);
  });
  it('keeps old turns and refuses wrong actors, subjects, UUIDs or extra fields', () => {
    expect(parseWhatsAppTurn(turn)?.clientLeadId).toBeUndefined();
    for (const over of [
      { assignedActor: 'ANISHA', clientLeadId: randomUUID() },
      { assignedActor: 'AAROHI', clientLeadId: randomUUID() },
      { subjectType: 'vendor', clientLeadId: randomUUID() },
      { clientLeadId: null },
      { clientLeadId: 'not-a-uuid' },
      { clientLeadId: randomUUID(), extra: true },
    ])
      expect(parseWhatsAppTurn({ ...turn, ...over })).toBeNull();
  });
});
