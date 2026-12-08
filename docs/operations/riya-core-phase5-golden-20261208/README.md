# Core PR #704 ? phase 5 golden fixtures

Synthetic offline-only scenarios. Core exclusively matches consented, non-held leads; Riya reports the bound Core snapshot and never invokes client-match-request. READY is not emitted by Core in this lane. All 11 scenario pairs passed the actual JARVIS material parser, deterministic specialist, and signed v4 writer against a mock HTTP transport with ephemeral test keys. Exactly one mock material read and one mock reply write, no model calls or matching endpoint calls. The mock ACK is not a Core execution receipt. No production data, network, DB, provider sends or lead assignments.

Fixed test clock: 2026-12-08T02:00:00.000Z. Request IDs follow the existing golden harness: material 11111111-1111-4111-8111-111111111111; reply 55555555-5555-4555-8555-555555555555. Reset the harness per scenario. All fixtures use a converted COMPLETE requirement, bound lead ID, current requirement/profile revisions, and empty immutable v4 sets/clears/no name. The exact reasonCode for PARTIALLY_MATCHED and MATCHED was not specified in the PR #704 report; those two fixture labels are synthetic placeholders, and the Riya wording branches only on the state and validated assignmentCount for them. If Core uses different reason strings, regenerate those material bodies with the actual strings; reply bytes are independent of those two reason codes. Assignment counts are recorded assignments (existing wire range 0-6), not a claim that more than three vendors are currently active or a promise of contact.

| Case          | State              | Reason                 | Assignment count | Draft                                                                                                                                                   |
| ------------- | ------------------ | ---------------------- | ---------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| held          | BLOCKED            | LEAD_HELD_FOR_TESTING  |                0 | Your registered request is on hold for testing. No professionals have been assigned.                                                                    |
| not-started   | BLOCKED            | MATCHING_NOT_STARTED   |                0 | Your request is registered. Matching has not started.                                                                                                   |
| in-progress   | BLOCKED            | MATCHING_IN_PROGRESS   |                0 | Your request is registered. We are checking for eligible professionals. No professionals have been assigned yet.                                        |
| duplicate     | BLOCKED            | DUPLICATE_REQUEST      |                0 | Your request is registered. A duplicate request was identified, so no new matching attempt has been started for it.                                     |
| paused        | BLOCKED            | AUTO_ASSIGNMENT_PAUSED |                0 | Your request is registered. Automatic matching is currently paused.                                                                                     |
| manual-review | BLOCKED            | MANUAL_REVIEW          |                0 | Your request is registered. It needs manual review before matching can proceed.                                                                         |
| waiting       | WAITING_FOR_SUPPLY | NO_ELIGIBLE_VENDORS    |                0 | Your request is registered. There are no eligible professionals available for this request at the moment.                                               |
| partial-one   | PARTIALLY_MATCHED  | PARTIALLY_MATCHED      |                1 | Your request is registered. One professional assignment is recorded so far. You choose whether to proceed with any quote you receive.                   |
| partial-two   | PARTIALLY_MATCHED  | PARTIALLY_MATCHED      |                2 | Your request is registered. Two professional assignments are recorded so far. You choose whether to proceed with any quote you receive.                 |
| matched-three | MATCHED            | MATCHED                |                3 | Your request is registered and matched. There are 3 professional assignments recorded for it. You choose whether to proceed with any quote you receive. |
| matched-six   | MATCHED            | MATCHED                |                6 | Your request is registered and matched. There are 6 professional assignments recorded for it. You choose whether to proceed with any quote you receive. |

