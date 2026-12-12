# JARVIS OS: owner-only Cloudflare Tunnel cutover

**Repository proposal only. Claude reviews and executes a separate owner-approved host change.**
Do not run these instructions from CI, a development workstation, or an agent with release-only
authority. No DNS, Access, tunnel, Traefik or production changes are performed by this PR.

## Scope and current topology (Claude's read-only report, 11 December 2026)

| Hostname                     | Current destination                                                             | After reviewed cutover                                   |
| ---------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------- |
| jarvis.quickfurno.in         | Traefik file router ? blue 127.0.0.1:3201                                       | qf-tunnel ? active loopback slot (blue 3201, green 3202) |
| vox.quickfurno.in            | qf-tunnel ? 127.0.0.1:3325                                                      | Unchanged                                                |
| gateway.jarvis.quickfurno.in | Existing signed Traefik gateway, port 3100, Core IP allowlist 91.108.105.192/32 | Unchanged                                                |

The tunnel is locally managed at /srv/qf-tunnel/config.yml, container qf-tunnel, host networking.
Both JARVIS OS slots stay private; never expose ports 3201/3202 to the Internet.
Only the JARVIS OS hostname moves. Do not modify gateway DNS, ingress, middleware, certificate,
network, Core signing/verification, VOX config or application authentication.

## Preconditions and change window

- Review/merge this PR, build/sign the exact reviewed release, and install the reviewed
  Phase 15 controller closure using the existing held installer. The installer does not
  perform the tunnel cutover. Make the JARVIS OS login protections from this PR live
  through the existing approved release procedure before removing Traefik protections.
  Record the actual active slot, container revision and current signed manifest. Blue is
  the reported live slot; if a release has moved traffic to green, use 3202 instead.
- Confirm no machine client depends on the public JARVIS OS hostname without an owner
  browser session. In particular, JARVIS OS has independently signed AGNI operator-query
  and owner-snapshot API paths. An owner-email-only Access app will block non-browser
  requests to this hostname. Check their actual configured destination and consumers
  read-only. If any dependency needs this hostname, **stop for a separate owner-approved
  private route design**. Do not create a path bypass or service-token exception in this PR.
- Confirm the real qf-tunnel image, connector ID, config argument/path and read-only bind
  (directory or single file), and choose an unused loopback-only metrics port. Do not
  print full Docker inspection or configuration output. Require the local tunnel's
  explicit --config argument, host networking, no token-based run, root-owned config
  directory/file with no symlinks or group/world write access, and a reachable /ready
  endpoint. If the existing setup differs, stop for reviewed normalization; never
  guess the connector invocation or a mount. The PR does not change the connector image.
- Schedule the shared connector restart: VOX may briefly disconnect during both cutover
  and future blue/green changes. This single-container design is not zero downtime.
  Do not restart Traefik, gateway, worker, or VOX itself. Claude verifies VOX after restart.
- Hold the existing Phase 15 release lock (/var/lib/qf-jarvis-phase15/release.lock)
  for the entire manual route change; do not run the release controller concurrently.
  Keep the current signed release state untouched. Back up the exact tunnel configuration
  and file owner/mode, existing /docker/traefik/dynamic/jarvis-phase15.yml, original DNS
  A/AAAA/CNAME records, and existing Access/security/cache policies. Keep backups on the
  host in a private root-only directory OUTSIDE Traefik's watched directory. No credentials,
  cookies, JWTs, tunnel tokens or personal owner email in Git, logs or the handover.

## 1. Configure Access and equivalent protections first (Claude/owner)

Create a self-hosted Cloudflare Access application for the entire
jarvis.quickfurno.in hostname (all paths), before making the tunnel hostname reachable.
Use the same existing Zero Trust team and owner identity/email allow policy as VOX.
Default deny; only the exact owner email, no Everyone, public bypass, service token,
wildcard email domain, or path exception. Preserve the application password, TOTP,
same-origin checks, session cookies and CSP; Access adds an outer gate, not a substitute.

Obtain the app's public audience identifier and the team name from its dashboard.
Configure cloudflared to validate that Access JWT (originRequest.access.required, teamName
and audTag in the ingress below); mere presence of the assertion header is not authentication.
Confirm the installed cloudflared version supports this. Access and DNS are configured
by the owner, not by the release controller.

Before DNS cutover, install hostname-scoped Cloudflare rules, not zone-wide changes:

| Protection      | Required scope and setting                                                                                                                                                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTPS           | Redirect only HTTP requests for jarvis.quickfurno.in to HTTPS, preserve path/query. Verify valid edge certificate.                                                                                                                                                                                                                |
| HSTS            | Response Header Transform Rule on `http.host eq "jarvis.quickfurno.in" and ssl`: set Strict-Transport-Security to `max-age=31536000`; no includeSubDomains or preload. Do not set HSTS on the loopback app.                                                                                                                       |
| General traffic | Hostname-only WAF rate-limit rule for this host. Preserve the intent of Traefik's average 30 requests/s, burst 60: select an available equivalent-or-stricter limit/period and review any burst/POP differences.                                                                                                                  |
| Login           | `http.host eq "jarvis.quickfurno.in" and http.request.uri.path eq "/api/auth/login"`: count all matching requests by IP; target 5 per 60 seconds with a block action, 60-second mitigation if supported. The new app also enforces a single-owner 5-request rolling minute, including successes, before expensive authentication. |
| Login body      | The app now streams the request with its existing 4096-byte cap (stricter than Traefik's 8192-byte cap); oversized/chunked bodies are refused without unbounded buffering.                                                                                                                                                        |
| Cache           | Bypass shared cache for this hostname; preserve app no-store and private response headers.                                                                                                                                                                                                                                        |

Cloudflare WAF rate limits are plan-dependent, per data-center rather than a global
token bucket, and not exact origin counters. The app limiter is process-local, so a slot
switch/restart clears its timestamps; the edge rule is the persistent perimeter. Confirm
available periods/quotas and test the effective general and login limits. If equivalent
coverage cannot be established, **do not retire Traefik** until Claude/owner approves a
separate reviewed alternative. No new paid plan is assumed. Verify HSTS on an actual
authenticated HTTPS application response (Access-generated redirects are not origin
responses). Do not weaken TOTP or trust client-supplied forwarding headers.

## 2. Add the ingress and DNS

Use [jarvis-tunnel-ingress.example.yml](../../deploy/phase15/jarvis-tunnel-ingress.example.yml).
This is an ingress fragment, NOT a replacement for the existing full tunnel config.
Keep its existing tunnel ID, credentials-file and other top-level options byte-for-byte
except the separately reviewed loopback-only metrics setting. For example, after checking
that 20241 is the correct unused port:

```yaml
metrics: 127.0.0.1:20241
```

Normalize the final ingress block to the exact reviewed form in the example. Substitute
the real team name and 64-hex JARVIS Access application audience tag. The existing VOX
hostname, service and httpHostHeader must stay unchanged; JARVIS follows it, then the
catch-all http_status:404. The release adapter intentionally refuses unfamiliar YAML
layouts, extra ingress rules, changed VOX, missing Access enforcement, non-loopback
metrics or arbitrary ports. If the current actual VOX rule differs from the reported
shape, stop for review; do not remove an existing protection.

Validate the staged config with the same locally available cloudflared image before
atomic installation: run `cloudflared tunnel --config <candidate-container-path> ingress validate`
and `ingress rule https://jarvis.quickfurno.in/login`, plus VOX and an unknown/gateway host.
The matching services must be respectively the live JARVIS loopback port, 3325, and
http_status:404 for unknown/gateway (the gateway remains on Traefik, not this tunnel).
Validate without starting a second connector or mounting credential files. Preserve
the actual config's original owner/mode. Replace atomically and restart only qf-tunnel
in the approved window. Recheck its /ready endpoint and ingress matches inside the
running container, using the exact configured --config path; confirm that any
single-file bind actually picked up the new file after restart. Test VOX.

Only after Access and connector protections are verified, replace the old public
jarvis.quickfurno.in address record(s) with the proxied CNAME to the existing tunnel's
actual ID: `<TUNNEL_ID>.cfargotunnel.com`. Do not create DNS for gateway or VOX.
Check that DNS is proxied, the connector is healthy, and direct origin access is not
exposed. Preserve the old DNS values for rollback.

## 3. Verify before retiring the Traefik route

From the JARVIS VPS, run the read-only check with the actual Access team slug (not a URL,
email or token). For the reported blue live slot:

```bash
bash deploy/phase15/check-jarvis-tunnel.sh blue <ACCESS_TEAM_NAME>
```

Expected: QFJ_TUNNEL_CHECK_PASS. No cookies, no authentication headers, no redirect
following, no response bodies or Location query printed. The local root must return
307 to /login and local /login must return 200. Public root and /login must return an
Access login redirect on the pinned team domain. A public 200, arbitrary redirect,
unsigned bypass, TLS failure or 5xx is a failure.

This does **not** prove the public request reached JARVIS OS: Access intentionally
intercepts unauthenticated traffic before the origin. Claude separately verifies a
real owner-browser session: Access challenges a fresh browser, a non-owner is denied,
owner can sign in using Access AND the app's own password/TOTP, protected pages load,
the existing /release page shows the expected first 12 hex digits of the active
release SHA, and authenticated responses include the HSTS/cache headers. Validate
rate limits in an approved test and confirm VOX and the signed gateway still function.
Never use an Access cookie or token in the verification script. Record pass/fail,
not credentials. No automated public release-header claim is made.

After all checks pass, back up and retire ONLY
/docker/traefik/dynamic/jarvis-phase15.yml, moving it out of the watched directory.
Do not edit/restart shared Traefik or remove the gateway router. Check no duplicate
legacy JARVIS OS router or public slot port remains. Repeat the unauthenticated and
owner-browser checks; check direct old origin cannot serve the retired route.

While still holding the release lock, install the following **root-owned mode 0600**
file at /var/lib/qf-jarvis-phase15/tunnel-route.json, substituting the verified values
(no secret):

```json
{
  "schemaVersion": 1,
  "teamName": "REPLACE_WITH_ACCESS_TEAM",
  "audTag": "REPLACE_WITH_64_HEX_JARVIS_ACCESS_AUDIENCE",
  "metricsPort": 20241,
  "configPath": "/etc/cloudflared/config.yml"
}
```

The configPath is the actual container path, not an assumption. The file is an explicit
operator cutover marker, never generated or enabled by CI/install. Run the new
controller's read-only adapter preflight from the installed reviewed closure:

```bash
node /srv/qf-jarvis/release-control/deploy/phase15/jarvis-tunnel-route.mjs preflight /var/lib/qf-jarvis-phase15/tunnel-route.json
```

Only after success release the lock. If the marker is absent, the controller retains
the old Traefik behavior. Never remove it while the DNS still uses the tunnel.
A malformed marker, conflicting old route, unexpected config or failed preflight
must block held promotion/rollback/restore before runtime replacement.

## 4. Future releases and slot rollback

Phase 15 stage/promotion/rollback continues to validate signed manifests and keep the
worker held. With the marker present, the same locked release controller calls the
new adapter for each slot transition instead of the legacy Traefik switch. It verifies
the slot container name, exact image revision label and public release environment,
health, sole loopback binding and local login. The adapter rewrites ONLY the JARVIS
service from 3201 to 3202 or vice versa, verifies the candidate with the connector's
current image in a temporary read-only, network-disabled container, saves original
bytes under the private state backup directory, atomically replaces the config,
restarts only the existing connector, and verifies readiness, exact route matches,
local slot and unauthenticated Access challenges for JARVIS/VOX. A same-slot restore
does not restart. Failed switch restores the previous bytes and restarts/verifies
that route; an incomplete rollback is a hard error and requires Claude.

The no-cookie smoke cannot see the old Traefik X-QFJ-Release header through Access.
The substitute checks the exact local release identity and actual connector config,
not an authenticated public release response. Claude must perform the owner-browser
/release verification after every slot change before accepting that release.
No auth bypass, public health endpoint, service token or redirect-follow workaround.
No release script alters Access, DNS, Traefik, VOX ingress, or the signed gateway.

## 5. Rollback of the initial tunnel cutover (operator only)

- Keep/re-establish the release lock and worker hold; do not invoke legacy bootstrap.
  Do not change the active slot or release state just to roll back routing.
- Restore the backed-up JARVIS Traefik file atomically with its original owner/mode.
  For initial cutover rollback, the saved exact file points to the same slot. If a later
  release changed the active slot/SHA, Claude must first review a restored route with
  the correct current port and X-QFJ-Release value; never restore a stale slot blindly.
  Check the existing Cloudflare allowlist, rate limits, 8 KiB buffer, HSTS and TLS.
- Restore the original proxied DNS record(s) only for jarvis.quickfurno.in. Keep Access
  protection during the transition; verify the owner browser on the recovered route.
  Restore the pre-cutover Access and Cloudflare rules only as an explicitly approved
  return to the original security posture. If Access is kept, the legacy unauthenticated
  release smoke is not compatible; leave the controller held until separately reviewed.
- Restore the original full tunnel config from its private backup with original
  owner/mode; restart only qf-tunnel; check /ready, VOX and the original ingress rules.
  Preserve the tunnel's other settings and the gateway. Do not delete backup files.
- Verify legacy JARVIS HTTPS/login/release header and VOX/gateway health, and remove
  the tunnel cutover marker LAST, after original DNS/Traefik and compatible Access
  posture are confirmed. Resume the original controller only after operator acceptance.
  If power loss/termination interrupts an automated slot switch, use the signed current
  manifest/state and root-only config backups to reconcile; never infer success from
  an Access redirect. An incomplete rollback stays held.

References (operator documentation): [locally managed tunnel config and ingress validation](https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/configuration-file/),
[Protect with Access origin JWT validation](https://developers.cloudflare.com/tunnel/reference/origin-parameters/#access),
[Access self-hosted application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/),
[response header rules](https://developers.cloudflare.com/rules/transform/response-header-modification/),
[WAF rate limits](https://developers.cloudflare.com/waf/rate-limiting-rules/),
[tunnel metrics](https://developers.cloudflare.com/tunnel/observability/).
