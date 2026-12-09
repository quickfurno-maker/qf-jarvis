#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Run only on local/CI candidate images. No external network, secrets or live DB.
// Execute the exact Node binary in the image; a successful Node 24 build alone
// does not certify the explicitly selected Node 22 production runtime.
const common = String.raw`
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
const [role, uid, gid] = process.argv.slice(1);
assert.equal(process.version, 'v22.23.5');
assert.equal(String(process.getuid()), uid);
assert.equal(String(process.getgid()), gid);
assert.equal(userInfo().uid, Number(uid));
assert.equal(userInfo().gid, Number(gid));
assert.equal(process.execPath, '/nodejs/bin/node');
assert.ok(existsSync('/etc/ssl/certs/ca-certificates.crt'));
assert.match(readFileSync('/etc/os-release','utf8'), /VERSION_ID="?13"?/);
for (const path of ['/bin/sh','/bin/bash','/usr/bin/sh','/usr/bin/bash','/busybox/sh','/usr/bin/apt-get','/usr/bin/dpkg','/usr/bin/perl','/usr/local/bin/npm','/usr/local/bin/npx','/usr/local/bin/corepack','/nodejs/bin/npm','/nodejs/bin/npx','/nodejs/bin/corepack']) {
  assert.equal(existsSync(path), false, 'unexpected runtime utility: '+path);
}
async function serve(script, env, url) {
  const child = spawn(process.execPath, [script], { env: {...process.env,...env}, stdio:['ignore','inherit','inherit'] });
  let exited = false;
  child.once('exit', () => { exited = true; });
  try {
    for (let i=0;i<100;i++) {
      assert.equal(exited, false, 'runtime exited before liveness');
      try {
        const response = await fetch(url, {redirect:'manual',signal:AbortSignal.timeout(1000)});
        const body = await response.text();
        if (response.ok) return body;
      } catch { /* bounded local startup wait */ }
      await delay(100);
    }
    throw new Error('runtime liveness timed out');
  } finally {
    if (!exited) {
      child.kill('SIGTERM');
      for (let i=0;i<40 && !exited;i++) await delay(50);
      if (!exited) child.kill('SIGKILL');
    }
  }
}
if (role === 'os') {
  const body = await serve('apps/jarvis-os/server.js', {HOSTNAME:'127.0.0.1',PORT:'3000'}, 'http://127.0.0.1:3000/login');
  assert.match(body,/Secure access/);
} else if (role === 'gateway') {
  const {generateKeyPairSync}=await import('node:crypto');
  const {writeFileSync}=await import('node:fs');
  const core=generateKeyPairSync('ed25519'), gateway=generateKeyPairSync('ed25519');
  writeFileSync('/tmp/gateway-fixture.json',JSON.stringify({
    schemaVersion:1, environment:'local', serviceId:'qf-jarvis.quickfurno-gateway',
    quickfurnoVerificationKeys:[{keyId:'fixture-core',publicKeyPem:core.publicKey.export({format:'pem',type:'spki'})}],
    jarvisSigningKey:{keyId:'fixture-gateway',privateKeyPem:gateway.privateKey.export({format:'pem',type:'pkcs8'})},
    maxClockSkewMs:30000,replayTtlMs:120000,replayMaxEntries:100
  }),{mode:0o600});
  const body=await serve('apps/quickfurno-gateway/dist/index.js',{
    NODE_ENV:'test', QFJ_GATEWAY_CONFIG_FILE:'/tmp/gateway-fixture.json',
    QFJ_GATEWAY_TURN_STORE:'FILE',QFJ_GATEWAY_TURN_SPOOL_DIR:'/tmp/gateway-spool',
    OTEL_SDK_DISABLED:'true'
  },'http://127.0.0.1:3100/healthz');
  assert.equal(JSON.parse(body).status,'ok');
} else if (role === 'worker') {
  const worker=await import('./apps/api/dist/quickfurno-whatsapp/production-worker.js');
  const config=await import('./apps/api/dist/quickfurno-whatsapp/production-worker-config.js');
  assert.equal(typeof worker.createQuickFurnoWhatsAppProductionWorker,'function');
  assert.equal(typeof config.loadQuickFurnoWhatsAppProductionWorkerConfig,'function');
  // Import-only: never instantiate the production worker, access a provider or run a migration.
  await import('./apps/api/dist/riya-release/knowledge-cli.js');
  await import('./apps/api/dist/riya-release/model-cli.js');
  assert.ok(existsSync('./packages/event-backbone/dist/persistence/migrations/0021_vendor_support_turn_binding.sql'));
} else throw new Error('unknown smoke role');
console.log('Distroless runtime PASS: '+role+' '+process.version+' '+uid+':'+gid);
`;

const images = process.argv.slice(2);
assert.equal(
  images.length,
  3,
  'usage: certify-distroless-runtime.mjs <os-image> <gateway-image> <worker-image>',
);
const roles = [
  ['os', '10001', '10001'],
  ['gateway', '10002', '10002'],
  ['worker', '10003', '10002'],
];
const baseDigest = 'sha256:c73ddeb03e1dc2d579aa111c83d6699c6b8b487e35c0c631d4a3a20229fc25ee';
for (const [i, image] of images.entries()) {
  const [role, uid, gid] = roles[i];
  const imageConfig = JSON.parse(
    execFileSync('docker', ['image', 'inspect', image, '--format', '{{json .Config}}'], {
      encoding: 'utf8',
    }),
  );
  assert.equal(imageConfig.User, uid + ':' + gid);
  assert.equal(imageConfig.Labels['org.opencontainers.image.base.digest'], baseDigest);
  assert.ok(!imageConfig.Entrypoint || imageConfig.Entrypoint.length === 0);
  assert.equal(imageConfig.Cmd[0], '/nodejs/bin/node');
  if (role !== 'worker') assert.equal(imageConfig.Healthcheck.Test[0], 'CMD');
  const args = [
    'run',
    '--rm',
    '--network',
    'none',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,nodev,size=64m',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges:true',
    '--pids-limit',
    '128',
    '--memory',
    '1024m',
    '--cpus',
    '1.0',
    image,
    'node',
    '--input-type=module',
    '-e',
    common,
    role,
    uid,
    gid,
  ];
  execFileSync('docker', args, { stdio: 'inherit', timeout: 120_000 });
}
