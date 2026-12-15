# System Boundary — QF Jarvis

**Status:** Phase 0 — Approved
**Date:** 2026-07-11

---

> **This document is authoritative.**
>
> Where any other document in this repository states or implies an ownership, permission, or prohibition, it is a summary of what is written here. If another document contradicts this one, this one is correct and the other is a defect to be fixed.
>
> The boundary is locked. It may be changed only by a superseding ADR, never by an implementation decision, and never by convenience.

The decision behind this boundary is recorded in [ADR-0001](../archive/decisions/ADR-0001-source-of-truth-boundary.md) and [ADR-0002](../archive/decisions/ADR-0002-recommend-authorize-execute-model.md).

---

## The permanent rule

> Jarvis recommends.
> QuickFurno authorizes.
> QuickFurno Core Automation executes.
> Providers deliver.
> Results return to QuickFurno Core.

---

## QuickFurno Core

### Owns

- Business truth, in full and without exception.
- Operational state and all authoritative lifecycle state.
- **Leads** — creation, verification status, qualification, lifecycle. Including the creation of **linked leads**: a client's cross-category need becomes a **new lead** with independent identity, consent, verification, scoring, and matching — never a widened existing one ([quickfurno-compatibility-directive.md](./quickfurno-compatibility-directive.md) §5).
- **Clients** — identity, requirements, relationship state.
- **Vendors** — identity, qualification, onboarding state, activation state, service areas, performance.
- **Assignments** — which vendors receive which lead, and the enforcement of the vendor cap. **Core alone creates, authorizes, and performs an assignment or a reassignment.** The flat "maximum of three suitable vendors" rule is superseded by the two-batch, per-lead-category policy below.
- **Packages** — eligibility, purchase, state, expiry.
- **Wallets** — balances, debits, credits. All of it.
- **Payments** — every money movement.
- **Campaigns** — the authoritative record of campaign and spend state.
- **Communication permission and history** — contact identity, phone number, WhatsApp eligibility, voice-call consent, opt-in and opt-out status, do-not-contact status, communication authorization, approved message or call purpose, attempt limits, quiet hours, communication history, authoritative delivery and call outcomes, and human-handoff state ([communication-model.md](./communication-model.md)).
- **Authorization** — who may do what.
- **Policy** — definition, versioning, and enforcement.
- **Approval decisions** — the record of who approved what, and when.
- **Execution intents** — their creation, bounds, and expiry.
- **Execution results** — as recorded truth.
- **Audit records** — the authoritative audit trail.

### May

- Emit canonical events describing what happened.
- Receive structured recommendations from QF Jarvis.
- Present recommendations to human approvers.
- Apply policy to authorize or reject an action automatically, where an explicit policy permits it.
- Create bounded, expiring execution intents from **approved** recommendations.
- Dispatch authorized execution intents to QuickFurno Core Automation.
- Record execution results returned by QuickFurno Core Automation.
- Reject anything, at any time, for any policy reason.

### Must not

- Treat a recommendation as an authorization. A recommendation carries no authority, regardless of its confidence.
- Execute a provider action directly, bypassing QuickFurno Core Automation as the approved execution fabric.
- Delegate authorization to an agent.
- Accept an execution intent that did not originate from an approval decision it recorded.

### Vendor assignment and reassignment

**This supersedes the flat "maximum of three suitable vendors" rule.** The cap is now two-batch, and it is scoped **per lead-category** ([quickfurno-compatibility-directive.md](./quickfurno-compatibility-directive.md) §4, [ADR-0015](../archive/decisions/ADR-0015-complete-client-journey-and-reassignment-policy.md)).

| Rule | Value |
| --- | --- |
| Initial assignment batch | **At most 3** eligible vendors. Batch number **1** |
| Replacement batch | **At most 3** *additional* vendors. Batch number **2** |
| Replacement batches permitted | **Exactly one.** There is no batch three |
| Lifetime maximum | **6 unique vendors per lead-category**, for all time |
| Vendor overlap between batches | **Forbidden** |
| Trigger for a replacement | Genuine dissatisfaction **and explicit client confirmation** |
| Who creates and authorizes a batch | **QuickFurno Core, and only Core** |

