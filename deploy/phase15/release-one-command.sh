#!/usr/bin/env bash
# Owner/Claude operator only. Reuse already-active Riya owner-v1 knowledge.
# No scheduler, no CI deployment action, no automatic owner approval.
set -Eeuo pipefail
umask 077
BASE=/srv/qf-jarvis
STATE=/var/lib/qf-jarvis-phase15
CONFIG="$BASE/secrets/qf-jarvis-whatsapp-worker.json"
SEAL="$BASE/seals/openai-v1-production-seal.json"
CONTROL="$BASE/state/quickfurno-worker-control"
HOLD="$CONTROL/DISABLE_MODEL"
OBS="$BASE/state/observability/whatsapp-worker.json"
CONTROLLER=/usr/local/sbin/qfj-phase15-release
NETWORK=qf-jarvis-whatsapp-worker_worker
REVISION=knowledge.quickfurno.riya.owner.v1.20261207
CORPUS_SHA=f70e9d53ade433fe9e656dbb0377f19dcb809c8bed819812d7caa6152f03d4d9
IDENTITY=https://github.com/quickfurno-maker/qf-jarvis/.github/workflows/scale-container-supply-chain.yml@refs/heads/main
ISSUER=https://token.actions.githubusercontent.com
MUTATION_STARTED=0
DONE=0
STEP=0
RELEASE_VENDOR_MODE=TICKET_ONLY
ANISHA_POINTER_ATTEMPTED=0
COSIGN_MODE=UNSET
COSIGN_IMAGE=ghcr.io/sigstore/cosign/cosign:v3.0.6@sha256:de9c65609e6bde17e6b48de485ee788407c9502fa08b8f4459f595b21f56cd00
CANDIDATE_CONFIG_REL=worker-config/qf-jarvis-whatsapp-worker.json
CANDIDATE_SEAL_REL=model-seal/openai-v1-production-seal.json

die(){ printf 'QFJ_ONE_RELEASE_REFUSED step=%s %s\n' "$STEP" "$1" >&2; exit 1; }
log(){ printf 'QFJ_ONE_RELEASE_STEP %02d %s\n' "$STEP" "$1"; }
regular(){ [[ -f "$1" && ! -L "$1" ]]; }
sha(){ sha256sum -- "$1" | cut -d ' ' -f1; }
worker(){ docker inspect qf-jarvis-whatsapp-worker "$@"; }
require_hold(){
  regular "$HOLD" || die "worker hold missing"
  if [[ "$(worker --format '{{.State.Running}}')" == true ]]; then
    docker exec qf-jarvis-whatsapp-worker node -e 'const s=require("node:fs").lstatSync("/var/run/qfj-control/DISABLE_MODEL");if(!s.isFile()||s.isSymbolicLink())process.exit(1)' >/dev/null
  fi
}
stop_worker(){
  require_hold
  if [[ "$(worker --format '{{.State.Running}}')" == true ]]; then docker stop --time 120 qf-jarvis-whatsapp-worker >/dev/null; fi
  [[ "$(worker --format '{{.State.Running}}')" == false ]]
}
# Fixed JSON operations, using the host's existing Node binary. No dynamic code
# or expression from a release file is executed; failed checks exit nonzero.
release_json(){
  node -e '
const fs = require("node:fs");
const [op, path, ...args] = process.argv.slice(1);
const [a,b,c,d,e,f] = args;
const sha = x => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);
const head = x => typeof x === "string" && /^[0-9a-f]{40}$/.test(x);
const nonempty = x => typeof x === "string" && x.length > 0;
const roles = ["jarvis-gateway","jarvis-os","jarvis-worker"];
const lanes = x => Array.isArray(x) && JSON.stringify([...x].sort()) === "[\"ANISHA\",\"RIYA\"]";
const launchPosture = x => (x.anishaV2==null || x.anishaV2.enabled===false) &&
  (x.coreToolsV1==null || ((x.coreToolsV1.JARVIS_CORE_TOOLS_MODE??"OFF")==="OFF" &&
    Object.values(x.coreToolsV1.flags??{}).every(v=>v===false))) &&
  (x.decisionIntelligence==null || x.decisionIntelligence.mode==="DISABLED");
