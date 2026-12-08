# Phase 15 held worker: operator installation and rollback

This is an operator procedure for Claude. ChatGPT prepares, tests and publishes this release; ChatGPT must not execute these host commands, dispatch a production apply workflow, install credentials or run live tests. The release-specific signed install note supplies the final source SHA, three image digests, package digest and controller checksum-list digest.

## What changed

Every Phase-15 promotion, rollback and failure-recovery path leaves `DISABLE_MODEL` present. `promote` and `rollback` are held aliases; use the explicit held commands in operational records. The controller reads the actual worker config to select the knowledge overlay. An explicit mode argument must match it, and HYBRID `config.revision` must equal the target image manifest's source SHA.

The controller proves the control directory is a read-only bind mount and the worker can see the marker. It accepts an already stopped worker at initial preflight, but requires the replacement to be running and READY with the marker visible. Worker replacement forces container recreation, so atomically replaced config and seal files are rebound even when recovering the same image.

`READY` proves startup. Worker operational status `DISABLED` is expected during this procedure, not an install failure. It does not prove Riya/Anisha live acceptance, corpus approval, grounded model quality or healthy live delivery.

## Signed controller closure

The package preserves repository-relative paths and includes every regular file below:

- `deploy/phase15/`
- `deploy/coordination/`
- `deploy/jarvis-os/`
- `deploy/quickfurno-gateway/`
- `deploy/quickfurno-worker/`
- `scripts/scale/phase15-release.mjs`
- `contracts/qf-release-phase15-v1.schema.json`

Its root also contains `SOURCE_SHA` and `phase15-controller.sha256`. The latter has exactly one SHA-256 record per closure file in `sha256sum` format (hex, two spaces, repository-relative path), with no extra/missing paths. The signed outer release manifest binds the SHA-256 of this checksum list.

First verify the outer package signature/provenance and exact source/image digests as described in the release-specific note. The installer does not replace this signature check. It receives the expected checksum-list digest from that verified note and verifies exact coverage, every file digest and absence of symlinks before and after copying.

For an exact trusted Git checkout, the installer also supports one-argument mode: HEAD equals source SHA, tracked files are clean and that SHA is an ancestor of fetched `origin/main`. Extracted-package installation does not require Git. Later activation still uses the existing merged-SHA Git evidence gate.

## Establish the baseline and hold

Claude first suspends test admission on Core and reconciles claimed turns and queued outgoing deliveries. The marker prevents new claims/model calls; it does not cancel in-flight work or revoke accepted Core outbox deliveries.

Create the marker with the installed reviewed disable script, prove visibility in the running worker, then drain/stop the worker gracefully. Keep the marker throughout config/publication/seal preparation. Preserve a fresh root-only baseline directory containing:

- exact current/previous/staged manifests and `state.json` from `/var/lib/qf-jarvis-phase15/`;
- current OS/gateway/worker OCI references and source labels from `docker inspect`;
- worker config/model seal, hashes, owner/group/modes and mount paths;
- whether active knowledge existed, its exact revision and embedding model metadata;
- whether the embedding credential existed and its metadata, without printing its value;
- current controller closure, wrapper and deployer sudoers.

For this first HYBRID release, preflight must find either no active knowledge revision or this exact owner-v1 revision on an authorized resume. If any different active revision appears, stop before publication/configuration writes until its separately reviewed activation and rollback procedure is available. This release's fixed-revision CLI cannot restore arbitrary previous revisions.

Use root ownership and mode `0700` for the baseline directory. The installer also creates a controller-only backup under `/var/lib/qf-jarvis-controller-backups/<UTC-stamp>.<suffix>`. Historical audit digests do not replace a fresh baseline.

Do not rerun `bootstrap-production-host.sh` on this already bootstrapped host. It owns a separate Traefik bootstrap and refuses occupied slot ports. Use the controller-only installer.

## Install the reviewed controller

Only after signature verification, use the exact manifest values for `SOURCE_SHA` and `CONTROLLER_CLOSURE_SHA256`. `RELEASE_PACKAGE` is the absolute extracted package root.

```bash
sudo bash "$RELEASE_PACKAGE/deploy/phase15/install-held-controller.sh" \
  "$SOURCE_SHA" "$CONTROLLER_CLOSURE_SHA256"

sudo -n /usr/local/sbin/qfj-phase15-release capabilities
```

Require protocol `qfj.phase15.controller-capabilities.v1`, `automaticWorkerActivation=false`, and commands `promote-held`, `rollback-held`, `restore-current-held`. An old controller/wrapper or missing sudoers grant must fail here before staging. Do not work around failure by invoking old generic `promote`.

The installer changes only `/srv/qf-jarvis/release-control`, `/usr/local/sbin/qfj-phase15-release` and `/etc/sudoers.d/qfj-phase15-deployer`. It never calls Docker, switches Traefik, changes app config/secrets or activates the worker. It locks the same Phase-15 release lock, backs up authority files and restores those files on installation failure.

Closure directories are `root:root 0755`; ordinary files are `0644`. The controller, wrapper, worker disable/activate/merged-SHA verifier are executable (`0755`); `SOURCE_SHA` is `0444`. External wrapper: `root:root 0755`. Sudoers: `root:root 0440`, validated by `visudo`. Existing `/usr/local/sbin/qfj-phase15-switch` stays unchanged.

The `qfjdeploy` grant permits capability/status reads, manifest staging and explicit held transitions with exact `DISABLED` or `HYBRID` arguments. It grants no worker activation or arbitrary shell command.

## Config, credentials and mounts

Prepare owner-approved knowledge publication, real model evaluation/review, matching model/knowledge seal and patched worker config with the release-specific CLIs before held promotion. A release may be SEALED without being active. Owner ACCEPT of the exact corpus is required before publication; generated approval cannot replace it.