**Dissatisfaction is never inferred.** A replacement requires an explicit client confirmation — an artifact that points at the canonical event in which the client **actually asked**. An agent noticing that a client has gone quiet, or a model scoring a conversation as unhappy, is **evidence**. It is not confirmation, and it may not become one by an agent being confident about it.

The failure this prevents is concrete, and it is not recoverable: three new vendors are contacted about a real person's home renovation because a model decided their tone had cooled. The vendors have been charged in lead value, and the client has been shopped around without ever asking to be.

**The cap is per lead-category** because a client who wanted a wardrobe and now also wants a kitchen has not spent their wardrobe vendors exploring kitchens. Counting the two together starves a legitimate second requirement; counting them as one lead lets a client walk past an unbounded number of vendors by renaming what they wanted. The **lead-category pair** is the unit that makes both of those wrong.

### The QuickFurno Communication Core

**"QuickFurno Communication Core" is the communication authority *inside* QuickFurno Core.** It is not a separate system, and — this is the confusion worth killing on sight — **it is not the QF Communications Runtime**, which lives on the execution side of the boundary, in QuickFurno Core Automation's trust zone, and *delivers* ([communication-model.md](./communication-model.md)).

The Communication Core **decides**. The Communications Runtime **delivers what Core decided**. Keeping the names apart is not pedantry: the moment "the communication system said it was fine" can mean either one, consent has been checked by whichever component happened to be nearest — which is exactly how a system ends up messaging someone who asked it not to.

It owns, exclusively:

| It owns | Which means Jarvis may not |
| --- | --- |
| Consent evidence | Hold a consent flag of its own |
| Preferences | Decide a channel is acceptable |
| Suppressions | Maintain a suppression list |
| STOP/START authority | Interpret a STOP itself |
| Communication decision authority | Authorize any communication |
| Reason-code versions | Invent a refusal reason |
| Current eligibility | Cache eligibility |
| Delivery and call truth | Claim a message was delivered |
| Authoritative communication history | Be the record of what was said |

Two rules follow from that ownership, and neither may ever be softened:

- **Unknown or stale consent is not permission.** A missing answer is a no. A system that reads "we hold no record of an opt-out" as an opt-in will, given time, contact everybody it once failed to ask.
- **Transactional no-objection is not marketing permission.** A client who accepted a delivery update has not agreed to be marketed to. The second may never be inferred from the first.

---

## QF Jarvis

### Owns

- Its own intelligence artifacts, and nothing of the business:
  - **Recommendations** it produced (as its own working records; the authoritative decision record lives in Core).
  - **Agent runs** — what ran, on what input, at what version, producing what output.
  - **Evaluations** — measured quality of its own recommendations.
  - **Prioritization and attention state** — the founder command view.
  - **Its own derived signals and read models**, understood explicitly as *derived* and never as truth.

### May

- Consume canonical events emitted by QuickFurno Core.
- Maintain derived read models for reasoning, clearly marked as non-authoritative and rebuildable from events.
- Run specialist agents within their named domains.
- Produce structured recommendations carrying evidence, rationale, confidence, risk, priority, expiry, and required approval level.
- Coordinate, deduplicate, consolidate, and prioritize recommendations.
- Produce founder attention items and briefings.
- Submit recommendations into QuickFurno Core's authorization path.
- **Present the founder-facing approval interface** (the future Control Plane) and **submit an approval request** to QuickFurno Core on a human's action — then display the authoritative result Core returns. The interface is an approval **client**; the authority is Core's ([execution-governance.md](./execution-governance.md) §2a, [ADR-0007](../archive/decisions/ADR-0007-founder-approval-interface-and-authority.md)).
- **Support calling and WhatsApp through governed execution.** Jarvis has **controlled communication coordination and user-facing communication capabilities, but no direct provider transport, delivery, or authorization authority.** It may expose Call and Send WhatsApp actions in the future Control Plane, receive founder communication instructions, prepare structured call or WhatsApp requests, generate approved scripts or message drafts, request authorization, schedule authorized communication, submit authorized execution intents through the approved architecture, monitor status, display authoritative outcomes, coordinate cross-domain communication, route to Riya, Anisha, or a human operator, and request cancellation before execution where still permitted ([communication-model.md](./communication-model.md), [ADR-0008](../archive/decisions/ADR-0008-controlled-communication-capability.md)).
- Read approval decisions, execution intents, and execution results in order to learn and to close its own lifecycle.
- Explain any recommendation it has made, on demand, from stored evidence.
- Propose a policy change as a recommendation.

