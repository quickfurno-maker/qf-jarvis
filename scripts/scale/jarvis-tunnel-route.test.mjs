// Synthetic route proofs only. No host Docker, network, DNS, Access tokens or production files.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  configPort,
  renderSlot,
  parseSettings,
  slotPort,
  checkRuleOutput,
  verifyLocalRedirect,
  verifyAccessRedirect,
  verifyConnectorShape,
  probeEdgeAndLocal,
  switchRoute,
} from '../../deploy/phase15/jarvis-tunnel-route.mjs';

const settings = parseSettings({
  schemaVersion: 1,
  teamName: 'synthetic-team',
  audTag: 'a'.repeat(64),
  metricsPort: 20241,
  configPath: '/etc/cloudflared/config.yml',
});
const config =
  'tunnel: synthetic-tunnel\ncredentials-file: /synthetic/credentials.json\nmetrics: 127.0.0.1:20241\n' +
  readFileSync(
    new URL('../../deploy/phase15/jarvis-tunnel-ingress.example.yml', import.meta.url),
    'utf8',
  )
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .replace('REPLACE_WITH_ACCESS_TEAM', settings.teamName)
    .replace('REPLACE_WITH_JARVIS_ACCESS_AUDIENCE', settings.audTag);
const green = config.replace('http://127.0.0.1:3201', 'http://127.0.0.1:3202');
const access =
  '302\nhttps://synthetic-team.cloudflareaccess.com/cdn-cgi/access/login/jarvis.quickfurno.in?fixture=1';
