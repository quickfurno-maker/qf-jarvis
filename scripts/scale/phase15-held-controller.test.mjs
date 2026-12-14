#!/usr/bin/env node
// Executes the real controller with isolated filesystem paths and fake host commands.
// Never uses Docker, network, production paths, privilege escalation or activation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const controller = readFileSync(new URL('deploy/phase15/release.sh', root), 'utf8');
const source = { current: 'a'.repeat(40), previous: 'b'.repeat(40), candidate: 'c'.repeat(40) };
const shellQuote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
const roles = ['jarvis-os', 'jarvis-gateway', 'jarvis-worker'];

const fakeCommand = String.raw`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');
const command=path.basename(process.argv[1]),args=process.argv.slice(2),env=process.env;
const fixture=JSON.parse(fs.readFileSync(env.FAKE_FIXTURE,'utf8'));
const state=()=>JSON.parse(fs.readFileSync(fixture.runtimeState,'utf8'));
const save=s=>fs.writeFileSync(fixture.runtimeState,JSON.stringify(s));
const log=(value)=>fs.appendFileSync(fixture.operations,JSON.stringify(value)+'\n');
const failOnce=(name)=>{const file=path.join(fixture.directory,name);if(fs.existsSync(file))return false;fs.writeFileSync(file,'1');return true;};
if(command==='id'){process.stdout.write('0\n');process.exit(0);}
if(command==='sleep'){process.exit(0);}
if(command==='openssl'){process.stdout.write('CA:TRUE\n');process.exit(0);}
if(command==='curl'){
  log({kind:'public-smoke'});
  if(env.FAKE_PUBLIC_SMOKE_FAIL_ONCE==='1'&&failOnce('failed-public-smoke'))process.exit(1);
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
  else{fs.copyFileSync(paths[0],paths[1]);fs.chmodSync(paths[1],mode);}
  process.exit(0);
}
if(command==='switch'){
  log({kind:'switch',slot:args[0],sha:args[2]});
  process.exit(0);
}
if(command!=='docker')throw new Error('unexpected fake command');
if(args[0]==='pull'){log({kind:'pull',ref:args[1]});process.exit(0);}
if(args[0]==='image'&&args[1]==='inspect'){process.stdout.write(fixture.imageSources[args[2]]+'\n');process.exit(0);}
if(args[0]==='network'&&args[1]==='inspect')process.exit(0);
if(args[0]==='logs'){process.stdout.write('qfj-whatsapp-worker READY\n');process.exit(0);}
if(args[0]==='compose'){
  const project=args[args.indexOf('-p')+1];
  const id=project==='qf-jarvis-whatsapp-worker'?'qf-jarvis-whatsapp-worker':project;
  if(args.includes('up')){
    const sha=env.QFJ_WORKER_IMAGE_TAG||env.QFJ_GATEWAY_IMAGE_TAG||env.JOS_IMAGE_TAG||'coordination';
    log({kind:'up',project,sha,args});
    if(project==='qf-jarvis-whatsapp-worker'&&env.FAKE_WORKER_FAIL_SHA===sha&&failOnce('failed-worker'))process.exit(1);
    if(project==='qf-jarvis-gateway'&&env.FAKE_GATEWAY_FAIL_SHA===sha&&failOnce('failed-gateway'))process.exit(1);
    const s=state();s[id]=sha;if(id==='qf-jarvis-whatsapp-worker')s._workerRunning=true;save(s);
    process.exit(0);
  }
  if(args.includes('ps')){process.stdout.write(id+'\n');process.exit(0);}
}
if(args[0]==='inspect'){
  const id=args[1],format=args[args.indexOf('--format')+1]||'';
  if(format.includes('.Mounts')){
    process.stdout.write(JSON.stringify([{Type:'bind',Source:fixture.control,Destination:'/var/run/qfj-control',RW:env.FAKE_CONTROL_WRITABLE==='1'}])+'\n');
  }else if(format.includes('Health.Status'))process.stdout.write('healthy\n');
  else if(format.includes('State.Running'))process.stdout.write(id==='qf-jarvis-whatsapp-worker'&&state()._workerRunning===false?'false\n':'true\n');
  else if(format.includes('image.revision'))process.stdout.write(state()[id]+'\n');
  else if(format.includes('traefik.enable'))process.stdout.write('false\n');
  else throw new Error('unhandled inspect');
  process.exit(0);
}
if(args[0]==='exec'){
  const code=args.at(-1);
  if(code.includes('DISABLE_MODEL')){
    if(env.FAKE_HOLD_NOT_VISIBLE==='1'||!fs.existsSync(fixture.marker))process.exit(1);
    process.exit(0);
  }
  if(code.includes('aos-market-capacity.json')&&env.FAKE_AOS_MISSING==='1')process.exit(1);
  process.exit(0);
}
throw new Error('unexpected docker command '+JSON.stringify(args));
`;

