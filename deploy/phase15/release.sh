#!/usr/bin/env bash
# QF Jarvis Scale Phase 15 immutable release controller.
# Jarvis OS is blue/green. Gateway + durable worker are updated by controlled
# rolling/drain only after the new OS traffic path is externally proven.
set -Eeuo pipefail
umask 077

COMMAND="${1:-}"
MANIFEST="${2:-}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
CLI="$ROOT/scripts/scale/phase15-release.mjs"
STATE_ROOT="${QFJ_PHASE15_STATE_ROOT:-/var/lib/qf-jarvis-phase15}"
STATE_FILE="$STATE_ROOT/state.json"
STAGED_MANIFEST="$STATE_ROOT/staged-manifest.json"
CURRENT_MANIFEST="$STATE_ROOT/current-manifest.json"
PREVIOUS_MANIFEST="$STATE_ROOT/previous-manifest.json"
LOCK_FILE="$STATE_ROOT/release.lock"
TUNNEL_MODE_FILE="$STATE_ROOT/tunnel-route.json"
SWITCH_ADAPTER="${QFJ_PHASE15_SWITCH_ADAPTER:-/usr/local/sbin/qfj-phase15-switch}"
PUBLIC_SMOKE_URL="${QFJ_PHASE15_PUBLIC_SMOKE_URL:-https://jarvis.quickfurno.in/login}"
TRAEFIK_DYNAMIC_FILE="${QFJ_PHASE15_TRAEFIK_DYNAMIC_FILE:-/docker/traefik/dynamic/jarvis-phase15.yml}"
WORKER_PROVIDER_MODE="${QFJ_WORKER_PROVIDER_MODE:-OPENAI_LUNA_SOL}"
WORKER_KNOWLEDGE_MODE=""
REQUESTED_WORKER_KNOWLEDGE_MODE=""
WORKER_JEV_MODE="${QFJ_WORKER_JEV_MODE:-DISABLED}"

OS_BASE="$ROOT/deploy/jarvis-os/compose.production.yml"
OS_REGISTRY="$ROOT/deploy/jarvis-os/compose.registry.yml"
OS_SLOT="$ROOT/deploy/phase15/compose.jarvis-os-slot.yml"
COORDINATION_COMPOSE="$ROOT/deploy/coordination/compose.production.yml"
GATEWAY_BASE="$ROOT/deploy/quickfurno-gateway/compose.production.yml"
GATEWAY_REGISTRY="$ROOT/deploy/quickfurno-gateway/compose.registry.yml"
GATEWAY_COORDINATION="$ROOT/deploy/quickfurno-gateway/compose.coordination.yml"
GATEWAY_INGRESS="$ROOT/deploy/quickfurno-gateway/compose.ingress.yml"
GATEWAY_OBSERVABILITY="$ROOT/deploy/quickfurno-gateway/compose.observability.yml"
GATEWAY_DATABASE_CONFIG="/srv/qf-jarvis/secrets/qf-jarvis-gateway-database.json"
GATEWAY_DATABASE_CA="/srv/qf-jarvis/secrets/postgres-ca.pem"
WORKER_BASE_GROQ="$ROOT/deploy/quickfurno-worker/compose.production.yml"
WORKER_BASE_OPENAI="$ROOT/deploy/quickfurno-worker/compose.openai.production.yml"
WORKER_REGISTRY="$ROOT/deploy/quickfurno-worker/compose.registry.yml"
WORKER_COORDINATION="$ROOT/deploy/quickfurno-worker/compose.coordination.yml"
WORKER_KNOWLEDGE="$ROOT/deploy/quickfurno-worker/compose.knowledge.yml"
WORKER_VENDOR_SUPPORT="$ROOT/deploy/quickfurno-worker/compose.vendor-support.yml"
WORKER_JEV="$ROOT/deploy/quickfurno-worker/compose.jev.yml"
WORKER_OBSERVABILITY="$ROOT/deploy/quickfurno-worker/compose.observability.yml"
WORKER_DISABLE="$ROOT/deploy/quickfurno-worker/disable.sh"
WORKER_CONFIG="/srv/qf-jarvis/secrets/qf-jarvis-whatsapp-worker.json"
WORKER_CONTROL_DIR="/srv/qf-jarvis/state/quickfurno-worker-control"
WORKER_DISABLE_FILE="$WORKER_CONTROL_DIR/DISABLE_MODEL"

die(){ echo "QFJ_PHASE15_REFUSED: $1" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "must run as root on the approved deployment host"

# Explicit held commands make older host controllers fail closed before staging.
# No command in this controller grants worker model/send activation authority.
case "$COMMAND" in
  capabilities)
    [[ "$#" -eq 1 ]] || die "capabilities takes no arguments"
    printf '%s\n' '{"protocol":"qfj.phase15.controller-capabilities.v1","workerPosture":"HELD","heldCommands":["promote-held","rollback-held","restore-current-held"],"knowledgeModes":["DISABLED","HYBRID"],"automaticWorkerActivation":false,"configurationRollback":"OPERATOR_MANAGED"}'
    exit 0
    ;;
  stage) [[ "$#" -eq 2 && -n "$MANIFEST" ]] || die "stage requires exactly one manifest" ;;
  promote|promote-held|rollback|rollback-held|restore-current-held)
    [[ "$#" -le 2 ]] || die "held transition takes at most one knowledge mode"
    REQUESTED_WORKER_KNOWLEDGE_MODE="${2:-}"
    case "$REQUESTED_WORKER_KNOWLEDGE_MODE" in ""|DISABLED|HYBRID) ;; *) die "knowledge mode must be DISABLED or HYBRID" ;; esac
    ;;
  reconcile-bootstrap|status) [[ "$#" -eq 1 ]] || die "$COMMAND takes no arguments" ;;
  *) die "usage: release.sh <capabilities|stage manifest|promote-held [DISABLED|HYBRID]|rollback-held [DISABLED|HYBRID]|restore-current-held [DISABLED|HYBRID]|reconcile-bootstrap|status>" ;;