const check = x => { if (x !== true) throw new Error("check"); };
const out = x => { check(nonempty(x) && !/[\r\n]/.test(x)); process.stdout.write(x + "\n"); };
try {
  const j = JSON.parse(fs.readFileSync(path === "-" ? 0 : path,"utf8"));
  switch(op) {
    case "manifest":
      check(j.system==="JARVIS" && j.sourceSha===a && Array.isArray(j.images) &&
        j.images.length===3 && JSON.stringify(j.images.map(x=>x.role).sort())===JSON.stringify(roles) &&
        j.images.every(x=>x.sourceSha===a && typeof x.ref==="string" &&
          roles.includes(x.role) && new RegExp("^ghcr[.]io/quickfurno-maker/qf-"+x.role+"@sha256:[0-9a-f]{64}$").test(x.ref)) &&
        new Set(j.images.map(x=>x.ref)).size===3);
      break;
    case "gate":
      check(j.decision==="ACCEPT" && j.sourceHeadSha===a && j.gate===b && j.evidenceSha256===c &&
        nonempty(j.reviewRef) && typeof j.acceptedAt==="string" &&
        /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/.test(j.acceptedAt) &&
        args.slice(3).every(k=>j.checks?.[k]===true));
      break;
    case "bundle":
      check(typeof j.mediaType==="string" && j.mediaType.startsWith("application/vnd.dev.sigstore.bundle")); break;
    case "package":
      check(j.sourceHeadSha===a && sha(j.controllerChecksumsSha256)); break;
    case "closure": check(sha(j.controllerChecksumsSha256)); out(j.controllerChecksumsSha256); break;
    case "image": {
      const matches=j.images.filter(x=>x.role===a);check(matches.length===1);out(matches[0].ref);break;
    }
    case "images":
      check(Array.isArray(j.images) && j.images.length===3);
      for(const x of j.images)out(x.ref); break;
    case "anisha-package":
      check(Array.isArray(j.files) &&
        j.files.some(x=>x.path==="docs/operations/anisha-ai-seed.REVIEW_REQUIRED.json") &&
        j.files.some(x=>x.path==="deploy/phase15/anisha-release-evidence.mjs"));break;
    case "slot":check(j.activeSlot==="blue"||j.activeSlot==="green");out(j.activeSlot);break;
    case "source":check(head(j.sourceSha));out(j.sourceSha);break;
    case "baseline":
      check(j.revision===a && j.knowledge?.mode==="HYBRID" && j.knowledge.revision===b && lanes(j.agentLanes) &&
        j.openai?.sealFile==="/run/secrets/openai-v1-production-seal.json" && launchPosture(j) &&
        (j.vendorSupport==null || (typeof j.vendorSupport==="object" && !Array.isArray(j.vendorSupport) && (j.vendorSupport.mode??"TICKET_ONLY")==="TICKET_ONLY")));break;
    case "seal-source":check(j.sourceHeadSha===a);break;
    case "anisha-baseline":
      check(j.vendorSupport!=null && typeof j.vendorSupport==="object" && !Array.isArray(j.vendorSupport) && (j.vendorSupport.mode??"TICKET_ONLY")==="TICKET_ONLY" &&
        !Object.hasOwn(j.vendorSupport,"knowledge"));break;
    case "owner":
      check(j.schemaVersion===1 && j.decision==="ACCEPT" && j.ownerRef==="owner.quickfurno" &&
        j.sourceHeadSha===a && j.knowledgeRevision===b && j.corpusSha256===c && nonempty(j.reviewRef));break;
    case "vendor-revision":check(/^knowledge\.quickfurno\.anisha\.owner\.v1\.[0-9]{8}$/.test(j.revision));out(j.revision);break;
    case "vendor-pointer":out(j.vendorActiveRevisionAfter??"NONE");break;
    case "operator-config":
      check(j!==null && typeof j==="object" && !Array.isArray(j) && head(a));
      process.stdout.write(JSON.stringify({...j,sourceHeadSha:a},null,2)+"\n");break;
    case "riya-receipt":
      check(j.sourceHeadSha===a && j.databaseRole===d && j.result===e &&
        j.knowledgeRevision===b && j.corpusSha256===c && j.releaseState==="SEALED" &&
        j.activeRevisionBefore===b && j.activeRevisionAfter===b && j.documents===11 &&
        sha(j.schemaChecksum) && j.workerStarted===false &&
        (e!=="VERIFIED" || (j.chunks===11 && j.acceptedAt===f && j.acceptanceSha256===null &&
          j.embeddingModelRef==="text-embedding-3-small" && j.embeddingDimension===1536)));break;
    case "schema-checksum":check(sha(j.schemaChecksum));out(j.schemaChecksum);break;
    case "candidate":
      check(j.revision===a && j.knowledge?.mode==="HYBRID" && j.knowledge.revision===b && lanes(j.agentLanes) && launchPosture(j));break;
    case "capabilities":
      check(j.automaticWorkerActivation===false && Array.isArray(j.heldCommands) &&
        ["promote-held","rollback-held","restore-current-held"].every(x=>j.heldCommands.includes(x)));break;
    case "mounts":
      check(Array.isArray(j) && ["/var/run/qfj-control","/run/secrets/qf-jarvis-whatsapp-worker.json",
        "/run/secrets/openai-v1-production-seal.json"].every(p=>j.some(x=>x.Destination===p&&x.RW===false)) &&
        j.every(x=>typeof x.Destination==="string"&&!x.Destination.includes("knowledge-ingestor")));break;
    case "original-approval":
      check(j.decision==="ACCEPT" && j.ownerRef==="owner.quickfurno" && j.knowledgeRevision===a && j.corpusSha256===b);
      out(j.acceptedAt);break;
    default:throw new Error("operation");
  }
} catch { process.stderr.write("QFJ_RELEASE_JSON_REFUSED\n"); process.exitCode=1; }
' "$@"
}
verify_manifest(){
  local path="$1" expected="$2"
  release_json manifest "$path" "$expected"
}
# External facts cannot be generated by a local release program. Each review
# requires an actual evidence file and an explicit terminal confirmation.
wait_file(){
  local path="$1" title="$2"
  printf '%s\nCreate/review: %s\nType ACCEPT to continue: ' "$title" "$path" >&2
  local answer
  IFS= read -r answer || die "operator input closed"
  [[ "$answer" == ACCEPT ]] || die "operator declined or input closed"
  regular "$path" || die "required review file missing"
}
gate(){
  local name="$1" evidence="$2"; shift 2
  local file="$WORK/$name.json"
  wait_file "$file" "Required reviewed evidence: $name; evidence SHA256=$evidence"
  install -m 0400 "$file" "$AUDIT/$name.json"
  file="$AUDIT/$name.json"
  release_json gate "$file" "$SOURCE_SHA" "$name" "$evidence" "$@"
  node -e 'const j=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"));const t=Date.parse(j.acceptedAt);if(!Number.isFinite(t)||t>Date.now()||t<Number(process.argv[2]))process.exit(1)' "$file" "$STARTED_MS"
}
# Select native v3 only after checking its actual version; otherwise use an immutable
# public OCI index for v3.0.6. Never run a mutable tag or use v2 for verification.
cosign_run(){
  case "$COSIGN_MODE" in
    NATIVE) command cosign "$@";;
    CONTAINER)
      local -a mounts=(--mount "type=bind,src=$AUDIT/download,dst=/verified-input,readonly")
      # Existing registry authentication, if needed, is read-only. No application
      # secrets, Docker socket, host home directory or writable host mount.
      if [[ "$1" == verify || "$1" == verify-attestation ]]; then
        if [[ -e /root/.docker/config.json || -L /root/.docker/config.json ]]; then
          regular /root/.docker/config.json || die "unsafe registry configuration"
          mounts+=(--mount type=bind,src=/root/.docker/config.json,dst=/registry/config.json,readonly)
        fi
      fi
      docker run --rm --read-only --user 0:0 --cap-drop ALL --security-opt no-new-privileges:true \
        --tmpfs /tmp:rw,nosuid,nodev,noexec,size=128m --env HOME=/tmp --env XDG_CACHE_HOME=/tmp/cache \
        --env DOCKER_CONFIG=/registry --workdir /verified-input "${mounts[@]}" "$COSIGN_IMAGE" "$@"
      ;;
    *) die "cosign verifier not initialized";;
  esac
}
setup_cosign(){
  local version
  if command -v cosign >/dev/null 2>&1 &&
     version="$(command cosign version 2>&1)" &&
     grep -Eq '(^|[[:space:]])v3\.[0-9]+\.[0-9]+([[:space:]]|$)' <<< "$version"; then
    COSIGN_MODE=NATIVE
  else
    COSIGN_MODE=CONTAINER
    docker pull "$COSIGN_IMAGE" >/dev/null
    version="$(cosign_run version 2>&1)"
    grep -Eq '(^|[[:space:]])v3\.0\.6([[:space:]]|$)' <<< "$version" || die "pinned cosign version mismatch"
  fi
  printf '%s\n' "$COSIGN_MODE" > "$AUDIT/cosign-mode.txt"
  printf '%s\n' "$version" > "$AUDIT/cosign-version.txt"
  if [[ "$COSIGN_MODE" == CONTAINER ]]; then printf '%s\n' "$COSIGN_IMAGE" > "$AUDIT/cosign-image.txt"; fi
}
verify_packet(){
  local name
  mkdir -m 0700 "$AUDIT/download"
  for name in riya-release-package.tar.gz riya-release-package.sigstore.json riya-release-package.sha256; do
    regular "$DOWNLOADS/$name" || die "signed artifact missing"
    install -m 0400 "$DOWNLOADS/$name" "$AUDIT/download/$name"
  done
  setup_cosign
  (
    cd "$AUDIT/download"
    release_json bundle riya-release-package.sigstore.json
    cosign_run verify-blob --bundle riya-release-package.sigstore.json --certificate-identity "$IDENTITY" --certificate-oidc-issuer "$ISSUER" riya-release-package.tar.gz >/dev/null
    [[ "$(wc -l < riya-release-package.sha256)" -eq 1 ]]
    grep -Eq '^[0-9a-f]{64}  riya-release-package\.tar\.gz$' riya-release-package.sha256
    sha256sum -c riya-release-package.sha256 >/dev/null
    # The signed archive is verified before extraction; reject unsafe entry names.
    tar -tzf riya-release-package.tar.gz | awk 'BEGIN{ok=1} !/^riya-release-package(\/|$)/ || /(^|\/)\.\.(\/|$)/ {ok=0} END{exit !ok}'
    tar --no-same-owner --no-same-permissions -xzf riya-release-package.tar.gz
  )
  PACKAGE="$AUDIT/download/riya-release-package"
  [[ -d "$PACKAGE" && ! -L "$PACKAGE" ]]
  [[ -z "$(find "$PACKAGE" ! -type d ! -type f -print -quit)" ]]
  (cd "$PACKAGE" && sha256sum -c SHA256SUMS >/dev/null)
  [[ "$(cat "$PACKAGE/SOURCE_SHA")" == "$SOURCE_SHA" ]]
  [[ "$(sha "$SCRIPT_PATH")" == "$(sha "$PACKAGE/deploy/phase15/release-one-command.sh")" ]] || die "orchestrator does not match verified packet"
  release_json package "$PACKAGE/package-manifest.json" "$SOURCE_SHA"
  verify_manifest "$PACKAGE/phase15-release.json" "$SOURCE_SHA"
  CLOSURE_SHA="$(release_json closure "$PACKAGE/package-manifest.json")"
  [[ "$(sha "$PACKAGE/phase15-controller.sha256")" == "$CLOSURE_SHA" ]]
  WORKER_REF="$(release_json image "$PACKAGE/phase15-release.json" jarvis-worker)"
  # Only the signed public package is visible in the one-shot container.
  find "$PACKAGE" -type d -exec chmod 0755 {} +
  find "$PACKAGE" -type f -exec chmod 0644 {} +
  ANISHA_HELPER="$PACKAGE/deploy/phase15/anisha-release-evidence.mjs"
  regular "$ANISHA_HELPER" || die "signed release evidence helper missing"
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then
    ANISHA_SEED="$PACKAGE/docs/operations/anisha-ai-seed.REVIEW_REQUIRED.json"
    regular "$ANISHA_SEED" || die "AI-assisted source and signed seed not included"
    release_json anisha-package "$PACKAGE/package-manifest.json"
    ANISHA_SCHEMA_SHA="$(sha "$PACKAGE/packages/postgres-knowledge-index/src/vendor-migrations/0001_vendor_active_release.sql")"
  fi
}
verify_images(){
  local ref refs
  refs="$(release_json images "$PACKAGE/phase15-release.json")"
  while IFS= read -r ref; do
    cosign_run verify --certificate-identity "$IDENTITY" --certificate-oidc-issuer "$ISSUER" "$ref" >/dev/null
    cosign_run verify-attestation --type 'https://quickfurno.in/attestations/qf.release.phase15.v1' --certificate-identity "$IDENTITY" --certificate-oidc-issuer "$ISSUER" "$ref" >/dev/null
    cosign_run verify-attestation --type 'https://quickfurno.in/attestations/qfj.riya-release-package.v1' --certificate-identity "$IDENTITY" --certificate-oidc-issuer "$ISSUER" "$ref" >/dev/null
    docker pull "$ref" >/dev/null
    [[ "$(docker image inspect "$ref" --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}')" == "$SOURCE_SHA" ]]
  done <<< "$refs"
}
verify_runtime(){
  local manifest="$1" expected="$2" slot role name ref
  slot="$(release_json slot "$STATE/state.json")" || return 1
  for role in jarvis-os jarvis-gateway jarvis-worker; do
    case "$role" in
      jarvis-os) name="qf-jarvis-os-$slot";;
      jarvis-gateway) name=qf-jarvis-gateway;;
      jarvis-worker) name=qf-jarvis-whatsapp-worker;;
    esac
    ref="$(release_json image "$manifest" "$role")" || return 1
    [[ "$(docker inspect "$name" --format '{{.Config.Image}}')" == "$ref" ]] || return 1
    [[ "$(docker inspect "$name" --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}')" == "$expected" ]] || return 1
    [[ "$(docker inspect "$name" --format '{{.State.Running}}')" == true ]] || return 1
    if [[ "$role" != jarvis-worker ]]; then [[ "$(docker inspect "$name" --format '{{.State.Health.Status}}')" == healthy ]] || return 1; fi
  done
  docker logs qf-jarvis-whatsapp-worker 2>&1 | grep 'qfj-whatsapp-worker READY' >/dev/null
}
capture_baseline(){
  regular "$STATE/current-manifest.json"; regular "$STATE/state.json"; regular "$CONFIG"; regular "$SEAL"
  BASE_SHA="$(release_json source "$STATE/current-manifest.json")"
  [[ "$BASE_SHA" != "$SOURCE_SHA" ]]
  verify_manifest "$STATE/current-manifest.json" "$BASE_SHA"
  verify_runtime "$STATE/current-manifest.json" "$BASE_SHA"
  # This orchestrator deliberately refuses a different knowledge or AI mode.
  release_json baseline "$CONFIG" "$BASE_SHA" "$REVISION" || die "unsupported baseline: require existing Riya HYBRID, RIYA/ANISHA only, TICKET_ONLY or absent, and all new canary/tool/decision lanes off; do not downgrade an active vendor mode"
  release_json seal-source "$SEAL" "$BASE_SHA"
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then
    release_json anisha-baseline "$CONFIG"
    [[ "$(node "$PACKAGE/deploy/quickfurno-worker/vendor-support-key.mjs" check-binding)" == ON ]] || die "existing vendor support key separation not verified"
  fi
  local f
  for f in "$CONFIG" "$SEAL"; do
    [[ "$(stat -c '%u:%g' "$f")" == 10003:10002 ]]
    [[ "$(stat -c '%a' "$f")" == 400 || "$(stat -c '%a' "$f")" == 600 ]]
  done
  cp -a "$STATE/current-manifest.json" "$AUDIT/baseline-manifest.json"
  if regular "$STATE/previous-manifest.json"; then cp -a "$STATE/previous-manifest.json" "$AUDIT/baseline-previous-manifest.json"; fi
  cp -a "$STATE/state.json" "$AUDIT/baseline-state.json"
  cp -a "$CONFIG" "$AUDIT/baseline-config.json"
  cp -a "$SEAL" "$AUDIT/baseline-seal.json"
  local -a baseline_files=(baseline-manifest.json baseline-state.json baseline-config.json baseline-seal.json)
  if regular "$AUDIT/baseline-previous-manifest.json"; then baseline_files+=(baseline-previous-manifest.json); fi
  (cd "$AUDIT" && sha256sum "${baseline_files[@]}" > baseline.sha256)
  docker inspect qf-jarvis-whatsapp-worker --format '{{json .Mounts}}' > "$AUDIT/baseline-mounts.json"
  BASELINE_DIGEST="$(sha "$AUDIT/baseline.sha256")"
}
accept_owner(){
  # GitHub checks and the Core peer are independently reviewed facts; signed publication alone is not acceptance.
  gate release-ci-reviewed "$(sha "$PACKAGE/package-manifest.json")" signedPublicationPassed exactHeadCiGreen governedEvaluationGreen mandatoryRedTeamGreen corePeerCompatibilityReviewed noNewDefaultOnLanes
  install -o 10003 -g 10002 -m 0600 "$PACKAGE/owner-acceptance.REVIEW_REQUIRED.json" "$WORK/owner-acceptance.REVIEW_REQUIRED.json"
  wait_file "$WORK/owner-acceptance.json" 'Keshav must actually accept the signed source and corpus; do not modify the worksheet to simulate approval.'
  release_json owner "$WORK/owner-acceptance.json" "$SOURCE_SHA" "$REVISION" "$CORPUS_SHA"
  node -e 'const j=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"));const t=Date.parse(j.acceptedAt);if(!Number.isFinite(t)||new Date(t).toISOString()!==j.acceptedAt||t>Date.now()||t<Number(process.argv[2]))process.exit(1)' "$WORK/owner-acceptance.json" "$STARTED_MS"
  chown 10003:10002 "$WORK/owner-acceptance.json"
  chmod 0400 "$WORK/owner-acceptance.json"
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then accept_anisha_owner; fi
}
accept_anisha_owner(){
  node "$ANISHA_HELPER" worksheet "$ANISHA_SEED" "$SOURCE_SHA" "$AUDIT/anisha-owner-acceptance.REVIEW_REQUIRED.json"
  install -o 10003 -g 10002 -m 0400 "$ANISHA_SEED" "$WORK/anisha-records.json"
  install -o 10003 -g 10002 -m 0600 "$AUDIT/anisha-owner-acceptance.REVIEW_REQUIRED.json" "$WORK/anisha-owner-acceptance.REVIEW_REQUIRED.json"
  wait_file "$WORK/anisha-owner-acceptance.json" 'Review the exact signed separate Anisha corpus and choose a fresh immutable vendor revision. Genuine owner acceptance required.'
  install -m 0400 "$WORK/anisha-owner-acceptance.json" "$AUDIT/anisha-owner-acceptance.json"
  node "$ANISHA_HELPER" accept "$ANISHA_SEED" "$AUDIT/anisha-owner-acceptance.json" "$SOURCE_SHA" "$STARTED_MS" "$AUDIT/anisha-plan.json"
  ANISHA_REVISION="$(release_json vendor-revision "$AUDIT/anisha-plan.json")"
  install -o 10003 -g 10002 -m 0400 "$AUDIT/anisha-owner-acceptance.json" "$WORK/anisha-owner-acceptance.json"
}
recheck_baseline(){
  (cd "$AUDIT" && sha256sum -c baseline.sha256 >/dev/null) || return 1
  local live backup
  for live in "$STATE/current-manifest.json" "$STATE/state.json" "$CONFIG" "$SEAL"; do
    case "$live" in
      "$STATE/current-manifest.json") backup=baseline-manifest.json ;;
      "$STATE/state.json") backup=baseline-state.json ;;
      "$CONFIG") backup=baseline-config.json ;;
      "$SEAL") backup=baseline-seal.json ;;
      *) return 1 ;;
    esac
    regular "$live" && [[ "$(sha "$live")" == "$(sha "$AUDIT/$backup")" ]] || return 1
  done
  if regular "$AUDIT/baseline-previous-manifest.json"; then
    regular "$STATE/previous-manifest.json" && [[ "$(sha "$STATE/previous-manifest.json")" == "$(sha "$AUDIT/baseline-previous-manifest.json")" ]] || return 1
  else
    [[ ! -e "$STATE/previous-manifest.json" && ! -L "$STATE/previous-manifest.json" ]] || return 1
  fi
  verify_runtime "$AUDIT/baseline-manifest.json" "$BASE_SHA"
}
hold_worker(){
  local -a checks=(admissionPaused inFlightReconciled outboxReconciled exclusiveOperator spoolSchemaCompatible)
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then checks+=(anishaAdmissionPaused anishaVendorKeyBindingVerified); fi
  gate core-held "$BASELINE_DIGEST" "${checks[@]}"
  recheck_baseline || die "baseline drift after review; no hold or runtime mutation attempted"
  # Rollback responsibility begins before creating or changing the hold.
  MUTATION_STARTED=1
  bash "$PACKAGE/deploy/quickfurno-worker/disable.sh" >/dev/null
  stop_worker
}
qfj_tool(){
  local network="$1"; shift
  docker run --rm --read-only --network "$network" --user 10003:10002 --security-opt no-new-privileges --cap-drop ALL \
    --mount "type=bind,src=$PACKAGE,dst=/release,readonly" \
    --mount "type=bind,src=$WORK,dst=/work" \
    --mount "type=bind,src=$CONTROL,dst=/control,readonly" \
    --mount "type=bind,src=$BASE/secrets/postgres-ca.pem,dst=/run/secrets/postgres-ca.pem,readonly" \
    --entrypoint node "$@"
}
knowledge_cli(){
  local role="$1";shift
  qfj_tool "$NETWORK" --mount "type=bind,src=$WORK/$role.json,dst=/run/secrets/knowledge-operator.json,readonly" \
    --mount "type=bind,src=$BASE/secrets/embedding-production.key,dst=/run/secrets/embedding-production.key,readonly" \
    "$WORKER_REF" apps/api/dist/bin/run-riya-knowledge.js "$@" --config /run/secrets/knowledge-operator.json --head-sha "$SOURCE_SHA"
}
anisha_knowledge_cli(){
  local role="$1";shift
  qfj_tool "$NETWORK" --mount "type=bind,src=$WORK/$role.json,dst=/run/secrets/knowledge-operator.json,readonly" \
    --mount "type=bind,src=$BASE/secrets/embedding-production.key,dst=/run/secrets/embedding-production.key,readonly" \
    "$WORKER_REF" apps/api/dist/bin/run-anisha-knowledge.js "$@" --config /run/secrets/knowledge-operator.json --head-sha "$SOURCE_SHA" >/dev/null
}
vendor_receipt(){
  local dir="$1" role="$2" command="$3" prior="$4" after="$5" plan=NONE
  [[ "$command" == preflight ]] || plan="$AUDIT/anisha-plan.json"
  local db_role=qf_jarvis_runtime
  [[ "$role" != ingestor ]] || db_role=qf_jarvis_knowledge_ingestor
  node "$ANISHA_HELPER" receipt "$WORK/$dir/anisha-knowledge-$command.json" "$SOURCE_SHA" "$db_role" "$command" "$prior" "$after" "$ANISHA_SCHEMA_SHA" "$plan"
}
anisha_preflight(){
  require_hold
  anisha_knowledge_cli ingestor preflight --output-dir /work/anisha-preflight-ingestor
  anisha_knowledge_cli runtime preflight --output-dir /work/anisha-preflight-runtime
  ANISHA_PRIOR="$(release_json vendor-pointer "$WORK/anisha-preflight-ingestor/anisha-knowledge-preflight.json")"
  vendor_receipt anisha-preflight-ingestor ingestor preflight "$ANISHA_PRIOR" "$ANISHA_PRIOR"
  vendor_receipt anisha-preflight-runtime runtime preflight "$ANISHA_PRIOR" "$ANISHA_PRIOR"
  [[ "$ANISHA_PRIOR" != "$ANISHA_REVISION" ]] || die "Anisha new release must not rewrite active revision"
  printf '%s\n' "$ANISHA_PRIOR" > "$AUDIT/anisha-prior-pointer.txt"
}
anisha_verified_read(){
  local role="$1" dir="$2" expected="$3"
  require_hold
  anisha_knowledge_cli "$role" verify --corpus-file /work/anisha-records.json \
    --acceptance-file /work/anisha-owner-acceptance.json --output-dir "/work/$dir"
  vendor_receipt "$dir" "$role" verify "$expected" "$expected"
}
publish_anisha_knowledge(){
  require_hold
  local evidence
  (cd "$WORK" && sha256sum anisha-records.json anisha-owner-acceptance.json anisha-preflight-ingestor/anisha-knowledge-preflight.json anisha-preflight-runtime/anisha-knowledge-preflight.json) > "$AUDIT/anisha-publication.sha256"
  evidence="$(sha "$AUDIT/anisha-publication.sha256")"
  gate anisha-publication-approved "$evidence" ownerKnowledgeAccepted separateVendorReleaseApproved vendorMigrationVerified priorPointerReviewed noRiyaPointerChange
  (cd "$WORK" && sha256sum -c "$AUDIT/anisha-publication.sha256" >/dev/null)
  require_hold
  anisha_knowledge_cli ingestor publish --corpus-file /work/anisha-records.json --acceptance-file /work/anisha-owner-acceptance.json \
    --hold-file /control/DISABLE_MODEL --output-dir /work/anisha-publish
  vendor_receipt anisha-publish ingestor publish "$ANISHA_PRIOR" "$ANISHA_PRIOR"
  anisha_verified_read ingestor anisha-verify-ingestor "$ANISHA_PRIOR"
  anisha_verified_read runtime anisha-verify-runtime "$ANISHA_PRIOR"
  anisha_knowledge_cli runtime evaluate --corpus-file /work/anisha-records.json --acceptance-file /work/anisha-owner-acceptance.json --output-dir /work/anisha-faq-evaluate
  vendor_receipt anisha-faq-evaluate runtime evaluate "$ANISHA_PRIOR" "$ANISHA_PRIOR"
  node "$ANISHA_HELPER" extract "$WORK/anisha-faq-evaluate/anisha-knowledge-evaluate.json" "$AUDIT/anisha-faq-evaluation.json"
  node "$ANISHA_HELPER" knowledge-review "$AUDIT/anisha-plan.json" "$AUDIT/anisha-faq-evaluation.json" "$AUDIT/anisha-knowledge-review.REVIEW_REQUIRED.json"
  install -o 10003 -g 10002 -m 0400 "$AUDIT/anisha-faq-evaluation.json" "$WORK/anisha-faq-evaluation.json"
  install -o 10003 -g 10002 -m 0600 "$AUDIT/anisha-knowledge-review.REVIEW_REQUIRED.json" "$WORK/anisha-knowledge-review.REVIEW_REQUIRED.json"
  wait_file "$WORK/anisha-knowledge-review.json" 'Independently review all twenty vendor knowledge answers and complete the genuine source-bound FAQ review.'
  install -m 0400 "$WORK/anisha-knowledge-review.json" "$AUDIT/anisha-knowledge-review.json"
  install -o 10003 -g 10002 -m 0400 "$AUDIT/anisha-knowledge-review.json" "$WORK/anisha-knowledge-review.json"
  require_hold
  anisha_knowledge_cli runtime seal --corpus-file /work/anisha-records.json --acceptance-file /work/anisha-owner-acceptance.json \
    --evaluation-file /work/anisha-faq-evaluation.json --review-file /work/anisha-knowledge-review.json --output-dir /work/anisha-faq-seal
  vendor_receipt anisha-faq-seal runtime seal "$ANISHA_PRIOR" "$ANISHA_PRIOR"
  node "$ANISHA_HELPER" extract "$WORK/anisha-faq-seal/anisha-knowledge-seal.json" "$AUDIT/anisha-faq-seal.json"
  node "$ANISHA_HELPER" pin "$AUDIT/anisha-plan.json" "$AUDIT/anisha-faq-evaluation.json" "$AUDIT/anisha-knowledge-review.json" "$AUDIT/anisha-faq-seal.json" "$AUDIT/anisha-knowledge-pin.json"
  install -o 10003 -g 10002 -m 0400 "$AUDIT/anisha-faq-seal.json" "$WORK/anisha-faq-seal.json"
  install -o 10003 -g 10002 -m 0400 "$AUDIT/anisha-knowledge-pin.json" "$WORK/anisha-knowledge-pin.json"
}
prepare_operator_configs(){
  local role src
  for role in ingestor runtime; do
    src="$BASE/secrets/riya-knowledge-$role.json"
    regular "$src"
    release_json operator-config "$src" "$SOURCE_SHA" > "$AUDIT/$role.json"
    install -o 10003 -g 10002 -m 0400 "$AUDIT/$role.json" "$WORK/$role.json"
  done
}
check_knowledge_receipt(){
  local file="$1" role="$2" expected="$3"
  release_json riya-receipt "$file" "$SOURCE_SHA" "$REVISION" "$CORPUS_SHA" "$role" "$expected" "$ORIGINAL_APPROVAL"
}
preflight_roles(){
  require_hold
  prepare_operator_configs
  knowledge_cli ingestor preflight --output-dir /work/preflight-ingestor
  knowledge_cli runtime preflight --output-dir /work/preflight-runtime
  check_knowledge_receipt "$WORK/preflight-ingestor/riya-knowledge-preflight.json" qf_jarvis_knowledge_ingestor PREFLIGHT_OK
  check_knowledge_receipt "$WORK/preflight-runtime/riya-knowledge-preflight.json" qf_jarvis_runtime PREFLIGHT_OK
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then anisha_preflight; fi
}
verify_knowledge(){
  require_hold
  local role
  for role in ingestor runtime; do
    knowledge_cli "$role" verify --corpus-file /release/docs/operations/riya-owner-knowledge-v1.json --output-dir "/work/verify-$role"
  done
  check_knowledge_receipt "$WORK/verify-ingestor/riya-knowledge-verify.json" qf_jarvis_knowledge_ingestor VERIFIED
  check_knowledge_receipt "$WORK/verify-runtime/riya-knowledge-verify.json" qf_jarvis_runtime VERIFIED
  local checksum f
  checksum="$(release_json schema-checksum "$WORK/preflight-ingestor/riya-knowledge-preflight.json")"
  for f in "$WORK/preflight-runtime/riya-knowledge-preflight.json" "$WORK/verify-ingestor/riya-knowledge-verify.json" "$WORK/verify-runtime/riya-knowledge-verify.json"; do
    [[ "$(release_json schema-checksum "$f")" == "$checksum" ]]
  done
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then publish_anisha_knowledge; fi
}
evaluate_model(){
  require_hold
  qfj_tool "$NETWORK" --mount "type=bind,src=$BASE/secrets/openai-production.key,dst=/run/secrets/openai-production.key,readonly" \
    "$WORKER_REF" apps/api/dist/bin/run-riya-model-evaluate.js --run-live-evaluation --head-sha "$SOURCE_SHA" \
    --corpus-file /release/docs/operations/riya-owner-knowledge-v1.json --acceptance-file /work/owner-acceptance.json \
    --credential-file /run/secrets/openai-production.key --output-dir /work/model-evaluation
}
review_model(){
  wait_file "$WORK/model-review.json" 'Review all actual model outputs and complete the genuine Riya review worksheet (no fabricated decisions).'
  chown 10003:10002 "$WORK/model-review.json"; chmod 0400 "$WORK/model-review.json"
}
seal_model(){
  require_hold
  qfj_tool none "$WORKER_REF" apps/api/dist/bin/run-riya-model-seal.js --head-sha "$SOURCE_SHA" \
    --corpus-file /release/docs/operations/riya-owner-knowledge-v1.json --acceptance-file /work/owner-acceptance.json \
    --evaluation-file /work/model-evaluation/riya-model-evaluation.json --review-file /work/model-review.json --output-dir /work/model-seal
  sha "$WORK/model-seal/openai-v1-production-seal.json" > "$AUDIT/model-seal-file.sha256"
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then seal_anisha_model; fi
}
seal_anisha_model(){
  require_hold
  qfj_tool "$NETWORK" --mount "type=bind,src=$BASE/secrets/openai-production.key,dst=/run/secrets/openai-production.key,readonly" \
    "$WORKER_REF" apps/api/dist/bin/run-riya-model-evaluate.js --anisha-support evaluate --run-live-evaluation \
    --head-sha "$SOURCE_SHA" --base-seal /work/model-seal/openai-v1-production-seal.json \
    --knowledge-pin /work/anisha-knowledge-pin.json --corpus-file /work/anisha-records.json \
    --acceptance-file /work/anisha-owner-acceptance.json --credential-file /run/secrets/openai-production.key --output-dir /work/anisha-ai-eval
  wait_file "$WORK/anisha-model-review.json" 'Independently review every actual Luna and Sol Anisha support result. Genuine owner model/data-controls approval is required.'
  install -m 0400 "$WORK/anisha-model-review.json" "$AUDIT/anisha-model-review.json"
  install -o 10003 -g 10002 -m 0400 "$AUDIT/anisha-model-review.json" "$WORK/anisha-model-review.json"
  require_hold
  qfj_tool none "$WORKER_REF" apps/api/dist/bin/run-riya-model-evaluate.js --anisha-support seal \
    --head-sha "$SOURCE_SHA" --base-seal /work/model-seal/openai-v1-production-seal.json \
    --knowledge-pin /work/anisha-knowledge-pin.json --corpus-file /work/anisha-records.json \
    --acceptance-file /work/anisha-owner-acceptance.json --evaluation-file /work/anisha-ai-eval/anisha-support-evaluation.json \
    --review-file /work/anisha-model-review.json --output-dir /work/anisha-ai-sealed
  CANDIDATE_SEAL_REL=anisha-ai-sealed/openai-v1-production-seal.json
  sha "$WORK/$CANDIDATE_SEAL_REL" > "$AUDIT/anisha-model-seal-file.sha256"
}
candidate_config(){
  require_hold
  # Check baseline unchanged since capture. This is a read-only candidate.
  [[ "$(sha "$CONFIG")" == "$(sha "$AUDIT/baseline-config.json")" ]]
  [[ "$(sha "$SEAL")" == "$(sha "$AUDIT/baseline-seal.json")" ]]
  qfj_tool none --mount "type=bind,src=$CONFIG,dst=/run/secrets/base-worker.json,readonly" "$WORKER_REF" apps/api/dist/bin/run-riya-worker-config.js \
    --head-sha "$SOURCE_SHA" --base-config /run/secrets/base-worker.json --corpus-file /release/docs/operations/riya-owner-knowledge-v1.json \
    --acceptance-file /work/owner-acceptance.json --model-seal-file "/work/$CANDIDATE_SEAL_REL" --output-dir /work/worker-config
  local pin=NONE
  local -a extra=() checks=(candidateConfigReviewed matchingSealReviewed)
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then
    CANDIDATE_CONFIG_REL=worker-config/qf-jarvis-whatsapp-worker.ai.json
    pin="$WORK/anisha-knowledge-pin.json"
    node "$ANISHA_HELPER" patch "$WORK/worker-config/qf-jarvis-whatsapp-worker.json" "$pin" "$AUDIT/anisha-worker-candidate.json"
    install -o 10003 -g 10002 -m 0400 "$AUDIT/anisha-worker-candidate.json" "$WORK/$CANDIDATE_CONFIG_REL"
    extra+=("$CANDIDATE_CONFIG_REL" anisha-records.json anisha-owner-acceptance.json anisha-faq-evaluation.json anisha-knowledge-review.json anisha-faq-seal.json anisha-knowledge-pin.json anisha-ai-eval/anisha-support-evaluation.json anisha-model-review.json model-seal/openai-v1-production-seal.json)
    checks+=(anishaModeAndPinReviewed anishaModelSealReviewed)
  fi
  local candidate="$WORK/$CANDIDATE_CONFIG_REL"
  release_json candidate "$candidate" "$SOURCE_SHA" "$REVISION"
  node "$ANISHA_HELPER" diff "$CONFIG" "$candidate" "$RELEASE_VENDOR_MODE" "$pin"
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then verify_ai_candidate; fi
  (cd "$WORK" && sha256sum worker-config/qf-jarvis-whatsapp-worker.json worker-config/riya-worker-config-receipt.json "$CANDIDATE_SEAL_REL" "${extra[@]}") > "$AUDIT/candidate.sha256"
  CANDIDATE_DIGEST="$(sha "$AUDIT/candidate.sha256")"
  gate config-reviewed "$CANDIDATE_DIGEST" "${checks[@]}"
}
verify_ai_candidate(){
  require_hold
  # Re-use the exact signed image's parser and both seal gates. This candidate
  # check has no live effects, network, credential resolver or secret writes.
  qfj_tool none "$WORKER_REF" --input-type=module -e '
    import {readFileSync} from "node:fs";
    try {
      const [c,s,p,h,r]=process.argv.slice(1);
      const read=p=>JSON.parse(readFileSync(p,"utf8"));
      const config=read(c),seal=read(s),pin=read(p);
      const {validateQuickFurnoWhatsAppProductionWorkerConfigInput:validate}=await import("./apps/api/dist/quickfurno-whatsapp/production-worker-config.js");
      const {bindOpenAIV1SealForProduction:bind}=await import("./apps/api/dist/quickfurno-whatsapp/openai-production-seal-binding.js");
      const {hasAnishaSupportSeal:has}=await import("./apps/api/dist/anisha-release/ai-support-evaluation.js");
      validate(config);
      const result=bind(seal,h,r);
      if(!result.ok||config.vendorSupport?.mode!=="AI_ASSISTED"||
         JSON.stringify(config.vendorSupport.knowledge)!==JSON.stringify(pin)||
         !has(seal,h,pin,new Date().toISOString(),{
           modelByTier:{LUNA:result.binding.LUNA.release.modelId,SOL:result.binding.SOL.release.modelId},
           dataControlsRef:seal.providerDataControlsRef
         }))throw new Error();
    } catch {process.stderr.write("QFJ_ANISHA_CANDIDATE_REFUSED\n");process.exitCode=1;}
  ' "/work/$CANDIDATE_CONFIG_REL" "/work/$CANDIDATE_SEAL_REL" /work/anisha-knowledge-pin.json "$SOURCE_SHA" "$REVISION"
}
activate_anisha_knowledge(){
  require_hold
  gate anisha-knowledge-activation-approved "$CANDIDATE_DIGEST" ownerVendorPointerAuthorized reviewedVendorKnowledge exactPriorPointer separateRiyaUnchanged
  (cd "$WORK" && sha256sum -c "$AUDIT/candidate.sha256" >/dev/null)
  require_hold
  ANISHA_POINTER_ATTEMPTED=1
  anisha_knowledge_cli ingestor activate --corpus-file /work/anisha-records.json --acceptance-file /work/anisha-owner-acceptance.json \
    --hold-file /control/DISABLE_MODEL --evaluation-file /work/anisha-faq-evaluation.json --review-file /work/anisha-knowledge-review.json \
    --seal-file /work/anisha-faq-seal.json --expected-prior "$ANISHA_PRIOR" --output-dir /work/anisha-activate
  vendor_receipt anisha-activate ingestor activate "$ANISHA_PRIOR" "$ANISHA_REVISION"
  verify_active_anisha after-activation
}
verify_active_anisha(){
  local tag="$1"
  anisha_verified_read ingestor "anisha-active-$tag-ingestor" "$ANISHA_REVISION"
  anisha_verified_read runtime "anisha-active-$tag-runtime" "$ANISHA_REVISION"
}

