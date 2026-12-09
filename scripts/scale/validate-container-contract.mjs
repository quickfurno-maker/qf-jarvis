#!/usr/bin/env node
import { readFile } from 'node:fs/promises';

const read = async (path) => readFile(new URL('../../' + path, import.meta.url), 'utf8');

const [
  josDocker,
  josCompose,
  gatewayDocker,
  gatewayCompose,
  workerDocker,
  workerCompose,
  workerOpenaiCompose,
  aarohiCompose,
  workerConfig,
  workerRuntime,
  gatewayIndex,
  spool,
  workerDeploy,
  workerDefaultExample,
  workerHybridExample,
  workerOpenaiExample,
  ciWorkflow,
] = await Promise.all([
  read('deploy/jarvis-os/Dockerfile'),
  read('deploy/jarvis-os/compose.production.yml'),
  read('deploy/quickfurno-gateway/Dockerfile'),
  read('deploy/quickfurno-gateway/compose.production.yml'),
  read('deploy/quickfurno-worker/Dockerfile'),
  read('deploy/quickfurno-worker/compose.production.yml'),
  read('deploy/quickfurno-worker/compose.openai.production.yml'),
  read('deploy/aarohi-phase2/compose.production.yml'),
  read('apps/api/src/quickfurno-whatsapp/production-worker-config.ts'),
  read('apps/api/src/quickfurno-whatsapp/production-worker.ts'),
  read('apps/quickfurno-gateway/src/index.ts'),
  read('apps/quickfurno-gateway/src/durable-turn-spool.ts'),
  read('deploy/quickfurno-worker/deploy.sh'),
  read('deploy/quickfurno-worker/worker-config.example.json'),
  read('deploy/quickfurno-worker/worker-config.hybrid.example.json'),
  read('deploy/quickfurno-worker/worker-config.openai.example.json'),
  read('.github/workflows/ci.yml'),
]);

const digest = 'sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d';
const checks = [];

const add = (name, ok) => checks.push([name, Boolean(ok)]);
const occurrences = (text, pattern) => (text.match(pattern) ?? []).length;

for (const [name, dockerfile] of [
  ['jarvis-os', josDocker],
  ['gateway', gatewayDocker],
  ['worker', workerDocker],
]) {
  add(name + ' base image pinned by digest', dockerfile.includes(digest));
  add(name + ' exact revision OCI label', dockerfile.includes('org.opencontainers.image.revision'));
  add(name + ' non-root runtime', /USER\s+1000[123](?::1000[1232])?/u.test(dockerfile));
  const runtime = dockerfile.split('FROM ${RUNTIME_IMAGE} AS runtime')[1] ?? '';
  add(
    name + ' runtime distroless digest pinned',
    dockerfile.includes(
      'ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian13@sha256:c73ddeb03e1dc2d579aa111c83d6699c6b8b487e35c0c631d4a3a20229fc25ee',
    ) && runtime.length > 0,
  );
  const refresh =
    dockerfile
      .split(
        'FROM node@sha256:cf8b3006b7a76f12dee020c7937e045a55cb9080456a26b480e2f536968eb1b5 AS pkg-refresh\n',
      )[1]
      ?.split('\nFROM ${RUNTIME_IMAGE} AS runtime')[0] ?? '';
  const paths = [
    'usr/lib/x86_64-linux-gnu/',
    'var/lib/dpkg/status.d/',
    'usr/share/doc/libssl3t64/',
    'usr/share/doc/libc6/',
  ];
  add(
    name + ' refresh uses pinned Debian builder and signed exact amd64 packages',
    refresh.includes('test "$(dpkg --print-architecture)" = amd64') &&
      refresh.includes(
        'apt-get -o APT::Update::Error-Mode=any -o Acquire::AllowInsecureRepositories=false update;',
      ) &&
      refresh.includes(
        'apt-get -o APT::Get::AllowUnauthenticated=false download libssl3t64=3.5.10-1~deb13u1;',
      ) &&
      refresh.includes(
        'apt-get -o APT::Get::AllowUnauthenticated=false download libc6=2.41-12+deb13u6;',
      ) &&
      !/--allow-unauthenticated|AllowInsecureRepositories=true|AllowUnauthenticated=true|trusted=yes|--force-yes/u.test(
        refresh,
      ),
  );
  add(
    name + ' refresh validates both extracted packages before recording exact versions',
    occurrences(refresh, /dpkg-deb -x /gu) === 2 &&
      occurrences(refresh, /dpkg-deb -e /gu) === 2 &&
      occurrences(refresh, /md5sum --quiet -c ctl\/md5sums;/gu) === 2 &&
      refresh.includes(
        "grep -qx 'Version: 3.5.10-1~deb13u1' ctl/control; cp ctl/control var/lib/dpkg/status.d/libssl3t64; cp ctl/md5sums var/lib/dpkg/status.d/libssl3t64.md5sums;",
      ) &&
      refresh.includes(
        "grep -qx 'Version: 2.41-12+deb13u6' ctl/control; cp ctl/control /refresh/var/lib/dpkg/status.d/libc6; cp ctl/md5sums /refresh/var/lib/dpkg/status.d/libc6.md5sums;",
      ) &&
      refresh.includes('cp -a usr/lib/x86_64-linux-gnu/. /refresh/usr/lib/x86_64-linux-gnu/;') &&
      refresh.includes('cp -a usr/share/doc/libc6 /refresh/usr/share/doc/libc6;'),
  );
  add(
    name + ' runtime copies exactly four verified package paths as root',
    paths.every((path) =>
      runtime.includes('COPY --from=pkg-refresh --chown=0:0 /refresh/' + path + ' /' + path),
    ) && occurrences(runtime, /^COPY --from=pkg-refresh /gmu) === paths.length,
  );
  add(
    name + ' no runtime shell or package installation',
    !/^\s*RUN\s/mu.test(runtime) && !/apt-get|groupadd|useradd|CMD-SHELL/u.test(runtime),
  );
  add(
    name + ' explicit Node command and compatible argv',
    runtime.includes('ENTRYPOINT []') &&
      runtime.includes('PATH=/nodejs/bin:') &&
      runtime.includes('CMD ["/nodejs/bin/node",'),
  );
}