esac

install -d -o 0 -g 0 -m 0700 "$STATE_ROOT"
[[ -d "$STATE_ROOT" && ! -L "$STATE_ROOT" ]] || die "state root invalid"
touch "$LOCK_FILE"; chmod 0600 "$LOCK_FILE"
exec 9>"$LOCK_FILE"; flock -x 9

manifest_value(){
  local file="$1" field="$2"
  node - "$file" "$field" <<'NODE'
const fs=require('node:fs');
const [file,field]=process.argv.slice(2);
const m=JSON.parse(fs.readFileSync(file,'utf8'));
if(field==='sha') console.log(m.sourceSha);
else if(field==='release') console.log(m.releaseId);
else if(field.startsWith('image:')){
  const role=field.slice(6);
  const image=m.images.find((x)=>x.role===role);
  if(!image) process.exit(2);
  console.log(image.ref);
}else throw new Error('field');
NODE
}

state_value(){
  local field="$1"
  [[ -f "$STATE_FILE" ]] || { printf '\n'; return; }
  node -e 'const fs=require("node:fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const v=j[process.argv[2]];console.log(v==null?"":v)' "$STATE_FILE" "$field"
}

validate_manifest(){
  [[ -f "$1" && ! -L "$1" ]] || die "manifest must be regular non-symlink file"
  node "$CLI" validate --manifest "$1" --system JARVIS --promotable
}

verify_image(){
  local ref="$1" sha="$2" actual
  [[ "$ref" =~ @sha256:[0-9a-f]{64}$ ]] || { echo "QFJ_PHASE15_IMAGE_REFUSED: mutable image reference" >&2; return 1; }
  docker pull "$ref" >/dev/null || return 1
  actual="$(docker image inspect "$ref" --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}')"
  [[ "$actual" == "$sha" ]] || { echo "QFJ_PHASE15_IMAGE_REFUSED: image revision $actual does not match $sha" >&2; return 1; }
}

target_slot(){
  local manifest="$1"
  if [[ -f "$STATE_FILE" ]]; then
    node "$CLI" plan --manifest "$manifest" --state "$STATE_FILE" --system JARVIS |
      node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>console.log(JSON.parse(s).targetSlot));'
  else
    node "$CLI" plan --manifest "$manifest" --system JARVIS |
      node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>console.log(JSON.parse(s).targetSlot));'
  fi
}

os_compose(){
  local slot="$1" manifest="$2"; shift 2
  local sha ref host_port
  sha="$(manifest_value "$manifest" sha)"
  ref="$(manifest_value "$manifest" image:jarvis-os)"
  case "$slot" in
    blue) host_port=3201 ;;
    green) host_port=3202 ;;
    *) die "invalid Jarvis OS slot: $slot" ;;
  esac
  env JOS_IMAGE_TAG="$sha" JOS_IMAGE_REF="$ref" QFJ_PHASE15_SLOT="$slot" QFJ_PHASE15_HOST_PORT="$host_port" \
    docker compose -p "qf-jarvis-os-$slot" -f "$OS_BASE" -f "$OS_REGISTRY" -f "$OS_SLOT" "$@"
}

wait_os(){
  local slot="$1" manifest="$2" id status sha
  sha="$(manifest_value "$manifest" sha)"
  id="$(os_compose "$slot" "$manifest" ps -q jarvis-os)"
  [[ -n "$id" ]] || die "Jarvis OS $slot container missing"
  status=unknown
  for _ in $(seq 1 60); do
    status="$(docker inspect "$id" --format '{{.State.Health.Status}}' 2>/dev/null || echo unknown)"
    [[ "$status" == "healthy" ]] && break
    sleep 2
  done
  [[ "$status" == "healthy" ]] || die "Jarvis OS $slot unhealthy: $status"
  [[ "$(docker inspect "$id" --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}')" == "$sha" ]] ||
    die "Jarvis OS revision mismatch"
  docker exec "$id" node -e "fetch('http://127.0.0.1:3000/login',{redirect:'manual'}).then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"
  [[ "$(docker inspect "$id" --format '{{ index .Config.Labels "traefik.enable" }}')" == "false" ]] ||
    die "staged Jarvis OS must remain private"
}

tunnel_selected(){
  [[ -e "$TUNNEL_MODE_FILE" || -L "$TUNNEL_MODE_FILE" ]]
}

preflight_tunnel_route(){
  if tunnel_selected; then
    [[ ! -e "$TRAEFIK_DYNAMIC_FILE" && ! -L "$TRAEFIK_DYNAMIC_FILE" ]] || return 1
    node "$HERE/jarvis-tunnel-route.mjs" preflight "$TUNNEL_MODE_FILE"
  fi
}

