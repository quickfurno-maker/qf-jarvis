# AOS area coverage v2 — Core aggregate snapshot contract

Watch-only. No vendor acquisition action, notifications, outreach or execution authority. Core owns matching/eligibility and live-only population; JARVIS validates aggregates.

Use existing signed POST /api/internal/jarvis/aos-market-capacity, envelope protocol qfj.aos.market-capacity.read version 1, request signature domain qfj.aos.market-capacity.http.sig.v1. Response has exactly protocol, version, requestId and snapshot; bind requestId to request. Snapshot protocol is now qfj.aos.market-capacity.snapshot.v2. No radius or unmarked v1 fallback.

## Snapshot fields

- protocol: qfj.aos.market-capacity.snapshot.v2
- supplyBasis: SERVICE_AREAS_OR_WHOLE_CITY_V1
- population: LIVE_ONLY
- observedAt: canonical UTC ISO timestamp; windowDays: 90; vendorOpportunityPerLead: 3; responseEvidence: UNAVAILABLE (do not infer contact/response performance).
- coverage: {demandRows,excludedDemandRows,vendorRows,excludedVendorRows,assignmentRows,cellsTotal,cellsReturned,cellsTruncated}. Row counts are nonnegative safe integers. Demand/vendor row totals scanned include exclusions; assignmentRows is the qualifying assignment row count under the same live-only filter. cellsReturned equals array length, max 500, <=cellsTotal; cellsTruncated iff cellsTotal>cellsReturned.
- cells: strict aggregate objects with unique cellRef and unique canonical cityRef/localityRef/categoryRef triple.

Each cell includes cellRef,cityRef,localityRef,categoryRef (canonical refs), demand7d,demand30d,demand90d (nonnegative safe integer monotonic windows), registeredSupply,eligibleSupply,activeSupply,creditReadySupply (nonnegative safe integers), threeVendorFillRate (finite number 0..1), and:

```json
"supplyBreakdown": {
  "selectedAreas": {"registeredSupply": 2, "eligibleSupply": 1, "activeSupply": 1, "creditReadySupply": 1},
  "wholeCity": {"registeredSupply": 3, "eligibleSupply": 2, "activeSupply": 2, "creditReadySupply": 1}
}
```

Synthetic example totals are 5,3,3,2. Each total equals both disjoint groups summed. eligible and active <= registered; creditReady <= eligible. Each cell registeredSupply <= vendorRows-excludedVendorRows. No personal IDs, coordinates, radius or extra fields.

## Core computation

Use canonical vendor-selected service areas (editable defaults) or explicit whole-city coverage, plus matching service/category. Whole-city vendors count once in each covered city locality/category cell, never also in selectedAreas. Selected-area vendors count once per matching cell after deduplication. Counts are distinct vendors, not membership rows. Never infer whole-city from missing choices or historical radius. Include live-only demand; exclude test leads and nonqualifying assignments. Exclude archived, suspended and test vendors before all supply counts; enforce Core actual eligibility, including approval and applicable matching constraints. No invented policy or thresholds. Distance ordering stays in Core; the snapshot measures coverage, not distance.

## Compatibility and acceptance

A v1/radius or inconsistent/unknown-population snapshot is refused, not replaced with zeros. Until Core v2 exists, no new capacity assessment refreshes from this source; historical observations must retain their original timestamps. Coordinate rollout with Claude before activation. No change to authority, notification gates or vendor lane. Tests: apps/api/src/tests/aos-market-capacity-http.test.ts covers valid v2, rejected old source, totals, exclusions, duplicates, coverage and unknown fields. Core must independently test actual deduplication and filtered aggregates, including the archived/test-vendor regression. No Core implementation or real population verification in this JARVIS change.