| File                                        | Bytes | SHA-256                                                          |
| ------------------------------------------- | ----: | ---------------------------------------------------------------- |
| held.material-v2.response.json.txt          |  2529 | 462bbf46f13e8b25cde40f9705f44181b76b3d74f891c9747b05a24a3121e075 |
| held.reply-v4.request.json.txt              |   880 | d339149f1de5e5937f1f3e4d65f4c8aa11e2c3c3822bb34fe1ca8febfd69ab03 |
| not-started.material-v2.response.json.txt   |  2528 | 4cb30352b42a6cbd4e159a872f252a7418346a9c8acf253a59fbea4e25b39e4f |
| not-started.reply-v4.request.json.txt       |   849 | 467fe74fdf823fe8d8ec5acf7c9bc9fd2e0a7acfb5cc12558124459f68e884d9 |
| in-progress.material-v2.response.json.txt   |  2528 | 33fc0c5ce0f7ccf69d25433fe0494bbd0e2040f1d5615a34559e736a865cbba3 |
| in-progress.reply-v4.request.json.txt       |   908 | 1a11d3dc87f164647183cd9756e8fc07f7aaaf7b5e42e37a16d5e69d0a96c146 |
| duplicate.material-v2.response.json.txt     |  2525 | b266d9943b1db7ee0ffb708c2c1f70f41ea74ecf693bebb40fcf387f2b849e6c |
| duplicate.reply-v4.request.json.txt         |   911 | 02b9dd982f4c8f3d1657405d0189f6d108d6b3f15e6f2c3136aabe1f3d652bb0 |
| paused.material-v2.response.json.txt        |  2530 | 3fabd1ba81ea05566e024c7b31aee3400f672d7b9a00a54b482100f3a0c4a732 |
| paused.reply-v4.request.json.txt            |   863 | 44b1777158fc32bd99e19a58bea3a5ae4915a377607505a4829d98f0099df3fa |
| manual-review.material-v2.response.json.txt |  2521 | 0e31a9b6770282468ebc0bfe09c9fb133cd3d59543d648a2c1c06e51e918c28c |
| manual-review.reply-v4.request.json.txt     |   875 | 1061e406f149bae2e189a3ec4f87c6929b81becad9fb98378257e4a12a99f49a |
| waiting.material-v2.response.json.txt       |  2538 | aca7556ce98f2cce334341d936416c63f6feb91844789a98c952df11c203bcf8 |
| waiting.reply-v4.request.json.txt           |   901 | ab3b99e076af0a2ef60b97803a1da72843e0a46036f4eb4b3106e9a8960aaf44 |
| partial-one.material-v2.response.json.txt   |  2535 | c94d79e2f3753e7572b1c399e674e805e1277b3ad79c4807e68e9a65f47a3a17 |
| partial-one.reply-v4.request.json.txt       |   929 | 603bba99196b8799d2a24bd3914ef345dd25cf78e4b39ab15be50f93c0ae3ed3 |
| partial-two.material-v2.response.json.txt   |  2535 | b6fb53a2a5e632b66b2e5d7097a38d3fc6175ebf015e1483bb13281831fa0411 |
| partial-two.reply-v4.request.json.txt       |   931 | 87dafa52726335cda5624797d77e4847c3d7f9039ad46b8c942ffffad69bd4f7 |
| matched-three.material-v2.response.json.txt |  2515 | a0601c6c6327c057437f0119b70d6f79722f9fa826084f1d27aee6ee59334e88 |
| matched-three.reply-v4.request.json.txt     |   947 | e442b6c4fdf5582db3a05ea4107837664005d4eb1c4c557b25edbde268bb97d0 |
| matched-six.material-v2.response.json.txt   |  2515 | 458b1b828f03ce5e37c12e441bb3e10e7efd626607a8d6b8c5cab717bd4ccd65 |
| matched-six.reply-v4.request.json.txt       |   947 | ef58926673b3aca194fa22eaf0d3ab0f0e3c1efa6ce6b9a0300cc67574468c19 |

The original eight phase-4 fixture files remain unchanged. The ten real test-phone conversations use only LEAD_HELD_FOR_TESTING; the other outcomes here are offline contract coverage, not an authorization to unhold leads or enable matching. All fixture JSON bodies are exact UTF-8 with no BOM or trailing newline.
