#!/usr/bin/env node
// Owner-reviewed host controller. No DNS/Access API calls, secret enrollment or gateway changes.
// The initial tunnel cutover is manual. Only an explicit root-owned marker enables slot switching.
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  constants,
  fchmodSync,
  fchownSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONFIG = '/srv/qf-tunnel/config.yml';
const CONNECTOR = 'qf-tunnel';
const JARVIS = 'jarvis.quickfurno.in';
const VOX = 'vox.quickfurno.in';
const GATEWAY = 'gateway.jarvis.quickfurno.in';
const MAX_CONFIG = 64 * 1024;
const MAX_OUTPUT = 128 * 1024;
const TEAM = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const AUD = /^[a-f0-9]{64}$/u;
const CONTAINER_PATH = /^\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/u;
const refuse = () => {
  throw new Error('QFJ_TUNNEL_ROUTE_REFUSED');
};
export function slotPort(slot) {
  if (slot === 'blue') return 3201;
  if (slot === 'green') return 3202;
  return refuse();
}
export function parseSettings(input) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).sort().join(',') !==
      'audTag,configPath,metricsPort,schemaVersion,teamName' ||
    input.schemaVersion !== 1 ||
    typeof input.teamName !== 'string' ||
    !TEAM.test(input.teamName) ||
    typeof input.audTag !== 'string' ||
    !AUD.test(input.audTag) ||
    !Number.isSafeInteger(input.metricsPort) ||
    input.metricsPort < 1024 ||
    input.metricsPort > 65535 ||
    [3100, 3201, 3202, 3325].includes(input.metricsPort) ||
    typeof input.configPath !== 'string' ||
    !CONTAINER_PATH.test(input.configPath) ||
    input.configPath.split('/').some((p) => p === '.' || p === '..')
  )
    refuse();
  return Object.freeze({ ...input });
}
const origin = (port) => 'http://127.0.0.1:' + port;
function ingressTail(port, s) {
  return [
    'ingress:',
    '  - hostname: ' + VOX,
    '    service: ' + origin(3325),
    '    originRequest:',
    '      httpHostHeader: ' + VOX,
    '  - hostname: ' + JARVIS,
    '    service: ' + origin(port),
    '    originRequest:',
    '      httpHostHeader: ' + JARVIS,
    '      access:',
    '        required: true',
    '        teamName: ' + s.teamName,
    '        audTag:',
    '          - ' + s.audTag,
    '  - service: http_status:404',
    '',
  ].join('\n');
}
// Deliberately not a general YAML editor. The operator normalizes the reviewed ingress
// to this exact tail during the initial cutover. An unfamiliar layout requires review,
// not a guessed rewrite. cloudflared independently parses and matches the real YAML.
export function configPort(raw, settings) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > MAX_CONFIG || raw.includes('\r'))
    refuse();
  const s = parseSettings(settings);
  for (const port of [3201, 3202]) {
    const tail = ingressTail(port, s);
    if (!raw.endsWith(tail)) continue;
    const prefix = raw.slice(0, raw.length - tail.length);
    if (
      (prefix && !prefix.endsWith('\n')) ||
      /^(?:ingress|["']ingress["']):/mu.test(prefix) ||
      (prefix.match(/^metrics:.*$/gmu) ?? []).length !== 1 ||
      !prefix.split('\n').includes('metrics: 127.0.0.1:' + s.metricsPort)
    )
      refuse();
    return port;
  }
  return refuse();
}
export function renderSlot(raw, settings, slot) {
  const oldPort = configPort(raw, settings);
  const tail = ingressTail(oldPort, settings);
  return raw.slice(0, raw.length - tail.length) + ingressTail(slotPort(slot), settings);
}
export function checkRuleOutput(output, expected) {
  const values = output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('service:'));
  if (values.length !== 1 || values[0] !== 'service: ' + expected) refuse();
}
function parseProbe(output) {
  const [status, location, ...extra] = output.trimEnd().split('\n');
  if (!/^[0-9]{3}$/u.test(status ?? '') || extra.length !== 0) refuse();
  return { status: Number(status), location: location ?? '' };
}
export function verifyLocalRedirect(output, port) {
  const probe = parseProbe(output);
  const url = new URL(probe.location, origin(port));
  if (
    probe.status !== 307 ||
    !probe.location ||
    url.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]', '0.0.0.0'].includes(url.hostname) ||
    ![String(port), '3000'].includes(url.port) ||
    url.username ||
    url.password ||
    url.pathname !== '/login' ||
    url.search ||
    url.hash
  )
    refuse();
}
export function verifyAccessRedirect(output, teamName) {
  if (typeof teamName !== 'string' || !TEAM.test(teamName)) refuse();
  const probe = parseProbe(output);
  const url = new URL(probe.location);
  if (
    ![302, 303, 307].includes(probe.status) ||
    url.origin !== 'https://' + teamName + '.cloudflareaccess.com' ||
    url.username ||
    url.password ||
    url.hash ||
    !(url.pathname === '/cdn-cgi/access/login' || url.pathname.startsWith('/cdn-cgi/access/login/'))
  )
    refuse();
}
function command(binary, args, timeout = 15000) {
  // No raw config, command stdout/stderr, redirect query, cookies or connector credentials in logs.
  try {
    return execFileSync(binary, args, {
      encoding: 'utf8',
      timeout,
      maxBuffer: MAX_OUTPUT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return refuse();
  }
}
function curl(url) {
  return command(
    'curl',
    [
      '--disable',
      '--noproxy',
      '*',
      '--silent',
      '--show-error',
      '--connect-timeout',
      '3',
      '--max-time',
      '8',
      '--max-redirs',
      '0',
      '--proto',
      url.startsWith('https:') ? '=https' : '=http',
      '--output',
      '/dev/null',
      '--write-out',
      '%{http_code}\n%{redirect_url}',
      url,
    ],
    10000,
  );
}
export function probeEdgeAndLocal(port, teamName, request = curl) {
  verifyLocalRedirect(request(origin(port) + '/'), port);
  if (parseProbe(request(origin(port) + '/login')).status !== 200) refuse();
  // No redirects followed: a 200 on an Access login page is not application success.
  for (const path of ['/', '/login'])
    verifyAccessRedirect(request('https://' + JARVIS + path), teamName);
}
function secureDirectory(path) {
  const stat = lstatSync(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== 0 ||
    (stat.mode & 0o022) !== 0 ||
    realpathSync(path) !== path
  )
    refuse();
}
function readPrivate(path, limit, exactMode) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.uid !== 0 ||
      stat.nlink !== 1 ||
      stat.size < 1 ||
      stat.size > limit ||
      (stat.mode & 0o022) !== 0 ||
      (exactMode !== undefined && (stat.mode & 0o777) !== exactMode)
    )
      refuse();
    const bytes = readFileSync(fd);
    if (bytes.length > limit || bytes.length !== stat.size) refuse();
    const text = bytes.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(bytes)) refuse();
    return { text, stat };
  } finally {
    closeSync(fd);
  }
}
function readSettings(path) {
  secureDirectory(dirname(path));
  return parseSettings(JSON.parse(readPrivate(path, 4096, 0o600).text));
}
function inspect(id, format) {
  return command('docker', ['inspect', id, '--format', format]).trim();
}
function inspectJson(id, format) {
  return JSON.parse(inspect(id, format));
}
export function verifyConnectorShape(args, mounts, settings) {
  if (
    !Array.isArray(args) ||
    !args.every((a) => typeof a === 'string') ||
    !args.includes('run') ||
    args.some(
      (a) =>
        a === '--token' ||
        a.startsWith('--token=') ||
        a === '--token-file' ||
        a.startsWith('--token-file='),
    )
  )
    refuse();
  const values = (flag) =>
    args.flatMap((a, i) =>
      a === flag ? [args[i + 1]] : a.startsWith(flag + '=') ? [a.slice(flag.length + 1)] : [],
    );
  const config = values('--config');
  const metrics = values('--metrics');
  if (
    config.length !== 1 ||
    config[0] !== settings.configPath ||
    metrics.length > 1 ||
    (metrics.length === 1 && metrics[0] !== '127.0.0.1:' + settings.metricsPort)
  )
    refuse();
  if (!Array.isArray(mounts)) refuse();
  // A single-file or directory bind is acceptable, but it must resolve to the exact host file.
  // Reject a more specific shadow mount and require the configuration bind to be read-only.
  const matches = mounts
    .filter(
      (m) =>
        m &&
        typeof m.Destination === 'string' &&
        (settings.configPath === m.Destination ||
          settings.configPath.startsWith(m.Destination.replace(/\/$/u, '') + '/')),
    )
    .sort((a, b) => b.Destination.length - a.Destination.length);
  const first = matches[0];
  if (
    !first ||
    first.Type !== 'bind' ||
    first.RW !== false ||
    typeof first.Source !== 'string' ||
    (matches[1] && matches[1].Destination.length === first.Destination.length) ||
    posix.resolve(
      first.Source,
      settings.configPath.slice(first.Destination.length).replace(/^\/+/u, ''),
    ) !== CONFIG
  )
    refuse();
}
function connector(settings) {
  if (
    inspect(CONNECTOR, '{{.HostConfig.NetworkMode}}') !== 'host' ||
    inspect(CONNECTOR, '{{.State.Running}}') !== 'true'
  )
    refuse();
  verifyConnectorShape(
    inspectJson(CONNECTOR, '{{json .Args}}'),
    inspectJson(CONNECTOR, '{{json .Mounts}}'),
    settings,
  );
  const id = inspect(CONNECTOR, '{{.Id}}'),
    image = inspect(CONNECTOR, '{{.Image}}');
  if (!/^[a-f0-9]{64}$/u.test(id) || !/^sha256:[a-f0-9]{64}$/u.test(image)) refuse();
  return { id, image, started: inspect(id, '{{.State.StartedAt}}') };
}
function verifySlot(slot, id, sha) {
  const port = slotPort(slot);
  if (
    !/^[a-f0-9]{12,64}$/u.test(id) ||
    !/^[a-f0-9]{40}$/u.test(sha) ||
    inspect(id, '{{.Name}}') !== '/qf-jarvis-os-' + slot ||
    inspect(id, '{{.State.Health.Status}}') !== 'healthy' ||
    inspect(id, '{{ index .Config.Labels "org.opencontainers.image.revision" }}') !== sha ||
    inspect(id, '{{ index .Config.Labels "traefik.enable" }}') !== 'false'
  )
    refuse();
  const bindings = inspectJson(id, '{{json .HostConfig.PortBindings}}');
  if (
    !bindings ||
    Object.keys(bindings).join(',') !== '3000/tcp' ||
    !Array.isArray(bindings['3000/tcp']) ||
    bindings['3000/tcp'].length !== 1 ||
    bindings['3000/tcp'][0]?.HostIp !== '127.0.0.1' ||
    bindings['3000/tcp'][0]?.HostPort !== String(port)
  )
    refuse();
  // The existing protected /release page uses this non-secret deployment identity.
  if (
    command('docker', [
      'exec',
      id,
      'node',
      '-e',
      "process.stdout.write(process.env.QFJ_JOS_RELEASE_SHA ?? '')",
    ]).trim() !== sha
  )
    refuse();
  verifyLocalRedirect(curl(origin(port) + '/'), port);
  if (parseProbe(curl(origin(port) + '/login')).status !== 200) refuse();
}
function validateRoutes(run, port) {
  run(['validate']);
  for (const [host, service] of [
    [JARVIS, origin(port)],
    [VOX, origin(3325)],
    [GATEWAY, 'http_status:404'],
    ['unmatched.invalid', 'http_status:404'],
  ]) {
    checkRuleOutput(run(['rule', 'https://' + host + '/login']), service);
  }
}
function runningRoutes(settings, port) {
  validateRoutes(
    (args) =>
      command('docker', [
        'exec',
        CONNECTOR,
        'cloudflared',
        'tunnel',
        '--config',
        settings.configPath,
        'ingress',
        ...args,
      ]),
    port,
  );
}
function waitReady(settings) {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try {
      if (parseProbe(curl(origin(settings.metricsPort) + '/ready')).status === 200) return;
    } catch {
      /* bounded retry */
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  refuse();
}
function prove(settings, port) {
  if (configPort(readPrivate(CONFIG, MAX_CONFIG).text, settings) !== port) refuse();
  connector(settings);
  runningRoutes(settings, port);
  waitReady(settings);
  probeEdgeAndLocal(port, settings.teamName);
  verifyAccessRedirect(curl('https://' + VOX + '/'), settings.teamName);
}
function createCandidate(directory, contents, stat) {
  const dir = mkdtempSync(join(directory, '.qfj-tunnel-'));
  const path = join(dir, 'config.yml');
  const fd = openSync(
    path,
    constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    writeFileSync(fd, contents, 'utf8');
    fchownSync(fd, stat.uid, stat.gid);
    fchmodSync(fd, stat.mode & 0o777);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return { dir, path };
}
function syncDirectory(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function replaceConfig(candidate, expected) {
  if (readPrivate(CONFIG, MAX_CONFIG).text !== expected) refuse();
  renameSync(candidate.path, CONFIG);
  syncDirectory(dirname(CONFIG));
}
/** Transaction seam for isolated tests; production host implements only the fixed config/container. */
export function switchRoute(host, slot) {
  const previous = host.read();
  const port = configPort(previous, host.settings);
  const next = renderSlot(previous, host.settings, slot);
  host.verifyTarget();
  host.verifyCurrent(port);
  if (next === previous) {
    host.prove(slotPort(slot));
    return 'UNCHANGED';
  }
  host.validate(next, slotPort(slot));
  host.backup(previous);
  let replaced = false;
  try {
    // Mark the write attempt before it starts: an fsync failure after rename must also roll back.
    replaced = true;
    host.replace(next, previous);
    host.restart();
    host.prove(slotPort(slot));
    return 'SWITCHED';
  } catch {
    if (replaced) {
      try {
        host.restore(previous, next);
        host.restart();
        host.provePrevious(port);
      } catch {
        throw new Error('QFJ_TUNNEL_ROLLBACK_INCOMPLETE');
      }
    }
    throw new Error('QFJ_TUNNEL_SWITCH_ROLLED_BACK');
  }
}
function realHost(settings, marker, slot, id, sha) {
  secureDirectory(dirname(CONFIG));
  const source = readPrivate(CONFIG, MAX_CONFIG);
  let current = connector(settings);
  function restart() {
    const before = inspect(current.id, '{{.State.StartedAt}}');
    command('docker', ['restart', '--time', '10', current.id], 40000);
    const after = connector(settings);
    if (after.id !== current.id || after.image !== current.image || after.started === before)
      refuse();
    current = after;
    waitReady(settings);
  }
  function replace(text, expected) {
    const candidate = createCandidate(dirname(CONFIG), text, source.stat);
    try {
      replaceConfig(candidate, expected);
    } finally {
      rmSync(candidate.dir, { recursive: true, force: true });
    }
  }
  return {
    settings,
    read: () => source.text,
    verifyTarget: () => verifySlot(slot, id, sha),
    verifyCurrent: (port) => {
      runningRoutes(settings, port);
      waitReady(settings);
    },
    validate: (text, port) => {
      const candidate = createCandidate(dirname(CONFIG), text, source.stat);
      try {
        validateRoutes(
          (args) =>
            command(
              'docker',
              [
                'run',
                '--rm',
                '--pull',
                'never',
                '--network',
                'none',
                '--read-only',
                '--user',
                '0:0',
                '--mount',
                'type=bind,source=' + candidate.path + ',target=/qfj-config.yml,readonly',
                '--entrypoint',
                'cloudflared',
                current.image,
                'tunnel',
                '--config',
                '/qfj-config.yml',
                'ingress',
                ...args,
              ],
              30000,
            ),
          port,
        );
      } finally {
        rmSync(candidate.dir, { recursive: true, force: true });
      }
    },
    backup: (text) => {
      const root = join(dirname(marker), 'tunnel-backups');
      mkdirSync(root, { recursive: true, mode: 0o700 });
      secureDirectory(root);
      const dir = mkdtempSync(join(root, 'route-'));
      const fd = openSync(
        join(dir, 'config.yml'),
        constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
        0o600,
      );
      try {
        writeFileSync(fd, text, 'utf8');
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      syncDirectory(dir);
      syncDirectory(root);
    },
    replace,
    restart,
    prove: (port) => {
      prove(settings, port);
      verifySlot(slot, id, sha);
    },
    restore: (previous, next) => {
      const actual = readPrivate(CONFIG, MAX_CONFIG).text;
      if (actual === previous) return;
      if (actual !== next) refuse(); // concurrent operator edit: never overwrite it
      replace(previous, next);
    },
    provePrevious: (port) => {
      runningRoutes(settings, port);
      waitReady(settings);
      verifyAccessRedirect(curl('https://' + JARVIS + '/'), settings.teamName);
      verifyAccessRedirect(curl('https://' + VOX + '/'), settings.teamName);
    },
  };
}
function main() {
  try {
    const [mode, ...args] = process.argv.slice(2);
    if (mode === 'check' && args.length === 2) {
      const [slot, team] = args;
      probeEdgeAndLocal(slotPort(slot), team);
      console.log('QFJ_TUNNEL_CHECK_PASS access=challenged local=login-redirect');
      return;
    }
    if (mode === 'preflight' && args.length === 1 && process.getuid?.() === 0) {
      const [marker] = args;
      if (resolve(marker) !== marker) refuse();
      const settings = readSettings(marker);
      secureDirectory(dirname(CONFIG));
      const port = configPort(readPrivate(CONFIG, MAX_CONFIG).text, settings);
      connector(settings);
      runningRoutes(settings, port);
      waitReady(settings);
      verifyAccessRedirect(curl('https://' + JARVIS + '/'), settings.teamName);
      verifyAccessRedirect(curl('https://' + VOX + '/'), settings.teamName);
      console.log('QFJ_TUNNEL_PREFLIGHT_PASS');
      return;
    }
    if (!['switch', 'smoke'].includes(mode) || args.length !== 4 || process.getuid?.() !== 0)
      refuse();
    const [marker, slot, id, sha] = args;
    if (resolve(marker) !== marker) refuse();
    const settings = readSettings(marker);
    if (mode === 'switch') {
      const result = switchRoute(realHost(settings, marker, slot, id, sha), slot);
      console.log('QFJ_TUNNEL_' + result + ' slot=' + slot + ' source=' + sha);
    } else {
      verifySlot(slot, id, sha);
      if (configPort(readPrivate(CONFIG, MAX_CONFIG).text, settings) !== slotPort(slot)) refuse();
      prove(settings, slotPort(slot));
      console.log('QFJ_TUNNEL_SMOKE_PASS slot=' + slot + ' source=' + sha);
    }
  } catch (e) {
    const code =
      e instanceof Error &&
      ['QFJ_TUNNEL_SWITCH_ROLLED_BACK', 'QFJ_TUNNEL_ROLLBACK_INCOMPLETE'].includes(e.message)
        ? e.message
        : 'QFJ_TUNNEL_ROUTE_REFUSED';
    console.error(code);
    process.exitCode = 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