switch_traffic(){
  local slot="$1" manifest="$2" id sha
  id="$(os_compose "$slot" "$manifest" ps -q jarvis-os)"
  sha="$(manifest_value "$manifest" sha)"
  if tunnel_selected; then
    [[ ! -e "$TRAEFIK_DYNAMIC_FILE" && ! -L "$TRAEFIK_DYNAMIC_FILE" ]] || return 1
    node "$HERE/jarvis-tunnel-route.mjs" switch "$TUNNEL_MODE_FILE" "$slot" "$id" "$sha"
  else
    [[ -x "$SWITCH_ADAPTER" ]] || die "approved switch adapter missing: $SWITCH_ADAPTER"
    "$SWITCH_ADAPTER" "$slot" "$id" "$sha"
  fi
}

public_smoke(){
  if tunnel_selected; then
    local slot="$1" manifest="$2" id sha
    [[ ! -e "$TRAEFIK_DYNAMIC_FILE" && ! -L "$TRAEFIK_DYNAMIC_FILE" ]] || return 1
    id="$(os_compose "$slot" "$manifest" ps -q jarvis-os)" || return 1
    sha="$(manifest_value "$manifest" sha)" || return 1
    node "$HERE/jarvis-tunnel-route.mjs" smoke "$TUNNEL_MODE_FILE" "$slot" "$id" "$sha"
    return $?
  fi
  [[ "$PUBLIC_SMOKE_URL" == https://* ]] || die "public smoke must use HTTPS"
  curl --fail --silent --show-error --location --max-time 10 --retry 2 "$PUBLIC_SMOKE_URL" >/dev/null
}

legacy_runtime_healthy(){
  [[ "$(docker inspect qf-jarvis-os --format '{{.State.Health.Status}}' 2>/dev/null || true)" == "healthy" ]] || return 1
  [[ "$(docker inspect qf-jarvis-gateway --format '{{.State.Health.Status}}' 2>/dev/null || true)" == "healthy" ]] || return 1
  [[ "$(docker inspect qf-jarvis-whatsapp-worker --format '{{.State.Running}}' 2>/dev/null || true)" == "true" ]] || return 1
  docker logs qf-jarvis-whatsapp-worker 2>&1 | grep -q 'qfj-whatsapp-worker READY'
}

reconcile_bootstrap(){
  ! tunnel_selected || die "bootstrap reconcile unavailable in tunnel mode"
  local active backup headers ok
  active="$(state_value activeSlot)"
  [[ -z "$active" ]] || die "bootstrap reconcile requires null release state"
  [[ ! -f "$CURRENT_MANIFEST" && ! -f "$PREVIOUS_MANIFEST" ]] ||
    die "bootstrap reconcile refuses signed current/previous state"
  [[ -f "$TRAEFIK_DYNAMIC_FILE" && ! -L "$TRAEFIK_DYNAMIC_FILE" ]] ||
    die "bootstrap reconcile route is absent"
  grep -Eq "127\\.0\\.0\\.1:(3201|3202)" "$TRAEFIK_DYNAMIC_FILE" ||
    die "bootstrap reconcile route is not a Phase-15 slot"
  legacy_runtime_healthy || die "legacy Jarvis runtime is not healthy"

  backup="$STATE_ROOT/bootstrap-reconcile-route.yml"
  install -o 0 -g 0 -m 0600 "$TRAEFIK_DYNAMIC_FILE" "$backup"
  rm -f "$TRAEFIK_DYNAMIC_FILE"

  ok=0
  for _ in $(seq 1 30); do
    headers="$(mktemp "$STATE_ROOT/.bootstrap-headers.XXXXXX")"
    if curl -fsS -D "$headers" -o /dev/null --max-time 10 "$PUBLIC_SMOKE_URL" &&
       ! tr -d '\r' < "$headers" | grep -qi '^x-qfj-release:'; then
      ok=1
      rm -f "$headers"
      break
    fi
    rm -f "$headers"
    sleep 2
  done
  if [[ "$ok" != "1" ]]; then
    install -o 0 -g 0 -m 0644 "$backup" "$TRAEFIK_DYNAMIC_FILE"
    die "legacy route did not recover; Phase-15 route restored"
  fi

  docker stop qf-jarvis-os-blue qf-jarvis-os-green >/dev/null 2>&1 || true
  rm -f "$STAGED_MANIFEST"
  echo "QFJ_PHASE15_BOOTSTRAP_RECONCILED route=legacy state=null"
}

ensure_coordination(){
  local id status
  [[ -f "$COORDINATION_COMPOSE" ]] || die "coordination compose missing"
  docker compose -p qf-jarvis-coordination -f "$COORDINATION_COMPOSE" up -d valkey ||
    die "coordination startup failed"
  id="$(docker compose -p qf-jarvis-coordination -f "$COORDINATION_COMPOSE" ps -q valkey)"
  [[ -n "$id" ]] || die "coordination container missing"
  status=unknown
  for _ in $(seq 1 45); do
    status="$(docker inspect "$id" --format '{{.State.Health.Status}}' 2>/dev/null || echo unknown)"
    [[ "$status" == "healthy" ]] && break
    sleep 2
  done
  [[ "$status" == "healthy" ]] || die "coordination unhealthy: $status"
  docker network inspect qf-jarvis-coordination >/dev/null 2>&1 || die "coordination network missing"
}

preflight_gateway_database_secrets(){
  [[ -f "$GATEWAY_DATABASE_CONFIG" && ! -L "$GATEWAY_DATABASE_CONFIG" && -s "$GATEWAY_DATABASE_CONFIG" ]] || {
    echo "QFJ_PHASE15_CONSUMER_REFUSED: gateway database config source must be a non-empty regular file" >&2
    return 1
  }
  [[ -f "$GATEWAY_DATABASE_CA" && ! -L "$GATEWAY_DATABASE_CA" && -s "$GATEWAY_DATABASE_CA" ]] || {
    echo "QFJ_PHASE15_CONSUMER_REFUSED: gateway database CA source must be a non-empty regular file" >&2
    return 1
  }
  node - "$GATEWAY_DATABASE_CONFIG" <<'NODE' || return 1
const fs = require("node:fs");
const path = process.argv[2];
let value;
try {
  value = JSON.parse(fs.readFileSync(path, "utf8"));
} catch {
  process.stderr.write("QFJ_PHASE15_CONSUMER_REFUSED: gateway database config JSON invalid\n");
  process.exit(1);
}
const ok =
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  typeof value.connectionString === "string" &&
  value.connectionString.length > 0 &&
  value.tls &&
  typeof value.tls === "object" &&
  value.tls.mode === "verify-full" &&
  value.tls.caFile === "/run/secrets/postgres-ca.pem" &&
  (value.maxConnections === undefined ||
    (Number.isInteger(value.maxConnections) && value.maxConnections >= 1 && value.maxConnections <= 3));
if (!ok) {
  process.stderr.write("QFJ_PHASE15_CONSUMER_REFUSED: gateway database config shape invalid\n");
  process.exit(1);
}
NODE
  openssl x509 -in "$GATEWAY_DATABASE_CA" -noout -text 2>/dev/null | grep -q 'CA:TRUE' || {
    echo "QFJ_PHASE15_CONSUMER_REFUSED: gateway database CA bundle invalid" >&2
    return 1
  }
}

roll_gateway(){
  local manifest="$1" sha ref id status
  preflight_gateway_database_secrets || return 1
  sha="$(manifest_value "$manifest" sha)"
  ref="$(manifest_value "$manifest" image:jarvis-gateway)"
  verify_image "$ref" "$sha" || return 1
  env QFJ_GATEWAY_IMAGE_TAG="$sha" QFJ_GATEWAY_IMAGE_REF="$ref" \
    docker compose -p qf-jarvis-gateway \
      -f "$GATEWAY_BASE" -f "$GATEWAY_REGISTRY" -f "$GATEWAY_COORDINATION" -f "$GATEWAY_INGRESS" -f "$GATEWAY_OBSERVABILITY" up -d quickfurno-gateway || return 1
  id="$(env QFJ_GATEWAY_IMAGE_TAG="$sha" QFJ_GATEWAY_IMAGE_REF="$ref" docker compose -p qf-jarvis-gateway -f "$GATEWAY_BASE" -f "$GATEWAY_REGISTRY" -f "$GATEWAY_COORDINATION" -f "$GATEWAY_INGRESS" -f "$GATEWAY_OBSERVABILITY" ps -q quickfurno-gateway)"
  [[ -n "$id" ]] || { echo "QFJ_PHASE15_CONSUMER_REFUSED: gateway container missing" >&2; return 1; }
  status=unknown
  for _ in $(seq 1 45); do
    status="$(docker inspect "$id" --format '{{.State.Health.Status}}' 2>/dev/null || echo unknown)"
    [[ "$status" == "healthy" ]] && break
    sleep 2
  done
  [[ "$status" == "healthy" ]] || { echo "QFJ_PHASE15_CONSUMER_REFUSED: gateway unhealthy: $status" >&2; return 1; }
  [[ "$(docker inspect "$id" --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}')" == "$sha" ]] || {
    echo "QFJ_PHASE15_CONSUMER_REFUSED: gateway revision mismatch" >&2
    return 1
  }
}

preflight_worker_knowledge_mode(){
  [[ -f "$WORKER_CONFIG" && ! -L "$WORKER_CONFIG" && -s "$WORKER_CONFIG" ]] || {
    echo "QFJ_PHASE15_CONSUMER_REFUSED: worker config must be a non-empty regular file" >&2
    return 1
  }
  local configured
  configured="$(node - "$WORKER_CONFIG" <<'NODE'
const fs = require("node:fs");
try {
  const file = process.argv[2];
  if (fs.statSync(file).size > 1024 * 1024) throw new Error("size");
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  const mode = config.knowledge?.mode ?? "DISABLED";
  if (mode !== "DISABLED" && mode !== "HYBRID") throw new Error("mode");
  process.stdout.write(mode);
} catch {
  process.stderr.write("QFJ_PHASE15_CONSUMER_REFUSED: worker knowledge config invalid\n");
  process.exit(1);
}
NODE
)" || return 1
  if [[ -n "$REQUESTED_WORKER_KNOWLEDGE_MODE" && "$configured" != "$REQUESTED_WORKER_KNOWLEDGE_MODE" ]]; then
    echo "QFJ_PHASE15_CONSUMER_REFUSED: requested knowledge mode does not match worker config" >&2
    return 1
  fi
  WORKER_KNOWLEDGE_MODE="$configured"
}

preflight_worker_binding(){
  local manifest="$1" sha
  [[ "$WORKER_KNOWLEDGE_MODE" == "HYBRID" ]] || return 0
  sha="$(manifest_value "$manifest" sha)"
  node - "$WORKER_CONFIG" "$sha" <<'NODE'
const fs = require("node:fs");
try {
  const config = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  if (config.revision !== process.argv[3]) throw new Error("revision");
} catch {
  process.stderr.write("QFJ_PHASE15_CONSUMER_REFUSED: HYBRID config revision does not match target image source\n");
  process.exit(1);
}
NODE
}

hold_worker(){
  [[ ! -L "$WORKER_CONTROL_DIR" && ! -L "$WORKER_DISABLE_FILE" ]] || {
    echo "QFJ_PHASE15_WORKER_HOLD_FAILED: symlink control path refused" >&2
    return 1
  }
  "$WORKER_DISABLE" >/dev/null || return 1
  [[ -f "$WORKER_DISABLE_FILE" && ! -L "$WORKER_DISABLE_FILE" ]] || {
    echo "QFJ_PHASE15_WORKER_HOLD_FAILED: DISABLE_MODEL must be a regular non-symlink file" >&2
    return 1
  }
}

verify_worker_held(){
  local id="${1:-qf-jarvis-whatsapp-worker}" posture="${2:-RUNNING}" running
  [[ -f "$WORKER_DISABLE_FILE" && ! -L "$WORKER_DISABLE_FILE" ]] || {
    echo "QFJ_PHASE15_WORKER_HOLD_FAILED: host DISABLE_MODEL absent" >&2
    return 1
  }
  docker inspect "$id" --format '{{json .Mounts}}' |
    node -e '
      let input="";
      process.stdin.on("data",d=>input+=d);
      process.stdin.on("end",()=>{
        try{
          const mounts=JSON.parse(input);
          const held=mounts.some(m=>m.Type==="bind"&&m.Source===process.argv[1]&&m.Destination==="/var/run/qfj-control"&&m.RW===false);
          process.exit(held?0:1);
        }catch{process.exit(1);}
      });
    ' "$WORKER_CONTROL_DIR" || {
      echo "QFJ_PHASE15_WORKER_HOLD_FAILED: read-only control mount absent" >&2
      return 1
    }
  running="$(docker inspect "$id" --format '{{.State.Running}}' 2>/dev/null)" || return 1
  if [[ "$running" == "false" && "$posture" == "ALLOW_STOPPED" ]]; then
    echo "QFJ_PHASE15_WORKER_HELD worker=STOPPED"
    return 0
  fi
  [[ "$running" == "true" ]] || {
    echo "QFJ_PHASE15_WORKER_HOLD_FAILED: worker is not running for post-install hold proof" >&2
    return 1
  }
  docker exec "$id" node -e '
    const fs=require("node:fs");
    const path="/var/run/qfj-control/DISABLE_MODEL";
    try{const s=fs.lstatSync(path);process.exit(s.isFile()&&!s.isSymbolicLink()?0:1);}
    catch{process.exit(1);}
  ' || {
    echo "QFJ_PHASE15_WORKER_HOLD_FAILED: worker cannot see DISABLE_MODEL" >&2
    return 1
  }
  echo "QFJ_PHASE15_WORKER_HELD knowledge=$WORKER_KNOWLEDGE_MODE"
}