install_candidate(){
  stop_worker
  (cd "$WORK" && sha256sum -c "$AUDIT/candidate.sha256" >/dev/null)
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then activate_anisha_knowledge; fi
  [[ ! -e "$CONFIG.next" && ! -L "$CONFIG.next" && ! -e "$SEAL.next" && ! -L "$SEAL.next" ]]
  install -o 10003 -g 10002 -m 0400 "$WORK/$CANDIDATE_CONFIG_REL" "$CONFIG.next"
  install -o 10003 -g 10002 -m 0400 "$WORK/$CANDIDATE_SEAL_REL" "$SEAL.next"
  mv -- "$CONFIG.next" "$CONFIG"; mv -- "$SEAL.next" "$SEAL"
  bash "$PACKAGE/deploy/phase15/install-held-controller.sh" "$SOURCE_SHA" "$CLOSURE_SHA"
  "$CONTROLLER" capabilities | release_json capabilities -
}
promote_held(){
  require_hold
  "$CONTROLLER" stage "$PACKAGE/phase15-release.json"
  "$CONTROLLER" promote-held HYBRID
  "$CONTROLLER" status > "$AUDIT/promoted-status.json"
}
observation(){
  local expected="$1" since="$2"
  node - "$OBS" "$SOURCE_SHA" "$REVISION" "$expected" "$since" <<'NODE'
const fs=require("node:fs");
const [p,sha,rev,state,since]=process.argv.slice(2);
try{
 const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.size>262144)process.exit(1);
 const j=JSON.parse(fs.readFileSync(p,"utf8"));
 const t=Date.parse(j.emittedAt);
 if(j.protocol!=="qfj.quickfurno-worker-observation.v3"||j.revision!==sha||j.state!==state||j.knowledge?.mode!=="HYBRID"||j.knowledge?.revision!==rev||j.knowledge?.embeddingModelRef!=="text-embedding-3-small"||
    !Number.isFinite(t)||t<Number(since)||t>Date.now()+1000||Date.now()-t>30000)process.exit(1);
 // Runtime config and full knowledge verification were checked independently.
 process.stdout.write(String(t));
}catch{process.exit(1);}
NODE
}
verify_held(){
  require_hold
  verify_runtime "$PACKAGE/phase15-release.json" "$SOURCE_SHA"
  [[ "$(sha "$CONFIG")" == "$(sha "$WORK/$CANDIDATE_CONFIG_REL")" ]]
  [[ "$(sha "$SEAL")" == "$(sha "$WORK/$CANDIDATE_SEAL_REL")" ]]
  worker --format '{{json .Mounts}}' | release_json mounts -
  observation DISABLED "$STARTED_MS" >/dev/null
  local -a checks=(heldImagesVerified exactKnowledgeVerified intendedMountsVerified aosFresh agniBridgeReviewed noUnexpectedProviderOrSenderActivity coreTestRecipientScope)
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then
    verify_active_anisha held-promotion
    verify_ai_candidate
    checks+=(anishaKnowledgeActiveVerified anishaSealVerified anishaTestRecipientsOnly anishaDedicatedSignerVerified)
  fi
  gate held-accepted "$CANDIDATE_DIGEST" "${checks[@]}"
}
activate_and_accept(){
  local activated started first second id restarts
  require_hold
  local -a approval_checks=(ownerActivationAuthorized coreMatchingHeld coreTestRecipientScope)
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then approval_checks+=(anishaScopedTestAuthorized anishaCoreLaneControlVerified); fi
  gate activation-approved "$CANDIDATE_DIGEST" "${approval_checks[@]}"
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then
    verify_active_anisha before-worker-activation
    verify_ai_candidate
  fi
  (cd "$WORK" && sha256sum -c "$AUDIT/candidate.sha256" >/dev/null)
  started="$(date +%s%3N)"
  id="$(worker --format '{{.Id}}')"; restarts="$(worker --format '{{.RestartCount}}')"
  bash "$BASE/release-control/deploy/quickfurno-worker/activate.sh" "$SOURCE_SHA"
  [[ ! -e "$HOLD" ]]
  activated="$(date +%s%3N)"
  first=""
  for _ in $(seq 1 30); do first="$(observation HEALTHY "$activated" || true)"; [[ -n "$first" ]] && break; sleep 2; done
  [[ -n "$first" && "$activated" -ge "$started" ]]
  sleep 20
  second="$(observation HEALTHY "$activated")"
  [[ "$second" -gt "$first" && "$(worker --format '{{.Id}}')" == "$id" && "$(worker --format '{{.RestartCount}}')" == "$restarts" ]]
  verify_runtime "$PACKAGE/phase15-release.json" "$SOURCE_SHA"
  if docker logs --since "$((started/1000))" qf-jarvis-whatsapp-worker 2>&1 | grep 'qfj-whatsapp-worker REFUSED' >/dev/null; then die "worker refusal after activation"; fi
  local -a live_checks=(tenRiyaRunsPassed faqGrounded consentSummaryCorrect replayIdempotency providerCoreAcknowledged testRecipientsOnly noAarohi noUnintendedAssignment agniBridgeReviewed riyaLive01GreetingPassed riyaLive02HindiDiscoveryPassed riyaLive03SmallTalkPassed riyaLive04NoMenuLoopPassed coreRiyaFreeTextRouteVerified riyaFirstContactTextOnlyVerified)
  if [[ "$RELEASE_VENDOR_MODE" == AI_ASSISTED ]]; then live_checks+=(anishaActualModelPathVerified anishaSignedReadsVerified anishaVendorIsolationVerified anishaInvoiceGrounded anishaTicketHandoverVerified anishaFailureFallbackVerified anishaTestRecipientsOnly); fi
  gate live-accepted "$CANDIDATE_DIGEST" "${live_checks[@]}"
  observation HEALTHY "$activated" >/dev/null
  [[ "$(worker --format '{{.Id}}')" == "$id" && "$(worker --format '{{.RestartCount}}')" == "$restarts" ]]
}
rollback(){
  # Keep hold; never automatically reactivate baseline or mutate knowledge pointers.
  set +e
  printf 'QFJ_ONE_RELEASE_RECOVERY baseline=%s\n' "$BASE_SHA" >&2
  bash "$PACKAGE/deploy/quickfurno-worker/disable.sh" >/dev/null 2>&1 || return 1
  regular "$HOLD" || return 1
  if [[ "$(worker --format '{{.State.Running}}')" == true ]]; then docker stop --time 120 qf-jarvis-whatsapp-worker >/dev/null || return 1; fi
  (cd "$AUDIT" && sha256sum -c baseline.sha256 >/dev/null) || return 1
  [[ ! -e "$CONFIG.rollback" && ! -L "$CONFIG.rollback" && ! -e "$SEAL.rollback" && ! -L "$SEAL.rollback" ]] || return 1
  cp -a "$AUDIT/baseline-config.json" "$CONFIG.rollback" || return 1
  cp -a "$AUDIT/baseline-seal.json" "$SEAL.rollback" || return 1
  mv -- "$CONFIG.rollback" "$CONFIG" && mv -- "$SEAL.rollback" "$SEAL" || return 1
  local current
  current="$(release_json source "$STATE/current-manifest.json")" || return 1
  if [[ "$current" == "$SOURCE_SHA" ]]; then
    "$CONTROLLER" rollback-held HYBRID || return 1
  elif [[ "$current" == "$BASE_SHA" ]]; then
    "$CONTROLLER" restore-current-held HYBRID || return 1
  else return 1
  fi
  verify_runtime "$AUDIT/baseline-manifest.json" "$BASE_SHA" || return 1
  regular "$HOLD" || return 1
  [[ "$(sha "$CONFIG")" == "$(sha "$AUDIT/baseline-config.json")" && "$(sha "$SEAL")" == "$(sha "$AUDIT/baseline-seal.json")" ]] || return 1
  if [[ "$ANISHA_POINTER_ATTEMPTED" == 1 ]]; then
    # Existing ingestor role cannot DELETE a pointer. Baseline TICKET_ONLY never
    # consumes vendor knowledge. Retain immutable publication evidence, verify
    # the real pointer is either the prior or newly reviewed revision, and leave held.
    anisha_knowledge_cli runtime preflight --output-dir /work/anisha-recovery-pointer || return 1
    local actual_prior
    actual_prior="$(release_json vendor-pointer "$WORK/anisha-recovery-pointer/anisha-knowledge-preflight.json")" || return 1
    [[ "$actual_prior" == "$ANISHA_PRIOR" || "$actual_prior" == "$ANISHA_REVISION" ]] || return 1
    vendor_receipt anisha-recovery-pointer runtime preflight "$actual_prior" "$actual_prior" || return 1
    printf '%s\n' "$actual_prior" > "$AUDIT/anisha-recovery-pointer.txt" || return 1
    printf 'QFJ_ANISHA_VENDOR_POINTER_RETAINED_INACTIVE_FOR_TICKET_ONLY\n' >&2
  fi
  printf 'QFJ_ONE_RELEASE_RECOVERED_HELD\n' >&2
}
on_exit(){
  local rc=$?
  trap - EXIT
  if [[ "$DONE" != 1 && "$MUTATION_STARTED" == 1 ]]; then
    if ! rollback; then printf 'QFJ_ONE_RELEASE_RECOVERY_INCOMPLETE: maintain hold, operator reconciliation required\n' >&2; fi
    exit 1
  fi
  exit "$rc"
}
run_release(){
  trap on_exit EXIT
  trap 'exit 130' INT TERM
  local step
  for step in verify_packet verify_images capture_baseline accept_owner hold_worker preflight_roles verify_knowledge evaluate_model review_model seal_model candidate_config install_candidate promote_held verify_held activate_and_accept; do
    STEP=$((STEP+1))
    log "$step"
    "$step"
  done
  DONE=1
  printf 'QFJ_ONE_RELEASE_ACCEPTED source=%s\n' "$SOURCE_SHA"
}
parse_release_args(){
  [[ ( "$#" -eq 4 || "$#" -eq 5 ) && "$1" == --execute-reviewed-release && "$2" =~ ^[0-9a-f]{40}$ && "$3" == /* && "$4" == /* ]] || die 'usage: release-one-command.sh --execute-reviewed-release <exact-main-sha> <download-dir> <original-riya-acceptance-file> [--anisha-ai-assisted]'
  RELEASE_VENDOR_MODE=TICKET_ONLY
  if [[ "$#" -eq 5 ]]; then
    [[ "$5" == --anisha-ai-assisted ]] || die "unsupported release option"
    RELEASE_VENDOR_MODE=AI_ASSISTED
  fi
}
main(){
  parse_release_args "$@"
  [[ "$(id -u)" == 0 && -t 0 ]] || die "root and interactive operator required"
  for p in "$BASE" "$BASE/secrets" "$BASE/seals" "$CONTROL" "$STATE"; do [[ -d "$p" && ! -L "$p" ]] || die "unsafe host directory"; done
  for c in bash docker node sha256sum tar awk flock stat realpath; do command -v "$c" >/dev/null || die "required command unavailable"; done
  SCRIPT_PATH="$(realpath "$0")"
  SOURCE_SHA="$2"; DOWNLOADS="$3"; regular "$4"
  ORIGINAL_APPROVAL="$(release_json original-approval "$4" "$REVISION" "$CORPUS_SHA")"
  [[ "$ORIGINAL_APPROVAL" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T ]]
  [[ -d "$BASE/certification" && ! -L "$BASE/certification" ]]
  exec 8>"$BASE/certification/one-command-release.lock"; flock -n 8 || die "another orchestrator active"
  STARTED_MS="$(date +%s%3N)"
  AUDIT="$BASE/certification/one-command-$SOURCE_SHA-audit"
  WORK="$BASE/certification/one-command-$SOURCE_SHA"
  mkdir -m 0700 "$AUDIT"
  mkdir -m 0700 "$WORK"; chown 10003:10002 "$WORK"
  run_release
}
# Sourcing defines functions for isolated tests only; execution has no bypass flag.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