function fixture({
  mode = 'DISABLED',
  revision = source.candidate,
  rollback = false,
  stopped = false,
  tunnel = false,
  conflictingLegacy = false,
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'qfj-held-controller-'));
  const closure = join(directory, 'closure');
  const runtime = join(directory, 'runtime');
  const stateRoot = join(directory, 'state');
  const bin = join(directory, 'bin');
  const control = join(runtime, 'state/quickfurno-worker-control');
  for (const path of [
    join(closure, 'deploy/phase15'),
    join(closure, 'deploy/coordination'),
    join(closure, 'deploy/quickfurno-worker'),
    join(closure, 'scripts/scale'),
    join(runtime, 'secrets'),
    stateRoot,
    bin,
    control,
  ])
    mkdirSync(path, { recursive: true });
  const file = (path, value, mode = 0o600) => writeFileSync(path, value, { mode });
  file(join(closure, 'deploy/coordination/compose.production.yml'), 'services: {}\n');
  const marker = join(control, 'DISABLE_MODEL');
  const actions = join(directory, 'actions');
  const operations = join(directory, 'operations.jsonl');
  const runtimeState = join(directory, 'runtime.json');
  file(actions, '');
  file(operations, '');
  file(
    runtimeState,
    JSON.stringify({
      'qf-jarvis-os-blue': source.current,
      'qf-jarvis-os-green': rollback ? source.previous : source.candidate,
      'qf-jarvis-gateway': source.current,
      'qf-jarvis-whatsapp-worker': source.current,
      _workerRunning: !stopped,
    }),
  );
  file(
    join(runtime, 'secrets/qf-jarvis-whatsapp-worker.json'),
    JSON.stringify({ revision, knowledge: { mode } }),
  );
  file(
    join(runtime, 'secrets/qf-jarvis-gateway-database.json'),
    JSON.stringify({
      connectionString: 'postgresql://test.invalid',
      tls: { mode: 'verify-full', caFile: '/run/secrets/postgres-ca.pem' },
      maxConnections: 3,
    }),
  );
  file(join(runtime, 'secrets/postgres-ca.pem'), 'isolated fake CA');
  const script = join(closure, 'deploy/phase15/release.sh');
  file(script, controller.replaceAll('/srv/qf-jarvis', runtime), 0o700);
  const legacyRoute = join(directory, 'legacy-route.yml');
  if (conflictingLegacy) file(legacyRoute, 'synthetic legacy route');
  if (tunnel) {
    file(join(stateRoot, 'tunnel-route.json'), '{}');
    file(
      join(closure, 'deploy/phase15/jarvis-tunnel-route.mjs'),
      "import {readFileSync,appendFileSync} from 'node:fs';" +
        "const f=JSON.parse(readFileSync(process.env.FAKE_FIXTURE,'utf8'));" +
        'const [mode,marker,slot,id,sha]=process.argv.slice(2);' +
        "appendFileSync(f.operations,JSON.stringify({kind:'tunnel-'+mode,slot,sha})+String.fromCharCode(10));" +
        "if(process.env.FAKE_TUNNEL_PREFLIGHT_FAIL==='1'&&mode==='preflight')process.exit(1);",
    );
  }
  file(
    join(closure, 'deploy/quickfurno-worker/disable.sh'),
    '#!/usr/bin/env bash\nset -eu\nmkdir -p ' +
      shellQuote(control) +
      '\nif [[ ! -f ' +
      shellQuote(marker) +
      ' ]]; then : > ' +
      shellQuote(marker) +
      '; fi\nchmod 0444 ' +
      shellQuote(marker) +
      '\nprintf "held\\n" >> ' +
      shellQuote(actions) +
      '\n',
    0o700,
  );
  file(
    join(closure, 'deploy/quickfurno-worker/activate.sh'),
    '#!/usr/bin/env bash\nprintf "ACTIVATED\\n" >> ' +
      shellQuote(actions) +
      '\nrm -f ' +
      shellQuote(marker) +
      '\n',
    0o700,
  );
  file(
    join(closure, 'scripts/scale/phase15-release.mjs'),
    "const args=process.argv.slice(2);if(args[0]==='plan')console.log(JSON.stringify({targetSlot:'green'}));\n",
  );
  const imageSources = {};
  const manifest = (sha) => ({
    protocol: 'qf.release.phase15.v1',
    system: 'JARVIS',
    sourceSha: sha,
    releaseId: 'release-' + sha.slice(0, 8),
    images: roles.map((role) => {
      const ref =
        'ghcr.io/quickfurno-maker/qf-' +
        role +
        '@sha256:' +
        createHash('sha256')
          .update(role + sha)
          .digest('hex');
      imageSources[ref] = sha;
      return { role, ref };
    }),
  });
  file(join(stateRoot, 'current-manifest.json'), JSON.stringify(manifest(source.current)));
  file(join(stateRoot, 'previous-manifest.json'), JSON.stringify(manifest(source.previous)));
  file(join(stateRoot, 'staged-manifest.json'), JSON.stringify(manifest(source.candidate)));
  file(
    join(stateRoot, 'state.json'),
    JSON.stringify({ activeSlot: 'blue', previousSlot: 'green' }),
  );
  const descriptor = join(directory, 'fixture.json');
  file(
    descriptor,
    JSON.stringify({ directory, runtimeState, operations, imageSources, marker, control }),
  );
  for (const command of ['id', 'sleep', 'openssl', 'curl', 'install', 'switch', 'docker']) {
    file(join(bin, command), fakeCommand, 0o700);
  }
  const env = {
    ...process.env,
    PATH: bin + ':' + process.env.PATH,
    FAKE_FIXTURE: descriptor,
    QFJ_PHASE15_STATE_ROOT: stateRoot,
    QFJ_PHASE15_SWITCH_ADAPTER: join(bin, 'switch'),
    QFJ_PHASE15_TRAEFIK_DYNAMIC_FILE: legacyRoute,
  };
  return {
    directory,
    marker,
    stateRoot,
    run(args, overrides = {}) {
      const result = spawnSync('bash', [script, ...args], {
        encoding: 'utf8',
        env: { ...env, ...overrides },
        timeout: 20000,
      });
      assert.equal(result.error, undefined, String(result.error));
      return result;
    },
    operations() {
      return readFileSync(operations, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    },
    assertHeld() {
      assert.ok(existsSync(marker), 'host DISABLE_MODEL remains present');
      assert.doesNotMatch(
        readFileSync(actions, 'utf8'),
        /ACTIVATED/u,
        'activation must never be invoked',
      );
    },
    state() {
      return JSON.parse(readFileSync(join(stateRoot, 'state.json'), 'utf8'));
    },
    close() {
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function runTest(name, options, body) {
  test(name, { skip: process.platform !== 'linux' }, () => {
    const f = fixture(options);
    try {
      body(f);
    } finally {
      f.close();
    }
  });
}

runTest('capabilities is read-only and announces no activation or config rollback', {}, (f) => {
  const r = f.run(['capabilities']);
  assert.equal(r.status, 0, r.stderr);
  const c = JSON.parse(r.stdout);
  assert.equal(c.automaticWorkerActivation, false);
  assert.equal(c.configurationRollback, 'OPERATOR_MANAGED');
  assert.deepEqual(c.heldCommands, ['promote-held', 'rollback-held', 'restore-current-held']);
  assert.equal(existsSync(join(f.stateRoot, 'release.lock')), false);
  assert.deepEqual(f.operations(), []);
});

for (const command of ['promote', 'promote-held']) {
  runTest(
    command + ' keeps the worker held and selects HYBRID from real config',
    { mode: 'HYBRID' },
    (f) => {
      const r = f.run([command, 'HYBRID'], { QFJ_WORKER_KNOWLEDGE_MODE: 'DISABLED' });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      f.assertHeld();
      assert.equal(f.state().currentSourceSha, source.candidate);
      assert.match(r.stdout, /worker=HELD knowledge=HYBRID/u);
      assert.ok(
        f
          .operations()
          .some(
            (op) =>
              op.kind === 'up' &&
              op.project === 'qf-jarvis-whatsapp-worker' &&
              op.args.some((arg) => arg.endsWith('compose.knowledge.yml')),
          ),
      );
    },
  );
}

runTest(
  'promotion accepts an already stopped worker and proves it running with the hold after replacement',
  { mode: 'HYBRID', stopped: true },
  (f) => {
    const r = f.run(['promote-held', 'HYBRID']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /worker=STOPPED/u);
    assert.match(r.stdout, /worker=HELD knowledge=HYBRID/u);
    f.assertHeld();
  },
);

runTest(
  'a mode mismatch fails before changing traffic or images and retains the hold',
  { mode: 'HYBRID' },
  (f) => {
    const r = f.run(['promote-held', 'DISABLED']);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /requested knowledge mode does not match/u);
    f.assertHeld();
    assert.ok(f.operations().every((op) => op.kind !== 'switch' && op.kind !== 'up'));
  },
);

runTest(
  'HYBRID revision mismatch fails before changing traffic or images',
  { mode: 'HYBRID', revision: source.current },
  (f) => {
    const r = f.run(['promote-held', 'HYBRID']);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /HYBRID config revision does not match/u);
    f.assertHeld();
    assert.ok(f.operations().every((op) => op.kind !== 'switch' && op.kind !== 'up'));
  },
);

for (const failure of ['FAKE_CONTROL_WRITABLE', 'FAKE_HOLD_NOT_VISIBLE']) {
  runTest(failure + ' blocks promotion before runtime replacement', {}, (f) => {
    const r = f.run(['promote-held', 'DISABLED'], { [failure]: '1' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /WORKER_HOLD_FAILED/u);
    f.assertHeld();
    assert.ok(f.operations().every((op) => op.kind !== 'switch' && op.kind !== 'up'));
  });
}

runTest(
  'consumer promotion failure restores prior images while keeping the worker held',
  {},
  (f) => {
    const r = f.run(['promote-held', 'DISABLED'], { FAKE_WORKER_FAIL_SHA: source.candidate });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /CONSUMER_PROMOTION_FAILED/u);
    f.assertHeld();
    assert.equal(f.state().activeSlot, 'blue');
    assert.ok(
      f
        .operations()
        .some(
          (op) =>
            op.kind === 'up' &&
            op.project === 'qf-jarvis-whatsapp-worker' &&
            op.sha === source.current,
        ),
    );
  },
);

runTest(
  'HYBRID recovery refuses mismatched old image binding and honestly requests operator reconciliation',
  { mode: 'HYBRID' },
  (f) => {
    const r = f.run(['promote-held', 'HYBRID'], { FAKE_WORKER_FAIL_SHA: source.candidate });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /RUNTIME_RESTORE_INCOMPLETE/u);
    assert.match(r.stderr, /config\/seal\/knowledge require operator verification/u);
    f.assertHeld();
    assert.ok(
      !f
        .operations()
        .some(
          (op) =>
            op.kind === 'up' &&
            op.project === 'qf-jarvis-whatsapp-worker' &&
            op.sha === source.current,
        ),
    );
  },
);