worker_args(){
  local base
  case "$WORKER_PROVIDER_MODE" in
    GROQ_ONLY) base="$WORKER_BASE_GROQ" ;;
    OPENAI_LUNA_SOL) base="$WORKER_BASE_OPENAI" ;;
    *) die "worker provider mode invalid" ;;
  esac
  WORKER_ARGS=(-p qf-jarvis-whatsapp-worker -f "$base" -f "$WORKER_REGISTRY" -f "$WORKER_COORDINATION" -f "$WORKER_OBSERVABILITY")
  case "$WORKER_KNOWLEDGE_MODE" in
    DISABLED) ;;
    HYBRID) WORKER_ARGS+=(-f "$WORKER_KNOWLEDGE") ;;
    *) die "worker knowledge mode invalid" ;;
  esac
  # The signed optional overlay mounts only the dedicated worker request key
  # and the enrolled Core PUBLIC response key. Riya-only rollback is unaffected.
  local support_mode
  support_mode="$(node - "$WORKER_CONFIG" <<'NODE'
const fs = require("node:fs");
try {
  const config = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  process.stdout.write(config.vendorSupport === undefined ? "OFF" : "ON");
} catch {
  process.stderr.write("QFJ_PHASE15_CONSUMER_REFUSED: vendor support configuration invalid\n");
  process.exit(1);
}
NODE
)" || return 1
  if [[ "$support_mode" == "ON" ]]; then
    [[ "$(node "$ROOT/deploy/quickfurno-worker/vendor-support-key.mjs" check-binding)" == "ON" ]] || return 1
    WORKER_ARGS+=(-f "$WORKER_VENDOR_SUPPORT")
  fi
  local core_tools_mode
  core_tools_mode="$(node -e 'const c=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"));const v=c.coreToolsV1;process.stdout.write(v&&v.JARVIS_CORE_TOOLS_MODE===c.environment&&Object.values(v.flags??{}).some(x=>x===true)?"ON":"OFF");' "$WORKER_CONFIG")" || return 1
  if [[ "$core_tools_mode" == "ON" ]]; then
    [[ "$(node "$ROOT/deploy/quickfurno-worker/core-tools-v1-key.mjs" check-binding)" == "ON" ]] || return 1
    WORKER_ARGS+=(-f "$ROOT/deploy/quickfurno-worker/compose.core-tools-v1.yml")
  fi
  case "$WORKER_JEV_MODE" in
    DISABLED) ;;
    SHADOW) WORKER_ARGS+=(-f "$WORKER_JEV") ;;
    *) die "worker JEV mode invalid" ;;
  esac
}

