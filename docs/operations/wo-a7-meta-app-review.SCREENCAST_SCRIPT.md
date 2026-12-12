# WO-A7 — Meta App Review screencast script

Status: RECORD ONLY AFTER IMPLEMENTED TEST FLOW PASSES. Proposed script for real screen capture, not a simulated feature demo. English UI and narration. Use dedicated authorized test accounts and synthetic messages; hide notifications, unrelated threads, tokens, secrets and personal records. Record separate videos per permission group as the App Dashboard requires. Start logged out and show the entire actual login/asset selection flow.

## Video A — Facebook Page messaging

| Suggested segment | Screen action (actual UI only)                                                                                                    | Narration                                                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 00:00-00:20       | Logged-out review workspace; sign in with dedicated test staff identity.                                                          | "This is QuickFurno's authorized staff workspace. I am signing in as the dedicated review user."                                                   |
| 00:20-00:50       | Connect/select authorized test Page using implemented login/asset consent flow. Show Page selection if present.                   | "I am connecting the business Page I manage. The app accesses only the selected asset. This permission is used to receive messages for that Page." |
| 00:50-01:15       | On the test user's Messenger account, initiate a conversation with the selected Page. Send "How can my business join QuickFurno?" | "The person starts the conversation by contacting the business Page. The app does not initiate a cold message."                                    |
| 01:15-01:45       | Show actual inbound notification and matching VOX thread. Show Page/source and timestamps without private identifiers.            | "The incoming message appears in the workspace under the connected Page. Our staff can read the registration question."                            |
| 01:45-02:15       | Review a reply, then use the actual staff send control within the permitted conversation window.                                  | "The reply is reviewed and sent in the same conversation. The system checks current authorization and contact restrictions."                       |
| 02:15-02:35       | Show actual received reply in Messenger.                                                                                          | "The test user receives the reply from the connected business Page."                                                                               |
| 02:35-03:10       | Test STOP, opt-out indicator and refused further contact; manual takeover if implemented.                                         | "The person can ask us to stop. Suppression prevents further promotional or automated contact. A staff takeover also prevents automated replies."  |
| 03:10-03:35       | Disconnect/revoke the test Page, show actual state and refusal.                                                                   | "The business can disconnect this asset. The workspace will no longer use this connection."                                                        |

Include separate Page picker and webhook connection evidence if requesting pages_show_list or pages_manage_metadata. If a Page conversation endpoint requires pages_read_engagement, show the actual read-backed feature and include it in the corresponding permission-specific clip. Do not request a permission whose use cannot be reproduced.

## Video B — Instagram professional-account messaging

| Suggested segment | Screen action (actual UI only)                                                                                          | Narration                                                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 00:00-00:25       | Log out, then sign in to the review workspace.                                                                          | "I am signing in to the QuickFurno review workspace."                                                                                                       |
| 00:25-00:55       | Actual implemented Instagram Login OR Facebook Login connection. Show selected professional account and consent screen. | "I am connecting the Instagram professional account managed by this business. The workspace identifies this account and uses it for its own conversations." |
| 00:55-01:20       | From test Instagram account, send "I am interested in registering my business."                                         | "The user sends the first message to this professional account."                                                                                            |
| 01:20-01:45       | Show matching incoming thread in VOX, correct account and current message.                                              | "Our staff receive the user's question in the correct Instagram conversation."                                                                              |
| 01:45-02:15       | Review and send permitted reply; show receipt in Instagram.                                                             | "The reply answers the registration question. It is delivered only in the existing authorized conversation, not as a new API-initiated contact."            |
| 02:15-02:45       | Demonstrate STOP, suppression, manual takeover if implemented.                                                          | "The user can stop contact, and the assistant cannot bypass suppression or staff takeover."                                                                 |
| 02:45-03:10       | Demonstrate actual account disconnect and deletion request control, if applicable.                                      | "The business can remove this account connection and request deletion under the app's privacy process."                                                     |

## Optional separate security/policy clip (clearly test environment)

Show a synthetic expired-window turn and refusal without sending; if the fixture is simulated, label it explicitly. Show a real verified test event, then replay the same event through the reviewed test harness and show one retained message. Show rejection of tampered signature in the test environment; do not display secrets or raw sensitive content. Show privacy policy and data-deletion request/status pages as actually available.

## Final recording checklist

- Match the exact UI, button labels, selected login type and permission list to the review form.
- Show each actual permission-dependent action and its outcome, not slides or mocked screenshots.
- No automatic outreach, ads, cross-channel consent inference or unsupported message tags. If AI functionality is not active in the reviewed implementation, demonstrate staff-assisted messaging only.
- Each requested permission has reproducible steps and a recording. Supply the review credentials only in the official Meta review interface.
- CTO checks exact reviewed source/release, actual access and all test receipts before submission.

No recording or provider operation is performed by this PR.
