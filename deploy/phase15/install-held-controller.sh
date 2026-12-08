#!/usr/bin/env bash
# Operator-only update of the root-owned Phase-15 controller closure.
# No Docker, Traefik, worker activation, application config or secret mutation.
set -Eeuo pipefail
umask 077

EXPECTED_SOURCE_SHA=""
[[ "$#" -ge 1 ]] && EXPECTED_SOURCE_SHA="$1"
EXPECTED_CLOSURE_SHA256=""
[[ "$#" -eq 2 ]] && EXPECTED_CLOSURE_SHA256="$2"
HERE="$(cd "$(dirname "$0")" && pwd)"
SOURCE_ROOT="$(cd "$HERE/../.." && pwd)"
CONTROL_ROOT="/srv/qf-jarvis/release-control"
STATE_ROOT="/var/lib/qf-jarvis-phase15"
BACKUP_ROOT="/var/lib/qf-jarvis-controller-backups"
WRAPPER="/usr/local/sbin/qfj-phase15-release"
SUDOERS="/etc/sudoers.d/qfj-phase15-deployer"
DISABLE_FILE="/srv/qf-jarvis/state/quickfurno-worker-control/DISABLE_MODEL"
STAGING_ROOT=""
INSTALL_STARTED=0
CONTROL_EXISTED=0
WRAPPER_EXISTED=0
SUDOERS_EXISTED=0
PACKAGE_MODE=0
CLOSURE_PATHS=(deploy/phase15 deploy/coordination deploy/jarvis-os deploy/quickfurno-gateway deploy/quickfurno-worker scripts/scale/phase15-release.mjs contracts/qf-release-phase15-v1.schema.json)