roll_worker_disabled(){
  local manifest="$1" sha ref id running
  sha="$(manifest_value "$manifest" sha)"
  ref="$(manifest_value "$manifest" image:jarvis-worker)"
  hold_worker || return 1
  preflight_worker_knowledge_mode || return 1
  preflight_worker_binding "$manifest" || return 1
  verify_image "$ref" "$sha" || return 1
  worker_args || return 1
  env QFJ_WORKER_IMAGE_TAG="$sha" QFJ_WORKER_IMAGE_REF="$ref" \
    docker compose "${WORKER_ARGS[@]}" up -d --force-recreate quickfurno-worker || return 1
  id="$(env QFJ_WORKER_IMAGE_TAG="$sha" QFJ_WORKER_IMAGE_REF="$ref" docker compose "${WORKER_ARGS[@]}" ps -q quickfurno-worker)"
  [[ -n "$id" ]] || { echo "QFJ_PHASE15_CONSUMER_REFUSED: worker container missing" >&2; return 1; }
  running=false
  for _ in $(seq 1 60); do
    running="$(docker inspect "$id" --format '{{.State.Running}}' 2>/dev/null || echo false)"
    if [[ "$running" == "true" ]] && docker logs "$id" 2>&1 | grep -q 'qfj-whatsapp-worker READY'; then break; fi
    sleep 2
  done
  [[ "$running" == "true" ]] || { echo "QFJ_PHASE15_CONSUMER_REFUSED: worker not running" >&2; return 1; }
  docker logs "$id" 2>&1 | grep -q 'qfj-whatsapp-worker READY' || { echo "QFJ_PHASE15_CONSUMER_REFUSED: worker not READY" >&2; return 1; }
  [[ "$(docker inspect "$id" --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}')" == "$sha" ]] || {
    echo "QFJ_PHASE15_CONSUMER_REFUSED: worker revision mismatch" >&2
    return 1
  }

  local aos_observation_status="missing"
  for _ in $(seq 1 30); do
    if docker exec "$id" node -e '
      const fs=require("node:fs");
      const market=JSON.parse(fs.readFileSync("/var/run/qfj-observability/aos-market-capacity.json","utf8"));
      if(market.protocol!=="qfj.aos.market-capacity-observation.v1")process.exit(2);
      if(market.executionAuthority!=="NONE"||market.businessEffect!==false||market.productionMutation!==false)process.exit(3);
      const attention=JSON.parse(fs.readFileSync("/var/run/qfj-observability/aos-owner-attention.json","utf8"));
      if(attention.protocol!=="qfj.aos.owner-attention-observation.v1")process.exit(4);
      if(attention.executionAuthority!=="NONE"||attention.businessEffect!==false||attention.outboundNotificationAuthorized!==false)process.exit(5);
    ' >/dev/null 2>&1; then
      aos_observation_status="ready"
      break
    fi
    sleep 1
  done
  if [[ "$aos_observation_status" != "ready" ]]; then
    echo "QFJ_PHASE15_AOS_SHADOW_NOT_READY" >&2
    docker logs "$id" 2>&1 |
      grep 'aos.market_capacity.cycle_failed' |
      tail -n 1 >&2 || true
    return 1
  fi
  verify_worker_held "$id" || return 1
  echo "QFJ_PHASE15_AOS_SHADOW_READY source=$sha"
}

