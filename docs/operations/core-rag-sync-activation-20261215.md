# Core export v1: three-agent sync composition — CTO activation order

HOLD. Independent main-based extension to #403; no new export contract. The
source-only composition uses the existing authenticated catalogue service and
the same monotonic signed checkpoint for three isolated policy candidates.
The operator still supplies actual durable cross-process policy build lease,
verified owner/combined approvals, exact inactive seal lookup, isolated real
golden evaluation and the restricted streaming builder. No scheduler or
production worker starts this component; do not confuse it with live wiring.

## Ordered gates (Claude only)

1. Verify Core's deployed qf_core_knowledge_export_v1 migration and exact deployed
   source/endpoint/key roles. The owner reports the migration applied; this
   draft has not inspected production. Verify the actual Core export enable
   setting from its deployed configuration; no invented environment variable.
   Keep it OFF while provisioning.
2. Verify optional JARVIS checkpoint schema
   packages/postgres-knowledge-index/src/core-export-migrations/0001_core_export_checkpoint.sql
   and restricted runtime/ingestor roles; preserve all previous revision and
   section fences. Enroll the dedicated request and response Ed25519 roles.
3. In isolated staging, prove exact signed fixture parity, monotonic rejection,
   expiry and clock tolerance, bounded HTTP, no private rows, no price fallback,
   and cross-replica short checkpoint CAS. Keep policySyncEnabled false.
4. After staging and change approval, Claude may enable the actual Core read
   export switch, then set catalogueEnabled: true on the reviewed JARVIS
   composition, with policySyncEnabled: false. Bind the existing 30-second
   catalogue loop to the process lifecycle and only authorized read projections.
   Prices expire at 60 seconds; subject-level live Core gates still apply.
5. Reconcile Core registry's obsolete blanket refund wording with current owner
   decision; do not override it in JARVIS. Prepare the three exact owner corpus
   approvals and combined signed-policy decisions. Prove durable exclusive
   policy build lease, independent evaluation verification and inactive seal
   lookup. Run all 100 actual golden cases per agent in isolated retrieval and
   real OpenAI, with model data controls, cost limits and red-team receipts.
6. Only after those ports and gates are operationally reviewed, set
   policySyncEnabled: true and explicitly invoke syncPolicies(). Each agent
   may return REVIEW_REQUIRED, EVALUATION_FAILED, HOLD, ALREADY_SEALED, or
   CANDIDATE_SEALED_INACTIVE. No outcome activates serving. Do not enable
   an automatic scheduler until separate lifecycle/lease/retry certification.
7. Review exact sealed inactive digests separately. Claude alone promotes
   the approved agent release and corresponding model/worker seal under the
   held release procedure. Keep Riya's current active release and other
   agent switches unchanged until their own approvals. A failed or expired
   export cannot authorize a release.
8. To contain: stop the explicit policy job, set policySyncEnabled false,
   stop the catalogue loop, set catalogueEnabled false, then disable the
   Core export if needed. Keep checkpoint and active pointers intact.
   Roll back an agent only via its existing reviewed rollback procedure.

The two names above are source composition properties, NOT deployed environment
variables. Core switch spelling, production entrypoint, lease implementation
and end-to-end live tests are blocking until verified by Claude. No migration,
credential access, production change, model call or activation performed.