const local = '307\nhttp://127.0.0.1:3201/login';
test('blue-green rewrite changes only the exact JARVIS service; reverse and no-op are byte-identical', () => {
  assert.equal(configPort(config, settings), 3201);
  assert.equal(renderSlot(config, settings, 'green'), green);
  assert.equal(renderSlot(green, settings, 'blue'), config);
  assert.equal(renderSlot(green, settings, 'green'), green);
  assert.equal(configPort(green, settings), 3202);
  assert.throws(() => slotPort('other'));
});
test('unreviewed ingress, missing Access verification, changed VOX, gateway, or metrics refuse before rewrite', () => {
  for (const changed of [
    config.replace('required: true', 'required: false'),
    config.replace('teamName: synthetic-team', 'teamName: another-team'),
    config.replace('a'.repeat(64), 'b'.repeat(64)),
    config.replace('3325', '3326'),
    config.replace('3201', '3100'),
    config.replace('jarvis.quickfurno.in', 'gateway.jarvis.quickfurno.in'),
    config.replace('http_status:404', 'http_status:200'),
    config.replace('metrics: 127.0.0.1:20241', 'metrics: 0.0.0.0:20241'),
    config.replace(
      'ingress:\n',
      'ingress:\n  - hostname: other.invalid\n    service: http://127.0.0.1:4321\n',
    ),
    'ingress:\n' + config,
    config + 'unreviewed: true\n',
  ])
    assert.throws(() => renderSlot(changed, settings, 'green'), /REFUSED/u);
});
test('owner mode record is strict and cannot carry arbitrary ports, paths, or token fields', () => {
  for (const change of [
    { teamName: 'https://wrong.invalid' },
    { audTag: 'placeholder' },
    { metricsPort: 3201 },
    { metricsPort: 65536 },
    { schemaVersion: 2 },
    { configPath: '/etc/../config.yml' },
    { configPath: 'relative' },
    { token: 'not-allowed' },
  ])
    assert.throws(() => parseSettings({ ...settings, ...change }), /REFUSED/u);
});
test('explicit locally managed command and read-only exact file or directory bind required', () => {
  const args = ['tunnel', '--config', settings.configPath, 'run'];
  const file = {
    Type: 'bind',
    RW: false,
    Source: '/srv/qf-tunnel/config.yml',
    Destination: settings.configPath,
  };
  const dir = {
    Type: 'bind',
    RW: false,
    Source: '/srv/qf-tunnel',
    Destination: '/etc/cloudflared',
  };
  verifyConnectorShape(args, [file], settings);
  verifyConnectorShape(args, [dir], settings);
  for (const bad of [
    [],
    [{ ...file, RW: true }],
    [{ ...file, Source: '/unrelated/config.yml' }],
    [dir, { ...file, Source: '/shadow/config.yml' }],
    [{ ...file, Type: 'volume' }],
  ])
    assert.throws(() => verifyConnectorShape(args, bad, settings), /REFUSED/u);
  for (const bad of [
    ['tunnel', 'run'],
    [...args, '--token=synthetic'],
    [...args, '--token-file', '/some-file'],
    [...args, '--config', '/different/config.yml'],
    [...args, '--metrics', '0.0.0.0:20241'],
  ])
    assert.throws(() => verifyConnectorShape(bad, [file], settings), /REFUSED/u);
});
test('cloudflared ingress rule output must match one exact service', () => {
  checkRuleOutput(
    'Using rules from synthetic\nMatched rule #1\n hostname: jarvis.quickfurno.in\n service: http://127.0.0.1:3202\n',
    'http://127.0.0.1:3202',
  );
  checkRuleOutput('Matched rule #2\n service: http_status:404\n', 'http_status:404');
  for (const bad of [
    'service: http://127.0.0.1:3201',
    'service: http://127.0.0.1:3202.evil',
    'service: http://127.0.0.1:3202\nservice: http_status:404',
    '',
  ]) {
    assert.throws(() => checkRuleOutput(bad, 'http://127.0.0.1:3202'), /REFUSED/u);
  }
});
test('private root must be 307 /login; Access challenge must be a redirect to the exact owner team', () => {
  verifyLocalRedirect(local, 3201);
  verifyLocalRedirect('307\n/login', 3201);
  verifyAccessRedirect(access, settings.teamName);
  for (const bad of [
    '200\n',
    '302\n/login',
    '307\nhttps://evil.invalid/login',
    '307\nhttp://127.0.0.1:3202/login',
    '307\n/login?redirect=bad',
  ]) {
    assert.throws(() => verifyLocalRedirect(bad, 3201));
  }
  for (const bad of [
    '200\n',
    '302\nhttps://other-team.cloudflareaccess.com/cdn-cgi/access/login',
    '302\nhttps://synthetic-team.cloudflareaccess.com.evil.invalid/cdn-cgi/access/login',
    '302\nhttp://synthetic-team.cloudflareaccess.com/cdn-cgi/access/login',
    '302\nhttps://synthetic-team.cloudflareaccess.com/unrelated',
    '302\nhttps://jarvis.quickfurno.in/login',
    '503\n',
  ])
    assert.throws(() => verifyAccessRedirect(bad, settings.teamName));
});
test('check script probes only local root/login and public JARVIS root/login, with no auth or redirect follow', () => {
  const urls = [];
  probeEdgeAndLocal(3201, settings.teamName, (url) => {
    urls.push(url);
    if (url.endsWith(':3201/')) return local;
    if (url.endsWith(':3201/login')) return '200\n';
    return access;
  });
  assert.deepEqual(urls, [
    'http://127.0.0.1:3201/',
    'http://127.0.0.1:3201/login',
    'https://jarvis.quickfurno.in/',
    'https://jarvis.quickfurno.in/login',
  ]);
  assert.throws(() =>
    probeEdgeAndLocal(3201, settings.teamName, (url) => (url.endsWith(':3201/') ? local : '200\n')),
  );
});
function mockHost(fail) {
  let raw = config,
    backedUp;
  const events = [];
  const record = (name, ...args) => {
    events.push([name, ...args]);
    if (name === fail) throw new Error('synthetic failure');
  };
  return {
    settings,
    events,
    get raw() {
      return raw;
    },
    get backupBytes() {
      return backedUp;
    },
    read: () => raw,
    verifyTarget: () => record('target'),
    verifyCurrent: (p) => record('current', p),
    validate: (next, p) => {
      assert.equal(configPort(next, settings), p);
      record('validate', p);
    },
    backup: (previous) => {
      backedUp = previous;
      record('backup');
    },
    replace: (next, old) => {
      assert.equal(raw, old);
      raw = next;
      record('replace');
    },
    restart: () => record('restart'),
    prove: (p) => {
      record('prove', p);
      assert.equal(configPort(raw, settings), p);
    },
    restore: (previous, next) => {
      assert.equal(raw, next);
      raw = previous;
      record('restore');
    },
    provePrevious: (p) => {
      assert.equal(configPort(raw, settings), p);
      record('provePrevious', p);
    },
  };
}
test('switch validates target/candidate, backs up before writing, restarts only the selected connector and proves new port', () => {
  const host = mockHost();
  assert.equal(switchRoute(host, 'green'), 'SWITCHED');
  assert.equal(host.raw, green);
  assert.equal(host.backupBytes, config);
  assert.deepEqual(
    host.events.map((e) => e[0]),
    ['target', 'current', 'validate', 'backup', 'replace', 'restart', 'prove'],
  );
  assert.equal(switchRoute(host, 'blue'), 'SWITCHED');
  assert.equal(host.raw, config);
});
test('same-slot reconcile proves but never restarts or rewrites tunnel', () => {
  const host = mockHost();
  assert.equal(switchRoute(host, 'blue'), 'UNCHANGED');
  assert.deepEqual(host.events, [['target'], ['current', 3201], ['prove', 3201]]);
});
test('preflight failure does not touch config or restart connector', () => {
  for (const fail of ['target', 'current', 'validate', 'backup']) {
    const host = mockHost(fail);
    assert.throws(() => switchRoute(host, 'green'));
    assert.equal(host.raw, config);
    assert.ok(!host.events.some((e) => e[0] === 'replace' || e[0] === 'restart'));
  }
});
test('failed new route proof and failed post-rename fsync restore original bytes and restart old route', () => {
  for (const fail of ['prove', 'replace']) {
    const host = mockHost(fail);
    assert.throws(() => switchRoute(host, 'green'), /SWITCH_ROLLED_BACK/u);
    assert.equal(host.raw, config);
    assert.deepEqual(host.events.slice(-3), [['restore'], ['restart'], ['provePrevious', 3201]]);
  }
});
test('rollback failure is reported honestly, never converted to success or legacy fallback', () => {
  const host = mockHost('restart');
  assert.throws(() => switchRoute(host, 'green'), /ROLLBACK_INCOMPLETE/u);
  assert.equal(host.raw, config);
  assert.equal(host.backupBytes, config);
});