verify_os_aos_observations(){
  local slot="$1" manifest="$2" id
  id="$(os_compose "$slot" "$manifest" ps -q jarvis-os)"
  [[ -n "$id" ]] || {
    echo "QFJ_PHASE15_AOS_OS_NOT_READABLE: jarvis-os container missing" >&2
    return 1
  }

  if ! docker exec "$id" node -e '
    const fs=require("node:fs");
    const market=JSON.parse(fs.readFileSync("/run/observability/aos-market-capacity.json","utf8"));
    if(market.protocol!=="qfj.aos.market-capacity-observation.v1")process.exit(2);
    if(market.executionAuthority!=="NONE"||market.businessEffect!==false||market.productionMutation!==false)process.exit(3);
    const attention=JSON.parse(fs.readFileSync("/run/observability/aos-owner-attention.json","utf8"));
    if(attention.protocol!=="qfj.aos.owner-attention-observation.v1")process.exit(4);
    if(attention.executionAuthority!=="NONE"||attention.businessEffect!==false||attention.outboundNotificationAuthorized!==false)process.exit(5);
  ' >/dev/null 2>&1; then
    echo "QFJ_PHASE15_AOS_OS_NOT_READABLE" >&2
    docker exec "$id" node -e '
      const fs=require("node:fs");
      for(const path of ["/run/observability","/run/observability/aos-market-capacity.json","/run/observability/aos-owner-attention.json"]){
        try{
          const s=fs.statSync(path);
          console.error(JSON.stringify({path,mode:(s.mode&0o777).toString(8),uid:s.uid,gid:s.gid,size:s.size}));
        }catch(error){
          console.error(JSON.stringify({path,errorCode:error&&typeof error==="object"&&"code" in error?String(error.code):"UNKNOWN"}));
        }
      }
    ' >&2 || true
    return 1
  fi
  echo "QFJ_PHASE15_AOS_OS_READABLE slot=$slot"
}