For Riya owner-v1, bind the serving config to release source revision, `knowledge.quickfurno.riya.owner.v1.20261207`, HYBRID and `agentLanes: ["RIYA", "ANISHA"]`. Preserve existing provider, signing and runtime database credentials. Schema entries for an inactive AAROHI policy do not authorize that lane.

| Host source                                             | Container destination                         | Change/access                                                                     |
| ------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------- |
| `/srv/qf-jarvis/secrets/qf-jarvis-whatsapp-worker.json` | `/run/secrets/qf-jarvis-whatsapp-worker.json` | Reviewed patched config; read-only.                                               |
| `/srv/qf-jarvis/seals/openai-v1-production-seal.json`   | `/run/secrets/openai-v1-production-seal.json` | Independently reviewed matching seal; read-only.                                  |
| `/srv/qf-jarvis/secrets/embedding-production.key`       | `/run/secrets/embedding-production.key`       | HYBRID credential through `compose.knowledge.yml`; read-only.                     |
| `/srv/qf-jarvis/secrets/openai-production.key`          | `/run/secrets/openai-production.key`          | Existing model credential retained; read-only.                                    |
| `/srv/qf-jarvis/secrets/quickfurno-signing.key`         | `/run/secrets/quickfurno-signing.key`         | Existing Core signing credential retained; read-only.                             |
| `/srv/qf-jarvis/secrets/postgres-ca.pem`                | `/run/secrets/postgres-ca.pem`                | Existing verify-full CA retained; required in either mode.                        |
| `/srv/qf-jarvis/state/quickfurno-worker-control`        | `/var/run/qfj-control`                        | Read-only directory; keep regular `DISABLE_MODEL`.                                |
| `/srv/qf-jarvis/state/observability`                    | `/var/run/qfj-observability`                  | Existing writable worker observations; OS retains its read-only observation bind. |

Secret/config/seal sources must be regular non-symlink files readable by UID:GID `10003:10002`, normally owner `10003:10002` and mode `0400` or `0600`. Preserve directory traversal permissions. The observation directory uses root ownership with shared group `10002` and mode `0770`. Do not make secrets group/world readable to fix observation access.

Use `qf_jarvis_knowledge_ingestor` only in the one-shot approved publication/seal/activation CLI. Never put it in the serving config or mount its credential in the worker. Runtime uses its existing read-only knowledge role. Preserve TLS `verify-full`, CA, embedding model and required 1536-dimensional metadata. The ingestor can insert/update knowledge records and has no general DELETE privilege.

## Install images while held

After the release-specific knowledge activation, reviewed seal and config steps are complete:

```bash
sudo -n /usr/local/sbin/qfj-phase15-release stage "$VERIFIED_MANIFEST"
sudo -n /usr/local/sbin/qfj-phase15-release promote-held HYBRID
sudo -n /usr/local/sbin/qfj-phase15-release status
```

Workflow equivalents also check capabilities before staging and pass an explicit mode. ChatGPT does not dispatch production apply jobs. Do not rely on environment variables surviving `sudo` to select HYBRID.

Claude verifies actual refs/source labels for all three containers; public OS release identity/health; gateway health; worker READY; mounted config/seal bindings; RIYA/ANISHA lanes; active SEALED knowledge revision/digest/model/dimensions; file permissions; and read-only control marker. Require fresh AOS observations within the test interval: the controller's observation check validates shape/authority but does not prove timestamp freshness.

Keep Core sending/test eligibility and worker hold in the owner-approved posture. Held installation does not prove a WhatsApp conversation. Activation/live tests are separate Claude actions after release-specific acceptance. Existing activation requires merged source SHA, actual worker revision and READY; it does not replace corpus/model/seal approval.

## Rollback: images, config and knowledge are separate

Suspend admission, re-establish/prove the marker and drain/stop the worker. Preserve candidate evidence. Restore baseline config and model seal as a matching pair with original ownership/modes. Never relabel an old seal for a new source revision.

If baseline had no active revision and knowledge was DISABLED, retain the new SEALED corpus/pointer unused while restoring DISABLED config and hold. If resuming an authorized installation whose baseline already had this exact owner-v1 revision active, retain and verify that pointer. A different prior active revision is outside this package's fixed-revision activation CLI and must have blocked this installation before writes. Do not grant DELETE privileges, claim an absent pointer was restored, or invent an arbitrary-revision rollback command.

For a **completed promotion**, state has advanced and `previous-manifest.json` is the baseline. After restoring matching config/seal/knowledge:

```bash
sudo -n /usr/local/sbin/qfj-phase15-release rollback-held DISABLED
sudo -n /usr/local/sbin/qfj-phase15-release status
```

Use `HYBRID` only if the restored baseline config actually uses HYBRID and its revision matches that previous manifest.

For a **failed promotion**, state has not advanced: `current-manifest.json` remains the baseline although some running images may have changed. After restoring its matching config/seal/knowledge:

```bash
sudo -n /usr/local/sbin/qfj-phase15-release restore-current-held DISABLED
sudo -n /usr/local/sbin/qfj-phase15-release status
```

This repairs current images/routing without swapping release state. Do not use `rollback-held` in this case; it would select the release before the intended baseline.

Automatic recovery stays held and may be incomplete when new config/seal is incompatible with old images. The controller reports this and requires reconciliation. It never claims to restore config, seal or active knowledge. Reverify actual refs, config/seal hashes/bindings, knowledge posture, mounts and health before explicit reactivation.

Keep the new held-capable controller during application rollback. Reverting to the old auto-activating controller removes this safety property. Pruning, Core mutation, AGNI changes, legacy-server changes and database migrations are outside this controller operation.