### Two kinds of provider credential

The prohibitions below were written when every provider in this architecture was an **execution** provider. They are not, and never were, about model inference. The distinction is now explicit, because a rule that has to be interpreted is a rule that will eventually be interpreted wrongly.

**Execution / integration credentials** buy a real-world effect: a message sent, a call placed, a budget changed, a record written. WhatsApp, SMS, email, voice, telephony, CRM, advertising, payment, and any vendor or client operational system. **Jarvis holds none of these, and must never be given any.** They belong to the execution boundary — QuickFurno Core Automation, an integration adapter, or the relevant execution service ([execution-governance.md](./execution-governance.md)).

**Model-inference credentials** buy a draft. They purchase tokens from a model provider that returns proposed text and can deliver nothing, pay nothing, and mutate nothing. Exactly one narrow exception exists for these, and only under all of the following conditions ([ADR-0064](../archive/decisions/ADR-0064-production-credential-binding.md), [ADR-0062](../archive/decisions/ADR-0062-production-model-gateway-composition.md), [ADR-0060](../archive/decisions/ADR-0060-qfj-s1-groq-staging-provider-binding.md), [ADR-0046](../archive/decisions/ADR-0046-qfj-p04-01b-groq-cloud-adapter.md)):

- it is acquired **only at an executable process boundary** — today `apps/api` — and never by agent logic, business-domain code, or a reusable library;
- reusable packages receive an **opaque reference** or an already-**branded credential object** through explicit injection, and never read the environment or the filesystem themselves;
- it may never enter QuickFurno Core domain state, agent memory, a prompt, a model message, an event, a log line, a diagnostic, provenance, a report, a database row, or a client or vendor record;
- holding it grants **no execution authority**: it does not let an agent execute an action, does not make Jarvis a general secrets manager, does not authorise deployment, does not activate a model provider, and does not move any QuickFurno Core Automation credential into Jarvis.

QuickFurno Core remains the final authority. A model provider produces drafts and recommendations, never a business decision. QuickFurno Core Automation executes only approved commands and keeps its own credentials.

### Must not