die(){ echo "QFJ_PHASE15_CONTROLLER_INSTALL_REFUSED: $1" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "must run as root on the approved Jarvis host"
[[ "$#" -ge 1 && "$#" -le 2 && "$EXPECTED_SOURCE_SHA" =~ ^[0-9a-f]{40}$ ]] ||
  die "usage: install-held-controller.sh <reviewed-source-sha> [signed-controller-checksums-sha256]"
for command in node tar flock visudo sha256sum; do
  command -v "$command" >/dev/null 2>&1 || die "required command unavailable: $command"
done
[[ -f "$DISABLE_FILE" && ! -L "$DISABLE_FILE" ]] ||
  die "Claude must establish and verify DISABLE_MODEL before updating the controller"
verify_package_closure(){
  node - "$1" "$SOURCE_ROOT/phase15-controller.sha256" "$EXPECTED_CLOSURE_SHA256" <<'NODE'
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const [root,checksumFile,expectedChecksum]=process.argv.slice(2);
const hash=(bytes)=>crypto.createHash("sha256").update(bytes).digest("hex");
try{
  const stat=fs.lstatSync(checksumFile);
  if(!stat.isFile()||stat.isSymbolicLink())throw new Error("checksum file");
  const checksumBytes=fs.readFileSync(checksumFile);
  if(hash(checksumBytes)!==expectedChecksum)throw new Error("checksum digest");
  const expected=new Map();
  for(const line of checksumBytes.toString("utf8").trimEnd().split("\n")){
    const match=/^([a-f0-9]{64})  ([A-Za-z0-9_./-]+)$/.exec(line);
    if(!match||match[2].startsWith("/")||match[2].split("/").some(p=>p===".."||p==="."||p==="")||expected.has(match[2]))throw new Error("entry");
    expected.set(match[2],match[1]);
  }
  const actual=new Set();
  const walk=(relative)=>{
    const file=path.join(root,relative),s=fs.lstatSync(file);
    if(s.isSymbolicLink())throw new Error("symlink");
    if(s.isDirectory()){
      for(const name of fs.readdirSync(file))walk(relative+"/"+name);
    }else if(s.isFile()){
      actual.add(relative);
      if(expected.get(relative)!==hash(fs.readFileSync(file)))throw new Error("file digest");
    }else throw new Error("special file");
  };
  for(const relative of ["deploy/phase15","deploy/coordination","deploy/jarvis-os","deploy/quickfurno-gateway","deploy/quickfurno-worker","scripts/scale/phase15-release.mjs","contracts/qf-release-phase15-v1.schema.json"])walk(relative);
  if(actual.size!==expected.size||[...expected.keys()].some(key=>!actual.has(key)))throw new Error("coverage");
}catch{
  process.stderr.write("QFJ_PHASE15_CONTROLLER_INSTALL_REFUSED: package closure checksum or exact coverage invalid\n");
  process.exit(1);
}
NODE
}

if [[ -e "$SOURCE_ROOT/phase15-controller.sha256" ]]; then
  [[ "$EXPECTED_CLOSURE_SHA256" =~ ^[0-9a-f]{64}$ ]] ||
    die "package install requires the controller checksum-list digest from the verified signed release"
  [[ -f "$SOURCE_ROOT/SOURCE_SHA" && ! -L "$SOURCE_ROOT/SOURCE_SHA" ]] ||
    die "package SOURCE_SHA must be a regular non-symlink file"
  [[ "$(cat "$SOURCE_ROOT/SOURCE_SHA")" == "$EXPECTED_SOURCE_SHA" ]] ||
    die "package source does not match the reviewed release SHA"
  verify_package_closure "$SOURCE_ROOT"
  PACKAGE_MODE=1
else
  [[ "$#" -eq 1 ]] || die "Git checkout mode takes one source SHA"
  command -v git >/dev/null 2>&1 || die "Git checkout mode requires git"
  [[ "$(git -C "$SOURCE_ROOT" rev-parse HEAD)" == "$EXPECTED_SOURCE_SHA" ]] ||
    die "source checkout is not the reviewed release SHA"
  [[ -z "$(git -C "$SOURCE_ROOT" status --porcelain --untracked-files=no)" ]] ||
    die "source checkout has tracked modifications"
  git -C "$SOURCE_ROOT" merge-base --is-ancestor "$EXPECTED_SOURCE_SHA" origin/main ||
    die "reviewed release SHA is not contained in fetched origin/main"
fi
[[ ! -L "$CONTROL_ROOT" && ! -L "$STATE_ROOT" && ! -L "$BACKUP_ROOT" ]] ||
  die "controller, state and backup roots must not be symlinks"
[[ ! -L "$WRAPPER" && ! -L "$SUDOERS" ]] || die "installed authority files must not be symlinks"
[[ ! -e "$CONTROL_ROOT" || -d "$CONTROL_ROOT" ]] || die "controller root is not a directory"
[[ ! -e "$WRAPPER" || -f "$WRAPPER" ]] || die "wrapper is not a regular file"
[[ ! -e "$SUDOERS" || -f "$SUDOERS" ]] || die "sudoers is not a regular file"

install -d -o 0 -g 0 -m 0700 "$STATE_ROOT" "$BACKUP_ROOT"
touch "$STATE_ROOT/release.lock"; chmod 0600 "$STATE_ROOT/release.lock"
exec 9>"$STATE_ROOT/release.lock"; flock -x 9
BACKUP="$(mktemp -d "$BACKUP_ROOT/$(date -u +%Y%m%dT%H%M%SZ).XXXXXX")"
STAGING_ROOT="$(mktemp -d /srv/qf-jarvis/.release-control.XXXXXX)"

cleanup(){
  local result="$?"
  trap - EXIT
  if [[ "$result" != "0" && "$INSTALL_STARTED" == "1" ]]; then
    echo "QFJ_PHASE15_CONTROLLER_INSTALL_RECOVERING: restoring prior controller files; worker remains held" >&2
    rm -rf -- "$CONTROL_ROOT"
    if [[ "$CONTROL_EXISTED" == "1" ]]; then cp -a "$BACKUP/release-control" "$CONTROL_ROOT"; fi
    if [[ "$WRAPPER_EXISTED" == "1" ]]; then cp -a --remove-destination "$BACKUP/qfj-phase15-release" "$WRAPPER"; else rm -f -- "$WRAPPER"; fi
    if [[ "$SUDOERS_EXISTED" == "1" ]]; then cp -a --remove-destination "$BACKUP/qfj-phase15-deployer" "$SUDOERS"; else rm -f -- "$SUDOERS"; fi
  fi
  if [[ -n "$STAGING_ROOT" && -d "$STAGING_ROOT" ]]; then rm -rf -- "$STAGING_ROOT"; fi
  exit "$result"
}
trap cleanup EXIT

# Archive committed bytes, not a mutable working tree. Secrets are outside this closure.
if [[ "$PACKAGE_MODE" == "1" ]]; then
  tar -C "$SOURCE_ROOT" -cf - "${CLOSURE_PATHS[@]}" |
    tar -C "$STAGING_ROOT" --no-same-owner --no-same-permissions -xf -
  verify_package_closure "$STAGING_ROOT"
else
  git -C "$SOURCE_ROOT" archive "$EXPECTED_SOURCE_SHA" "${CLOSURE_PATHS[@]}" |
    tar -C "$STAGING_ROOT" --no-same-owner --no-same-permissions -xf -
fi
[[ -z "$(find "$STAGING_ROOT" -type l -print -quit)" ]] ||
  die "controller closure must not contain symlinks"
chown -R 0:0 "$STAGING_ROOT"
find "$STAGING_ROOT" -type d -exec chmod 0755 {} +
find "$STAGING_ROOT" -type f -exec chmod 0644 {} +
chmod 0755 "$STAGING_ROOT/deploy/phase15/release.sh" \
  "$STAGING_ROOT/deploy/phase15/qfj-phase15-release.wrapper" \
  "$STAGING_ROOT/deploy/quickfurno-worker/disable.sh" \
  "$STAGING_ROOT/deploy/quickfurno-worker/activate.sh" \
  "$STAGING_ROOT/deploy/quickfurno-worker/verify-merged-sha.sh"
printf '%s\n' "$EXPECTED_SOURCE_SHA" > "$STAGING_ROOT/SOURCE_SHA"
chmod 0444 "$STAGING_ROOT/SOURCE_SHA"
visudo -cf "$STAGING_ROOT/deploy/phase15/qfj-phase15-deployer.sudoers" >/dev/null
"$STAGING_ROOT/deploy/phase15/release.sh" capabilities |
  node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const c=JSON.parse(s);if(c.protocol!=="qfj.phase15.controller-capabilities.v1"||c.automaticWorkerActivation!==false||!c.heldCommands?.includes("promote-held")||!c.heldCommands?.includes("rollback-held")||!c.heldCommands?.includes("restore-current-held"))process.exit(1);});'

