#!/usr/bin/env node
// Package/controller installation is tested in a temporary filesystem namespace.
// Root ownership checks are faked; no privileged or production path is touched.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sourceSha = 'c'.repeat(40);
const files = [
  'deploy/phase15/install-held-controller.sh',
  'deploy/phase15/release.sh',
  'deploy/phase15/qfj-phase15-release.wrapper',
  'deploy/phase15/qfj-phase15-deployer.sudoers',
];
const fakeCommand = String.raw`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');
const command=path.basename(process.argv[1]),args=process.argv.slice(2);
if(command==='id'){process.stdout.write('0\n');process.exit(0);}
if(command==='chown')process.exit(0);
if(command==='stat'){
  process.stdout.write(args[1]==='%u'?'0\n':'-rwxr-xr-x\n');
  process.exit(0);
}
if(command==='visudo'){
  if(process.env.FAKE_FAIL_INSTALL==='1'&&args.includes(process.env.FAKE_SUDOERS))process.exit(1);
  process.exit(0);
}
if(command==='install'){
  let directories=false,mode=0o755,paths=[];
  for(let i=0;i<args.length;i++){
    if(args[i]==='-d')directories=true;
    else if(args[i]==='-m')mode=parseInt(args[++i],8);
    else if(args[i]==='-o'||args[i]==='-g')i++;
    else paths.push(args[i]);
  }
  if(directories){for(const p of paths){fs.mkdirSync(p,{recursive:true});fs.chmodSync(p,mode);}}
  else{if(fs.existsSync(paths[1]))fs.unlinkSync(paths[1]);fs.copyFileSync(paths[0],paths[1]);fs.chmodSync(paths[1],mode);}
  process.exit(0);
}
throw new Error('installer attempted forbidden command: '+command);
`;

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'qfj-controller-install-'));
  const source = join(directory, 'package');
  const runtime = join(directory, 'runtime');
  const authority = join(directory, 'authority');
  const variable = join(directory, 'var');
  const bin = join(directory, 'bin');
  const control = join(runtime, 'release-control');
  const wrapper = join(authority, 'bin/qfj-phase15-release');
  const sudoers = join(authority, 'sudoers/qfj-phase15-deployer');
  const marker = join(runtime, 'state/quickfurno-worker-control/DISABLE_MODEL');
  const write = (path, content, mode = 0o600) => {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, content, { mode });
  };
  const isolate = (text) =>
    text
      .replaceAll('/srv/qf-jarvis', runtime)
      .replaceAll('/var/lib/qf-jarvis', join(variable, 'qf-jarvis'))
      .replaceAll('/usr/local/sbin', join(authority, 'bin'))
      .replaceAll('/etc/sudoers.d', join(authority, 'sudoers'));
  for (const path of files) write(join(source, path), isolate(read(path)), 0o700);
  for (const path of [
    'deploy/coordination/compose.production.yml',
    'deploy/jarvis-os/compose.production.yml',
    'deploy/quickfurno-gateway/compose.production.yml',
    'scripts/scale/phase15-release.mjs',
    'contracts/qf-release-phase15-v1.schema.json',
  ])
    write(join(source, path), '{}\n');
  for (const script of ['disable.sh', 'activate.sh', 'verify-merged-sha.sh']) {
    write(join(source, 'deploy/quickfurno-worker', script), '#!/usr/bin/env bash\nexit 91\n');
  }
  write(join(source, 'SOURCE_SHA'), sourceSha + '\n');
  write(marker, '', 0o444);
  write(join(control, 'legacy.txt'), 'baseline controller');
  write(wrapper, 'baseline wrapper', 0o755);
  write(sudoers, 'baseline sudoers', 0o440);
  for (const command of ['id', 'chown', 'stat', 'visudo', 'install', 'docker', 'git', 'curl']) {
    write(join(bin, command), fakeCommand, 0o700);
  }
  const paths = [];
  const walk = (relative) => {
    const absolute = join(source, relative);
    if (statSync(absolute).isDirectory()) {
      for (const child of readdirSync(absolute)) walk(relative + '/' + child);
    } else paths.push(relative);
  };
  for (const path of ['deploy', 'scripts', 'contracts']) walk(path);
  const checksumList = paths
    .sort()
    .map((path) => sha256(readFileSync(join(source, path))) + '  ' + path + '\n')
    .join('');
  write(join(source, 'phase15-controller.sha256'), checksumList);
  const expected = sha256(checksumList);
  return {
    directory,
    source,
    control,
    wrapper,
    sudoers,
    marker,
    run({ digest = expected, failAfterCopy = false } = {}) {
      const result = spawnSync(
        'bash',
        [join(source, 'deploy/phase15/install-held-controller.sh'), sourceSha, digest],
        {
          encoding: 'utf8',
          timeout: 20000,
          env: {
            ...process.env,
            PATH: bin + ':' + process.env.PATH,
            FAKE_FAIL_INSTALL: failAfterCopy ? '1' : '0',
            FAKE_SUDOERS: sudoers,
          },
        },
      );
      assert.equal(result.error, undefined, String(result.error));
      return result;
    },
    assertBaseline() {
      assert.equal(readFileSync(join(control, 'legacy.txt'), 'utf8'), 'baseline controller');
      assert.equal(readFileSync(wrapper, 'utf8'), 'baseline wrapper');
      assert.equal(readFileSync(sudoers, 'utf8'), 'baseline sudoers');
      assert.ok(existsSync(marker));
    },
    close() {
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function runTest(name, body) {
  test(name, { skip: process.platform !== 'linux' }, () => {
    const f = fixture();
    try {
      body(f);
    } finally {
      f.close();
    }
  });
}

runTest(
  'verified package installs only held controller authority files and preserves the hold',
  (f) => {
    const r = f.run();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /QFJ_PHASE15_CONTROLLER_INSTALLED/u);
    assert.ok(existsSync(f.marker));
    assert.equal(readFileSync(join(f.control, 'SOURCE_SHA'), 'utf8'), sourceSha + '\n');
    assert.equal(statSync(f.wrapper).mode & 0o777, 0o755);
    assert.equal(statSync(f.sudoers).mode & 0o777, 0o440);
    assert.match(readFileSync(f.wrapper, 'utf8'), /promote-held/u);
    assert.ok(!existsSync(join(f.control, 'legacy.txt')));
  },
);

runTest('untrusted checksum-list digest is refused before authority changes', (f) => {
  const r = f.run({ digest: 'd'.repeat(64) });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /checksum or exact coverage invalid/u);
  f.assertBaseline();
});

runTest('an extra unchecked closure file is refused before authority changes', (f) => {
  writeFileSync(join(f.source, 'deploy/phase15/unchecked.sh'), '#!/bin/bash\nexit 1\n');
  const r = f.run();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /checksum or exact coverage invalid/u);
  f.assertBaseline();
});

runTest(
  'failed authority installation restores prior controller, wrapper and sudoers without activation',
  (f) => {
    const r = f.run({ failAfterCopy: true });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /CONTROLLER_INSTALL_RECOVERING/u);
    f.assertBaseline();
  },
);