for (const [name, compose] of [
  ['jarvis-os', josCompose],
  ['gateway', gatewayCompose],
  ['worker', workerCompose],
  ['worker-openai', workerOpenaiCompose],
  ['aarohi', aarohiCompose],
]) {
  add(name + ' read-only rootfs', compose.includes('read_only: true'));
  add(name + ' no-new-privileges', compose.includes('no-new-privileges:true'));
  add(
    name + ' drops all Linux capabilities',
    compose.includes('cap_drop:') && compose.includes('ALL'),
  );
  add(name + ' bounded resources', compose.includes('resources:') && compose.includes('limits:'));
  add(name + ' bounded logs', compose.includes('max-size:') && compose.includes('max-file:'));
}

add('jarvis-os liveness exists', josDocker.includes('HEALTHCHECK'));
add('gateway liveness exists', gatewayDocker.includes('HEALTHCHECK'));
add('gateway stays private by default', gatewayCompose.includes("traefik.enable: 'false'"));
add(
  'worker provider variants stay private',
  workerCompose.includes("traefik.enable: 'false'") &&
    workerOpenaiCompose.includes("traefik.enable: 'false'") &&
    !workerCompose.includes('ports:') &&
    !workerOpenaiCompose.includes('ports:'),
);
add(
  'worker provider variants use Postgres with no writable durable filesystem spool',
  !workerCompose.includes('/var/lib/qfj-turns') &&
    !workerOpenaiCompose.includes('/var/lib/qfj-turns') &&
    !workerCompose.includes('quickfurno-gateway-turns') &&
    !workerOpenaiCompose.includes('quickfurno-gateway-turns') &&
    workerCompose.includes('/run/secrets/postgres-ca.pem') &&
    workerOpenaiCompose.includes('/run/secrets/postgres-ca.pem'),
);
add(
  'gateway production uses Postgres durable turn store with no host spool bind',
  gatewayCompose.includes('QFJ_GATEWAY_TURN_STORE: POSTGRES') &&
    gatewayCompose.includes('QFJ_GATEWAY_DATABASE_CONFIG_FILE') &&
    gatewayCompose.includes('/run/secrets/postgres-ca.pem') &&
    !gatewayCompose.includes('/var/lib/qfj-turns') &&
    !gatewayCompose.includes('read_only: false'),
);
add(
  'worker config and runtime support Postgres durable turn store',
  workerConfig.includes("z.literal('POSTGRES')") &&
    workerConfig.includes("mode: 'POSTGRES'") &&
    workerConfig.includes('selected runtime capabilities need database configuration') &&
    workerRuntime.includes("config.turnStore.mode === 'POSTGRES'") &&
    workerRuntime.includes('createPostgresDurableTurnSpool'),
);
add(
  'gateway runtime selects Postgres production turn store',
  gatewayIndex.includes("turnStoreMode === 'POSTGRES'") &&
    gatewayIndex.includes('createPostgresDurableTurnSpool'),
);
add(
  'worker deploy script has no host spool lifecycle and requires database CA',
  !workerDeploy.includes("SPOOL='/srv/qf-jarvis/state/quickfurno-gateway-turns'") &&
    !workerDeploy.includes('mkdir -p "$SPOOL') &&
    workerDeploy.includes('required_files=("$CONFIG" "$SIGNING" "$CA")') &&
    workerDeploy.includes('legacy turn spool absent') &&
    workerDeploy.includes('postgres CA source'),
);
for (const [name, example] of [
  ['default', workerDefaultExample],
  ['hybrid', workerHybridExample],
  ['openai', workerOpenaiExample],
]) {
  add(
    name + ' worker example is Postgres-turn-store only',
    example.includes('"turnStore": {') &&
      example.includes('"mode": "POSTGRES"') &&
      example.includes('"database": {') &&
      !example.includes('"spoolDirectory"') &&
      !example.includes('/var/lib/qfj-turns'),
  );
}