if [[ -d "$CONTROL_ROOT" ]]; then cp -a "$CONTROL_ROOT" "$BACKUP/release-control"; CONTROL_EXISTED=1; fi
if [[ -f "$WRAPPER" ]]; then cp -a "$WRAPPER" "$BACKUP/qfj-phase15-release"; WRAPPER_EXISTED=1; fi
if [[ -f "$SUDOERS" ]]; then cp -a "$SUDOERS" "$BACKUP/qfj-phase15-deployer"; SUDOERS_EXISTED=1; fi
INSTALL_STARTED=1
if [[ -d "$CONTROL_ROOT" ]]; then mv "$CONTROL_ROOT" "$BACKUP/replaced-release-control"; fi
mv "$STAGING_ROOT" "$CONTROL_ROOT"
STAGING_ROOT=""
install -o 0 -g 0 -m 0755 "$CONTROL_ROOT/deploy/phase15/qfj-phase15-release.wrapper" "$WRAPPER"
install -o 0 -g 0 -m 0440 "$CONTROL_ROOT/deploy/phase15/qfj-phase15-deployer.sudoers" "$SUDOERS"
visudo -cf "$SUDOERS" >/dev/null
"$WRAPPER" capabilities |
  node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const c=JSON.parse(s);if(c.automaticWorkerActivation!==false||!c.heldCommands?.includes("promote-held")||!c.heldCommands?.includes("rollback-held"))process.exit(1);});'
(cd "$CONTROL_ROOT" && find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$BACKUP/installed-controller.sha256"
INSTALL_STARTED=0
echo "QFJ_PHASE15_CONTROLLER_INSTALLED source=$EXPECTED_SOURCE_SHA worker=HELD backup=$BACKUP"
