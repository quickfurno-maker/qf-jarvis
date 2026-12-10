#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Run only on local/CI candidate images. No external network, secrets or live DB.
// Execute the exact Node binary in the image; a successful Node 24 build alone
// does not certify the pinned distroless production runtime.
const common = String.raw`
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { userInfo } from 'node:os';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
const [role, uid, gid] = process.argv.slice(1);
assert.equal(process.version, 'v24.23.0');
const [major,minor] = process.versions.node.split('.').map(Number);
assert.ok(major === 24 && minor >= 18, 'runtime outside declared Node engine >=24.18.0 <25.0.0');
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
// Verify actual library/doc bytes as non-root: inherited patched OpenSSL and refreshed libc6.
assert.equal(process.arch, 'x64');
const checked = new Set();
for (const [pkg,version] of [['libssl3t64','3.5.10-1~deb13u1'],['libc6','2.41-12+deb13u6']]) {
  const statusPath = '/var/lib/dpkg/status.d/'+pkg;
  const control = readFileSync(statusPath,'utf8');
  assert.ok(control.split('\n').includes('Package: '+pkg));
  assert.ok(control.split('\n').includes('Architecture: amd64'));
  assert.ok(control.split('\n').includes('Version: '+version));
  const sumsPath = statusPath+'.md5sums';
  for (const path of [statusPath,sumsPath]) {
    const info = statSync(path);
    assert.equal(info.uid,0);
    assert.equal(info.gid,0);
    assert.equal(info.mode & 0o022,0);
  }
  let count=0;
  for (const line of readFileSync(sumsPath,'utf8').trim().split('\n')) {
    const match=/^([a-f0-9]{32})\s+(\S+)$/u.exec(line);
    assert.ok(match,'malformed package checksum record');
    const [,expected,relative]=match;
    if (!(relative.startsWith('usr/lib/x86_64-linux-gnu/') || relative.startsWith('usr/share/doc/'+pkg+'/'))) continue;
    assert.ok(!relative.split('/').includes('..'));
    const path='/'+relative;
    const info=statSync(path);
    assert.equal(info.uid,0);
    assert.equal(info.gid,0);
    assert.equal(info.mode & 0o022,0);
    assert.equal(createHash('md5').update(readFileSync(path)).digest('hex'),expected,'refresh byte mismatch: '+relative);
    checked.add(relative);
    count++;
  }
  assert.ok(count>0,'no refreshed payload files verified');
  console.log('Verified runtime package '+pkg+' '+version+' ('+count+' files; '+(pkg==='libc6'?'refreshed':'inherited')+')');
}
for (const lib of ['libc.so.6','ld-linux-x86-64.so.2','libcrypto.so.3','libssl.so.3'])
  assert.ok(checked.has('usr/lib/x86_64-linux-gnu/'+lib),'required verified library missing: '+lib);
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
  assert.ok(existsSync('./packages/event-backbone/dist/persistence/migrations/0022_core_tools_client_lead_binding.sql'));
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
const baseDigest = 'sha256:302890bc76ea169db085dfc12110a0a054492d74a8bdf27a62519fbaa1274413';
for (const [i, image] of images.entries()) {
  const [role, uid, gid] = roles[i];
  const imageConfig = JSON.parse(
    execFileSync('docker', ['image', 'inspect', image, '--format', '{{json .Config}}'], {
      encoding: 'utf8',
    }),
  );
  assert.equal(imageConfig.User, uid + ':' + gid);
  assert.equal(imageConfig.Labels['org.opencontainers.image.base.digest'], baseDigest);
  assert.equal(
    imageConfig.Labels['org.opencontainers.image.base.name'],
    'gcr.io/distroless/nodejs24-debian13',
  );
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