for (const command of ['rollback', 'rollback-held']) {
  runTest(command + ' restores previous images but never activates', { rollback: true }, (f) => {
    const r = f.run([command, 'DISABLED']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    f.assertHeld();
    assert.equal(f.state().currentSourceSha, source.previous);
    assert.match(r.stdout, /worker=HELD knowledge=DISABLED/u);
  });
}

for (const scenario of ['smoke', 'consumer']) {
  runTest(
    'rollback ' + scenario + ' failure recovers current images and retains the hold',
    { rollback: true },
    (f) => {
      const overrides =
        scenario === 'smoke'
          ? { FAKE_PUBLIC_SMOKE_FAIL_ONCE: '1' }
          : { FAKE_WORKER_FAIL_SHA: source.previous };
      const r = f.run(['rollback-held', 'DISABLED'], overrides);
      assert.notEqual(r.status, 0);
      assert.match(
        r.stderr,
        scenario === 'smoke' ? /ROLLBACK_SMOKE_FAILED/u : /ROLLBACK_CONSUMER_FAILED/u,
      );
      f.assertHeld();
      assert.equal(f.state().activeSlot, 'blue');
      assert.ok(
        f
          .operations()
          .some(
            (op) =>
              op.kind === 'up' &&
              op.project === 'qf-jarvis-whatsapp-worker' &&
              op.sha === source.current,
          ),
      );
    },
  );
}

runTest(
  'current-image repair after failed promotion preserves release state and recreates secret binds',
  {},
  (f) => {
    const before = f.state();
    const r = f.run(['restore-current-held', 'DISABLED']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    f.assertHeld();
    assert.deepEqual(f.state(), before);
    assert.match(r.stdout, /QFJ_PHASE15_CURRENT_RESTORED/u);
    assert.ok(
      f
        .operations()
        .some(
          (op) =>
            op.kind === 'up' &&
            op.project === 'qf-jarvis-whatsapp-worker' &&
            op.sha === source.current &&
            op.args.includes('--force-recreate'),
        ),
    );
  },
);

runTest(
  'tunnel promotion and rollback use the slot-bound tunnel adapter, not Traefik or redirect-follow smoke',
  { tunnel: true },
  (f) => {
    const r = f.run(['promote-held', 'DISABLED']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const rollback = f.run(['rollback-held', 'DISABLED']);
    assert.equal(rollback.status, 0, rollback.stdout + rollback.stderr);
    f.assertHeld();
    const ops = f.operations();
    assert.ok(ops.every((op) => op.kind !== 'switch' && op.kind !== 'public-smoke'));
    assert.deepEqual(
      ops.filter((op) => op.kind === 'tunnel-switch').map((op) => [op.slot, op.sha]),
      [
        ['green', source.candidate],
        ['blue', source.current],
      ],
    );
    assert.deepEqual(
      ops.filter((op) => op.kind === 'tunnel-smoke').map((op) => [op.slot, op.sha]),
      [
        ['green', source.candidate],
        ['blue', source.current],
      ],
    );
    assert.equal(ops.filter((op) => op.kind === 'tunnel-preflight').length, 2);
  },
);
runTest(
  'tunnel preflight refusal stops rollback before any runtime replacement',
  { tunnel: true, rollback: true },
  (f) => {
    const r = f.run(['rollback-held', 'DISABLED'], { FAKE_TUNNEL_PREFLIGHT_FAIL: '1' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /tunnel route preflight failed/u);
    assert.ok(
      f
        .operations()
        .every((op) => op.kind !== 'switch' && op.kind !== 'up' && op.kind !== 'tunnel-switch'),
    );
    f.assertHeld();
  },
);
runTest(
  'conflicting legacy route blocks tunnel mode and bootstrap reconcile refuses',
  { tunnel: true, conflictingLegacy: true },
  (f) => {
    const r = f.run(['promote-held', 'DISABLED']);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /tunnel route preflight failed/u);
    const reconcile = f.run(['reconcile-bootstrap']);
    assert.notEqual(reconcile.status, 0);
    assert.match(reconcile.stderr, /bootstrap reconcile unavailable in tunnel mode/u);
    assert.ok(
      f
        .operations()
        .every((op) => op.kind !== 'switch' && op.kind !== 'up' && op.kind !== 'tunnel-switch'),
    );
    f.assertHeld();
  },
);
