import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  VENDOR_SUPPORT_PATHS,
  SUPPORT_ERROR_CODES,
  supportRequests,
  supportResponses,
  supportError,
  verifySupportRequest,
  verifySupportResponse,
} from '../../apps/quickfurno-gateway/dist/vendor-support-contract.js';
const fixture = JSON.parse(
  readFileSync(
    new URL('../../docs/contracts/vendor-support-v1/signed-fixtures.json', import.meta.url),
    'utf8',
  ),
);
const keys = new Map(
  fixture.publicVerificationKeys.map(({ keyId, publicKeyPem }) => [
    keyId,
    { keyId, key: createPublicKey(publicKeyPem) },
  ]),
);
const digest = (raw) => createHash('sha256').update(raw, 'utf8').digest('base64url');
test('fixture keys are public, unique and fixture-only', () => {
  assert.equal(fixture.fixtureOnly, true);
  assert.equal(keys.size, fixture.publicVerificationKeys.length);
  assert.equal(keys.size, 6);
  assert.ok(keys.has('FIXTURE_ADDENDUM_JARVIS_REQUEST_ONLY'));
  assert.ok(keys.has('FIXTURE_ADDENDUM_CORE_RESPONSE_ONLY'));
  assert.equal(fixture.cases.filter((c) => c.name.startsWith('addendum-20261210-')).length, 34);
  for (const { keyId, key } of keys.values()) {
    assert.match(keyId, /^FIXTURE_/u);
    assert.equal(key.type, 'public');
    assert.equal(key.asymmetricKeyType, 'ed25519');
  }
});
test('all endpoint / channel / application error combinations present', () => {
  for (const endpoint of Object.keys(VENDOR_SUPPORT_PATHS))
    for (const channel of ['WHATSAPP', 'VENDOR_DASHBOARD']) {
      const cases = fixture.cases.filter(
        (c) =>
          c.endpoint === endpoint &&
          JSON.parse(c.request.raw).channel === channel &&
          c.expected === 'VALID_SIGNATURE_AND_SCHEMA',
      );
      assert.ok(cases.some((c) => c.response.status < 300));
      for (const code of SUPPORT_ERROR_CODES)
        assert.ok(cases.some((c) => JSON.parse(c.response.raw).error?.code === code));
    }
});
for (const entry of fixture.cases)
  test(entry.name, () => {
    const { endpoint, path, request, response, expected } = entry;
    assert.equal(path, VENDOR_SUPPORT_PATHS[endpoint]);
    const now = Date.parse(entry.verificationTime);
    const reqKey = keys.get(request.headers['x-qfj-key-id']);
    const resKey = keys.get(response.headers['x-qfj-key-id']);
    if (expected === 'REJECT_REQUEST') {
      assert.throws(() =>
        verifySupportRequest(endpoint, request.raw, request.headers, [reqKey], now),
      );
      return;
    }
    const req = verifySupportRequest(endpoint, request.raw, request.headers, [reqKey], now);
    const input = [
      'qfj.vendor-support.request.http.sig.v1',
      'POST',
      path,
      req.caller,
      req.audience,
      req.requestId,
      req.issuedAt,
      reqKey.keyId,
      digest(request.raw),
    ].join('\n');
    assert.ok(
      verify(
        null,
        Buffer.from(input),
        reqKey.key,
        Buffer.from(request.headers['x-qfj-signature'], 'base64url'),
      ),
    );
    if (expected === 'REJECT_RESPONSE') {
      assert.throws(() =>
        verifySupportResponse(
          endpoint,
          req,
          request.raw,
          response.status,
          response.raw,
          response.headers,
          resKey ? [resKey] : [],
          now,
        ),
      );
      return;
    }
    const res = verifySupportResponse(
      endpoint,
      req,
      request.raw,
      response.status,
      response.raw,
      response.headers,
      [resKey],
      now,
    );
    const resInput = [
      'qfj.vendor-support.response.http.sig.v1',
      'POST',
      path,
      req.audience,
      req.caller,
      req.requestId,
      digest(request.raw),
      String(response.status),
      res.issuedAt,
      resKey.keyId,
      digest(response.raw),
    ].join('\n');
    assert.ok(
      verify(
        null,
        Buffer.from(resInput),
        resKey.key,
        Buffer.from(response.headers['x-qfj-response-signature'], 'base64url'),
      ),
    );
    // Unknown fields must never be stripped silently on either side.
    assert.equal(supportRequests[endpoint].safeParse({ ...req, unexpected: true }).success, false);
    assert.equal(
      (response.status < 300 ? supportResponses[endpoint] : supportError).safeParse({
        ...res,
        unexpected: true,
      }).success,
      false,
    );
  });