restore_runtime(){
  local slot="$1" manifest="$2"
  local failed=0
  hold_worker || return 1
  switch_traffic "$slot" "$manifest" || failed=1
  public_smoke "$slot" "$manifest" || failed=1
  roll_gateway "$manifest" || failed=1
  roll_worker_disabled "$manifest" || failed=1
  verify_os_aos_observations "$slot" "$manifest" || failed=1
  verify_worker_held || failed=1
  if [[ "$failed" != "0" ]]; then
    echo "QFJ_PHASE15_RUNTIME_RESTORE_INCOMPLETE: worker remains held; operator must reconcile images and matching config/seal/knowledge" >&2
  fi
  return "$failed"
}

write_state(){
  local current_slot="$1" current_manifest="$2" previous_slot="$3" previous_manifest="$4"
  node - "$STATE_FILE.tmp" "$current_slot" "$current_manifest" "$previous_slot" "$previous_manifest" <<'NODE'
const fs=require('node:fs'),crypto=require('node:crypto');
const [out,currentSlot,currentPath,previousSlot,previousPath]=process.argv.slice(2);
const load=(path)=>JSON.parse(fs.readFileSync(path,'utf8'));
const hash=(path)=>crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
const current=load(currentPath);
let previous=null;
if(previousSlot && previousPath && fs.existsSync(previousPath)) previous=load(previousPath);
const state={
  protocol:'qf.release.state.v1',
  activeSlot:currentSlot,
  currentReleaseId:current.releaseId,
  currentSourceSha:current.sourceSha,
  currentManifestSha256:hash(currentPath),
  previousSlot:previous?previousSlot:null,
  previousReleaseId:previous?previous.releaseId:null,
  previousSourceSha:previous?previous.sourceSha:null,
  previousManifestSha256:previous?hash(previousPath):null,
};
fs.writeFileSync(out,JSON.stringify(state,null,2)+'\n',{mode:0o600});
NODE
  chmod 0600 "$STATE_FILE.tmp"; mv -f "$STATE_FILE.tmp" "$STATE_FILE"
}

stage(){
  [[ -n "$MANIFEST" ]] || die "stage requires manifest"
  validate_manifest "$MANIFEST"
  local sha slot osref
  sha="$(manifest_value "$MANIFEST" sha)"
  osref="$(manifest_value "$MANIFEST" image:jarvis-os)"
  verify_image "$osref" "$sha"
  slot="$(target_slot "$MANIFEST")"
  os_compose "$slot" "$MANIFEST" up -d jarvis-os
  wait_os "$slot" "$MANIFEST"
  install -o 0 -g 0 -m 0600 "$MANIFEST" "$STAGED_MANIFEST.tmp"
  mv -f "$STAGED_MANIFEST.tmp" "$STAGED_MANIFEST"
  echo "QFJ_PHASE15_STAGED slot=$slot source=$sha"
}

promote(){
  hold_worker || die "cannot establish worker hold"
  verify_worker_held qf-jarvis-whatsapp-worker ALLOW_STOPPED || die "current worker hold is not visible; manual containment required"
  preflight_tunnel_route || die "tunnel route preflight failed; worker remains held"
  preflight_worker_knowledge_mode || die "worker config preflight failed; worker remains held"
  [[ -f "$STAGED_MANIFEST" ]] || die "no staged release"
  validate_manifest "$STAGED_MANIFEST"
  preflight_worker_binding "$STAGED_MANIFEST" || die "candidate config binding failed; worker remains held"
  local target active
  target="$(target_slot "$STAGED_MANIFEST")"
  active="$(state_value activeSlot)"
  wait_os "$target" "$STAGED_MANIFEST"
  ensure_coordination
  switch_traffic "$target" "$STAGED_MANIFEST"
  if ! public_smoke "$target" "$STAGED_MANIFEST"; then
    if [[ -n "$active" && -f "$CURRENT_MANIFEST" ]]; then switch_traffic "$active" "$CURRENT_MANIFEST" || true; fi
    die "Jarvis OS public smoke failed"
  fi
  # Stateful/durable consumers deliberately do NOT run blue/green concurrently.
  if ! roll_gateway "$STAGED_MANIFEST" ||
     ! roll_worker_disabled "$STAGED_MANIFEST" ||
     ! verify_os_aos_observations "$target" "$STAGED_MANIFEST" ||
     ! verify_worker_held; then
    echo "QFJ_PHASE15_CONSUMER_PROMOTION_FAILED" >&2
    if [[ -n "$active" && -f "$CURRENT_MANIFEST" ]]; then
      restore_runtime "$active" "$CURRENT_MANIFEST" || true
    fi
    die "durable consumer promotion failed; previous image restore attempted; worker remains held and config/seal/knowledge require operator verification"
  fi

  if [[ -f "$CURRENT_MANIFEST" && -n "$active" ]]; then
    cp -f "$CURRENT_MANIFEST" "$PREVIOUS_MANIFEST.tmp"; chmod 0600 "$PREVIOUS_MANIFEST.tmp"; mv -f "$PREVIOUS_MANIFEST.tmp" "$PREVIOUS_MANIFEST"
  else
    rm -f "$PREVIOUS_MANIFEST"
  fi
  cp -f "$STAGED_MANIFEST" "$CURRENT_MANIFEST.tmp"; chmod 0600 "$CURRENT_MANIFEST.tmp"; mv -f "$CURRENT_MANIFEST.tmp" "$CURRENT_MANIFEST"
  write_state "$target" "$CURRENT_MANIFEST" "$active" "$PREVIOUS_MANIFEST"
  rm -f "$STAGED_MANIFEST"
  echo "QFJ_PHASE15_PROMOTED slot=$target source=$(manifest_value "$CURRENT_MANIFEST" sha) worker=HELD knowledge=$WORKER_KNOWLEDGE_MODE"
}