add(
  'deployment topology is explicit and MULTI_REPLICA is Postgres-only',
  workerConfig.includes("deploymentMode: z.enum(['SINGLE_OWNER', 'MULTI_REPLICA'])") &&
    workerConfig.includes("readonly deploymentMode: 'SINGLE_OWNER' | 'MULTI_REPLICA'") &&
    workerConfig.includes("value.deploymentMode === 'MULTI_REPLICA'") &&
    workerConfig.includes("value.turnStore?.mode !== 'POSTGRES'"),
);
add(
  'filesystem spool remains explicitly classified',
  spool.includes('createFileDurableTurnSpool') && spool.includes('rename(from, to)'),
);

add(
  'Aarohi reuses certified worker artifact',
  aarohiCompose.includes("image: 'qf-jarvis-whatsapp-worker:") &&
    aarohiCompose.includes('QFJ_WORKER_IMAGE_TAG'),
);
add(
  'Aarohi role selected by explicit command',
  aarohiCompose.includes('run-aarohi-phase2-worker.js') &&
    aarohiCompose.includes('/run/secrets/aarohi-phase2-worker.json'),
);
add('Aarohi requires explicit profile', aarohiCompose.includes("profiles: ['aarohi-phase2']"));
add(
  'Aarohi does not restart a deliberately disabled process',
  aarohiCompose.includes('restart: on-failure:5'),
);
add(
  'Aarohi has no ingress or public ports',
  aarohiCompose.includes("traefik.enable: 'false'") && !aarohiCompose.includes('ports:'),
);
add(
  'Aarohi config and signing key are read-only mounts',
  aarohiCompose.includes('/run/secrets/aarohi-phase2-worker.json') &&
    aarohiCompose.includes('/run/secrets/quickfurno-signing.key') &&
    occurrences(aarohiCompose, /read_only: true/gu) >= 3,
);
add(
  'CI certifies the actual PR source head, not the synthetic merge SHA',
  ciWorkflow.includes('QFJ_CERT_SHA: ${{ github.event.pull_request.head.sha || github.sha }}') &&
    ciWorkflow.includes('ref: ${{ github.event.pull_request.head.sha || github.sha }}') &&
    !ciWorkflow.includes('GIT_SHA="${GITHUB_SHA}"'),
);

add(
  'CI exercises real Node 22 runtime and uses no shell entrypoint',
  ciWorkflow.includes('node scripts/scale/certify-distroless-runtime.mjs') &&
    !ciWorkflow.includes('--entrypoint sh'),
);
const failed = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) {
  process.stdout.write((ok ? 'PASS ' : 'FAIL ') + name + '\n');
}
if (failed.length > 0) {
  process.stderr.write(
    'Jarvis container contract failed: ' + String(failed.length) + ' check(s)\n',
  );
  process.exit(1);
}
process.stdout.write(
  'Jarvis container contract PASS (' + String(checks.length) + '/' + String(checks.length) + ')\n',
);