- **Be the source of business truth.** Not for leads, clients, vendors, assignments, packages, wallets, payments, or campaigns. Not permanently, not temporarily, not "just as a cache."
- **Directly mutate QuickFurno Core state.** No write path into business records exists or may be built.
- **Directly call communication or advertising providers.** Not WhatsApp, SMS, email, voice, CRM, Google Ads, Meta Ads, or any other **execution** provider.
- **Hold execution or integration provider credentials.** It has none and must never be given any. The single narrow model-inference exception is defined above and is confined to an executable process boundary.
- **Call QuickFurno Core Automation.** Execution intents reach QuickFurno Core Automation from QuickFurno Core, after authorization.
- **Authorize anything**, including its own recommendations. Hosting the approval **interface** is not holding the approval **authority**: a button click inside Jarvis is a request, not a decision.
- **Locally mark an action as approved** before QuickFurno Core's authoritative response arrives. No optimistic approval state, ever ([ADR-0007](../archive/decisions/ADR-0007-founder-approval-interface-and-authority.md)).
- **Directly invoke WhatsApp APIs, or directly connect to telephony or SIP providers.** No integration, no credential ([ADR-0008](../archive/decisions/ADR-0008-controlled-communication-capability.md)).
- **Store execution or integration provider credentials.** Nor persist a model-inference credential: the one permitted credential is held in process memory for the run and written to no store, no event, and no database.
- **Independently authorize communication**, including communication the founder asked for. The founder's instruction is an input; Core still validates, and **may refuse it**.
- **Bypass consent, opt-out, do-not-contact, quiet-hour, identity, risk, or attempt-limit controls.** These are enforced by QuickFurno Core. Jarvis's derived view of consent is a courtesy check, never a permission — and never authoritative in either direction.
- **Claim delivery, call completion, or success before authoritative execution results return.** `execution submitted` is not `provider accepted`, and neither is `delivered`. A **Call** or **Send WhatsApp** button initiates the governed flow; **the action is not delivered or completed merely because the button was clicked.**
- **Override Riya's or Anisha's domain ownership without recording the routing reason.**
- **Move money, adjust a wallet, alter a package, or change a payment** — by any path, direct or indirect.
- **Assign or reassign a vendor.** It may reason about matching readiness and vendor suitability, may *notice* dissatisfaction, may *carry* a client's explicit confirmation, and may *ask* Core to reassign. **Choosing the vendors is Core's**, and the batch policy above — three, then at most three more, six per lead-category, ever — is Core's to enforce. Structurally: an assignment batch has no shape in which an agent could name a vendor.
- **Create a lead, including a linked lead.** A cross-category need becomes a **new lead** with independent identity, consent, verification, scoring, and matching — and **Core creates it**; Jarvis identifies the need and asks. The tempting shortcut, widening the existing lead to add a category, is forbidden because it fails three ways at once: the vendor cap becomes meaningless, consent and verification are silently inherited, and the audit trail forks. A kitchen requirement reaching vendors on a wardrobe's consent is precisely what the separation exists to prevent.
- **Create parallel consent, preference, suppression, STOP/START, or delivery state.** Not a consent flag, not a suppression list, not a cached eligibility answer, not a "we think this one was delivered" field. All of it belongs to the **QuickFurno Communication Core** (above). This is enforced rather than requested: a communication request contract has no consent field, and the schema is strict, so one cannot be added.
- **Hold authoritative memory.** Agent memory is derived, isolated, minimal, rebuildable, and **non-authoritative by construction** — the non-authoritative and rebuildable properties are literals, and their opposites do not parse. A persistent, agent-owned store of business facts is, however it is described, a second copy of Core's data that drifts and that an agent will eventually reason from in preference to the truth. **QuickFurno truth overrides memory, always** ([ADR-0016](../archive/decisions/ADR-0016-agent-memory-and-learning-boundaries.md)).
- **Rewrite its own prompts, policies, or production configuration.** An agent that could raise or lower its own approval threshold would be an agent that could authorize itself, one indirection removed.
- **Make data training-eligible.** Nothing becomes training data automatically. Eligibility exists only as an explicit decision by a named human or a named, versioned policy, against complete provenance, with a stated purpose limitation — and **sensitive personal data is never eligible, under any approval**.
- **Enforce or bypass policy.** Policy is Core's.
- **Store private model chain-of-thought.**
- **Create authority by creating an artifact.** Producing a recommendation, however urgent, confident, or well-evidenced, changes nothing until Core authorizes it.

---

## QuickFurno Core Automation

### Owns

- The mechanics of execution: provider integration, transport, retry behavior, and its own workflow definitions.
- **Execution provider credentials.** Every credential that buys a real-world effect lives here, not in Jarvis.

### May

- Receive authorized execution intents dispatched by QuickFurno Core.
- Validate an intent before acting: authenticity, integrity, bounds, and expiry.
- Execute the action described by a valid, unexpired, authorized intent — and nothing beyond it.
- Integrate with approved providers: WhatsApp, SMS, email, voice, CRM, Google Ads, Meta Ads, and others as approved.
- Retry within an idempotent, bounded retry policy.
- Send failures to dead-letter handling.
- Report execution results back to QuickFurno Core.

### Must not