rollback(){
  hold_worker || die "cannot establish worker hold"
  verify_worker_held qf-jarvis-whatsapp-worker ALLOW_STOPPED || die "current worker hold is not visible; manual containment required"
  preflight_tunnel_route || die "tunnel route preflight failed; worker remains held"
  preflight_worker_knowledge_mode || die "worker config preflight failed; worker remains held"
  [[ -f "$CURRENT_MANIFEST" && -f "$PREVIOUS_MANIFEST" && -f "$STATE_FILE" ]] || die "previous signed release unavailable"
  local active previous
  active="$(state_value activeSlot)"; previous="$(state_value previousSlot)"
  [[ -n "$active" && -n "$previous" && "$active" != "$previous" ]] || die "rollback state invalid"
  validate_manifest "$PREVIOUS_MANIFEST"
  preflight_worker_binding "$PREVIOUS_MANIFEST" || die "rollback config binding failed; restore matching config/seal before retrying; worker remains held"
  wait_os "$previous" "$PREVIOUS_MANIFEST"
  # Durable consumers are rolled back disabled first; V0/V1 rolling compatibility keeps the boundary valid.
  if ! roll_gateway "$PREVIOUS_MANIFEST" ||
     ! roll_worker_disabled "$PREVIOUS_MANIFEST" ||
     ! verify_os_aos_observations "$previous" "$PREVIOUS_MANIFEST" ||
     ! switch_traffic "$previous" "$PREVIOUS_MANIFEST"; then
    echo "QFJ_PHASE15_ROLLBACK_CONSUMER_FAILED" >&2
    restore_runtime "$active" "$CURRENT_MANIFEST" || true
    die "rollback consumer transition failed; current image restore attempted; worker remains held"
  fi
  if ! public_smoke "$previous" "$PREVIOUS_MANIFEST"; then
    echo "QFJ_PHASE15_ROLLBACK_SMOKE_FAILED" >&2
    restore_runtime "$active" "$CURRENT_MANIFEST" || true
    die "rollback public smoke failed; current image restore attempted; worker remains held"
  fi
  if ! verify_worker_held; then
    echo "QFJ_PHASE15_ROLLBACK_WORKER_HOLD_FAILED" >&2
    hold_worker || true
    restore_runtime "$active" "$CURRENT_MANIFEST" || true
    die "rollback worker hold proof failed; current image restore attempted; manual hold verification required"
  fi
  mv "$CURRENT_MANIFEST" "$STATE_ROOT/swap.json"
  mv "$PREVIOUS_MANIFEST" "$CURRENT_MANIFEST"
  mv "$STATE_ROOT/swap.json" "$PREVIOUS_MANIFEST"
  write_state "$previous" "$CURRENT_MANIFEST" "$active" "$PREVIOUS_MANIFEST"
  echo "QFJ_PHASE15_ROLLED_BACK slot=$previous source=$(manifest_value "$CURRENT_MANIFEST" sha) worker=HELD knowledge=$WORKER_KNOWLEDGE_MODE"
}

restore_current_held(){
  hold_worker || die "cannot establish worker hold"
  verify_worker_held qf-jarvis-whatsapp-worker ALLOW_STOPPED || die "current worker hold is not visible; manual containment required"
  preflight_tunnel_route || die "tunnel route preflight failed; worker remains held"
  preflight_worker_knowledge_mode || die "worker config preflight failed; worker remains held"
  [[ -f "$CURRENT_MANIFEST" && -f "$STATE_FILE" ]] || die "current signed release unavailable"
  local active
  active="$(state_value activeSlot)"
  [[ -n "$active" ]] || die "current release state invalid"
  validate_manifest "$CURRENT_MANIFEST"
  preflight_worker_binding "$CURRENT_MANIFEST" || die "current config binding failed; restore matching config/seal before retrying; worker remains held"
  wait_os "$active" "$CURRENT_MANIFEST"
  ensure_coordination
  restore_runtime "$active" "$CURRENT_MANIFEST" || die "current image restore incomplete; worker remains held"
  echo "QFJ_PHASE15_CURRENT_RESTORED source=$(manifest_value "$CURRENT_MANIFEST" sha) worker=HELD knowledge=$WORKER_KNOWLEDGE_MODE"
}

case "$COMMAND" in
  stage) stage ;;
  promote|promote-held) promote ;;
  rollback|rollback-held) rollback ;;
  restore-current-held) restore_current_held ;;
  reconcile-bootstrap) reconcile_bootstrap ;;
  status) [[ -f "$STATE_FILE" ]] && cat "$STATE_FILE" || echo '{"protocol":"qf.release.state.v1","activeSlot":null}' ;;
  *) die "unsupported controller command" ;;
esac