- Accept an execution intent from QF Jarvis, or from anywhere other than QuickFurno Core's authorized dispatch.
- Execute an expired intent.
- Execute outside the bounds an intent specifies — different recipient, different amount, different provider, broader scope.
- Decide *whether* an action should happen. That decision was made before the intent existed.
- Originate business state or write authoritative state anywhere other than by reporting results to Core.
- Interpret, expand, or "helpfully" adjust an intent.

---

## External providers

### Own

- Delivery of the real-world effect: the message sent, the call placed, the budget changed, the record written.
- Their own delivery status and provider-side records.

### May

- Accept authenticated requests from QuickFurno Core Automation.
- Return delivery status, callbacks, and webhooks.

### Must not

- Be treated as a source of business truth. A provider's view of a delivery becomes truth only once QuickFurno Core has recorded the execution result.
- Be called by QF Jarvis. Ever. This section is about **execution** providers — the ones that deliver the real-world effect. A model-inference provider is not one of them: it returns a draft, and Jarvis reaches it through the governed model gateway under the conditions set out in [§ QF Jarvis → Two kinds of provider credential](#two-kinds-of-provider-credential).
- Be trusted implicitly on callback. Provider callbacks cross a trust boundary and are verified ([trust-boundaries.md](./trust-boundaries.md)).

---

## Human approvers

### Own

- Authorization judgment, delegated to them by QuickFurno Core's policy.
- Accountability for the decisions they make. Every approval is attributable.

### May

- Approve, reject, or request changes on a recommendation, within their delegated limits.
- Escalate anything, at any time.
- Block an action or an automation promotion on policy, security, or privacy grounds.
- Override or revoke a policy-automated action class.

### Must not

- Approve outside their delegated limits. Money, wallet, package, payment, and ad-spend actions require stronger approval, escalating to the founder or an administrator with explicit authority.
- Have their approval inferred from silence. An unactioned recommendation expires; it does not auto-approve. There is no timeout-to-yes anywhere in this system.
- Be bypassed by an agent, however confident.

---

## Money, specifically

Because money is where boundary erosion does the most damage, it gets its own statement.

| Concern | Owner | Jarvis's maximum involvement |
| --- | --- | --- |
| Wallet balance | QuickFurno Core | Read a derived view; recommend a recharge conversation |
| Wallet debit or credit | QuickFurno Core | None |
| Package eligibility and state | QuickFurno Core | Recommend that a package is worth discussing |
| Package purchase | QuickFurno Core | None |
| Payment | QuickFurno Core | None |
| Ad spend and budget change | QuickFurno Core authorizes; QuickFurno Core Automation executes at the provider | Recommend a budget shift, with evidence |
| Lead assignment (which consumes vendor value) | QuickFurno Core | Assess matching readiness; explain; flag |

Every money-related action requires stronger approval than a low-risk one, per [execution-governance.md](./execution-governance.md).

---

## The four edges that do not exist

These are worth stating as prohibitions rather than omissions, because each is a shortcut somebody will eventually be tempted to take:

1. **QF Jarvis → execution provider.** There is no direct integration and no credential. Not WhatsApp, SMS, email, voice, telephony, CRM, advertising, payment, or any vendor or client operational system.
2. **QF Jarvis → QuickFurno Core Automation.** There is no dispatch path. Intents come from Core.
3. **QF Jarvis → QuickFurno business state.** There is no write path.
4. **Agent → approval.** No agent authorizes, including Jarvis the coordinator.

Introducing any of these is a boundary violation. It requires a superseding ADR and an explicit decision by the business owner — not a code review comment, and not a sprint deadline.

**The one edge that does exist, and its price.** `QF Jarvis → model-inference provider` is a real, governed edge, added deliberately through exactly that process: ADR-0046, ADR-0060, ADR-0062 and ADR-0064, each with an explicit owner decision. It is narrow on purpose — it buys a draft, holds its credential only at an executable process boundary, and confers no execution authority whatsoever. It is not precedent for edge 1: an inference credential cannot send, call, pay, or write, and no reading of this section may be used to move an execution credential into Jarvis.
