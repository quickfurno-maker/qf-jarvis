# WO-A7 — Meta App Review submission pack

Status: DRAFT — NOT SUBMITTED — do not record an unimplemented flow or claim a permission is already approved.

Owner scope: QuickFurno vendor enquiries through Instagram and Facebook. Staff may make an individually permitted first contact manually in the native platform. Aarohi continues only a valid inbound conversation and guides interested businesses toward the verified registration channel. LinkedIn remains manual, outside this Meta integration. No bulk or cold API DMs, discovery, scraping, automated follower contact, ad management, posting, or cross-channel marketing consent.

## Review form — proposed app description

Use this text only after the implementation and recorded test flow match it.

> QuickFurno is a home-services marketplace in India. Our internal staff workspace helps our team answer businesses that contact our Facebook Page or Instagram professional account. Staff can read an incoming conversation and respond to questions about joining QuickFurno, using the connected business account. A controlled assistant can prepare or help with replies; our system checks the current conversation permission, opt-out status and manual takeover before any reply is delivered. We use the messaging permissions only to receive and respond to people in these authorized conversations. The business can disconnect its connected asset, and a person can ask us to stop contacting them. We do not use the messaging APIs for unsolicited first contact, bulk advertising, social profile harvesting or posting content. Registration is completed on QuickFurno's official vendor signup page, with approval and purchasing handled separately.

If the reviewed version is staff-only, replace the assistant sentence with: "Our staff review incoming messages and write or review a response before sending it." Do not describe autonomous continuation until it is implemented and reviewed.

## Permission request matrix — choose the implemented product

| Permission                         | Request only if used                                                                        | Reviewer demonstration                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| pages_messaging                    | Facebook Messenger inbound and replies using an authorized Page                             | Send a test inbound Messenger message; show its conversation in VOX; reply from the connected Page; show recipient receipt.    |
| pages_manage_metadata              | Page webhook subscription/management where required by the selected endpoint and login flow | Connect the test Page, show subscription state and an actual incoming event; disconnect/revoke and verify no further handling. |
| pages_show_list                    | Only if the app actually lists Pages available to the signing-in business user              | Show the authorized asset picker and selection; no unrelated Pages accessed.                                                   |
| pages_read_engagement              | Only if an actual chosen Page conversation/read endpoint requires it                        | Demonstrate that exact read-backed UI and explain why messaging access alone is insufficient.                                  |
| instagram_business_basic           | Instagram API with Instagram Login, only for the connected professional-account identity    | Show authorized professional account connection and the exact account shown in VOX.                                            |
| instagram_business_manage_messages | Instagram API with Instagram Login, inbound conversation and reply                          | Show test Instagram inbound, matching VOX conversation and reply received on Instagram.                                        |
| instagram_basic                    | Alternative: Instagram API with Facebook Login, linked professional account                 | Show the linked Instagram professional account as the authorized asset.                                                        |
| instagram_manage_messages          | Alternative: Instagram API with Facebook Login, messaging use                               | Show the same complete Instagram messaging flow using that actual API.                                                         |

Do not request both Instagram permission families by default. Confirm the implemented login flow, app type, product and current Graph API version against the App Dashboard and actual calls. For Instagram through Facebook Login, confirm the necessary Page permissions for the exact endpoint; the Page Conversations documentation identifies Page metadata and linked account requirements. For a new Instagram-only flow, Instagram Login uses graph.instagram.com and the instagram_business_* family. If there is no asset picker or optional read endpoint, omit its permissions. Request Advanced Access only for functionality actually needed outside app-role accounts. Do not ask for publishing, comments, ads, insights or broader business-management permissions unless a separate implemented use case requires review.

## Permission justification text (submit only selected, implemented rows)

**pages_messaging:** We receive messages initiated by people to our connected business Page and allow our authorized staff workspace to respond in that conversation. The permission is necessary to receive the message and deliver the response from the same Page. The attached recording demonstrates both directions and the exact connected Page.

**pages_manage_metadata:** We use this permission to manage the connection/subscription for the authorized Page so incoming messaging events can reach our workspace. The recording shows connecting the Page and receiving its event. We do not use it to manage unrelated content.

**pages_show_list (conditional):** The signed-in business user chooses the Page they manage from a list of Pages available to them. We use the selected asset to configure only that business's connection.

**pages_read_engagement (conditional):** Fill in the exact required endpoint and observed UI after Codex confirms the implementation. If not needed, omit this request.

**instagram_business_basic OR instagram_basic:** We identify the authorized Instagram professional account connected by the business user so the workspace can display the correct connected account and keep its conversations separate.

**instagram_business_manage_messages OR instagram_manage_messages:** We receive messages that users initiate with the connected professional account and respond to their registration questions within permitted conversation boundaries. The recording shows the incoming message, corresponding workspace thread and response on the same Instagram account.

## App verification instructions (completion required)

Claude/Codex must fill these from the actual review environment, not invent a URL, test account, app ID or access status.

- Review environment HTTPS URL: [VERIFIED REVIEW URL].
- Meta app name/ID and selected test app if used: [FROM APP DASHBOARD].
- Actual login method and reviewer-access procedure, including a dedicated least-privilege test staff account: [SUPPLY VIA OFFICIAL META REVIEW FORM ONLY].
- Connected test Facebook Page and Instagram professional account: [AUTHORIZED TEST ASSETS].
- Approved reviewer-visible workspace navigation/button labels: [MATCH ACTUAL UI].
- Privacy policy and data-deletion request/status URLs: [PUBLIC VERIFIED URLS].
- Record actual endpoint/permission mapping and one test receipt per requested permission. Never share an owner password, MFA seed, access token, app secret, webhook verification token or production credential in Git, video or chat.

Test instructions to finalize after the UI exists:

1. Sign in to the review workspace using the provided dedicated test account. Open the connected account screen and select the authorized test asset.
2. From the designated test social account, send the sample question "How can my business join QuickFurno?" to the selected Page or Instagram profile.
3. Open the staff conversations view. Select the matching new message. Check its origin and time.
4. Prepare and review a reply in that thread. Send using the actual permitted staff action. Confirm receipt on the same social account. No first-contact API request is used.
5. Send "STOP" from the test social account. Verify the opt-out indicator and refusal of additional promotional or automated contact.
6. Use manual takeover to demonstrate that the assistant cannot send while a staff member owns the thread. Demonstrate expired-window refusal using a reviewed test fixture (clearly labeled, not staged as a real live event).
7. Disconnect the test asset using the implemented control; confirm subsequent access/handling is refused. Demonstrate the privacy/deletion route using test data, if requested.

## Policy and security gates before submission

- Meta's ordinary messaging window is 24 hours. Use that conservative limit for this implementation; Meta's September 2026 changelog describes an up-to-seven-day window for certain ad-originated conversations, but this work order neither requests nor implements that exception. Do not use tags to extend ordinary promotional replies.
- Core verifies the actual connected Page/account and permitted thread, fresh user-initiated message, current conversation window, STOP, suppression and manual takeover immediately before a provider reply. Never infer consent to another channel from a social conversation.
- HTTPS verification handshake validates the configured token and echoes the challenge only when valid. Validate the Meta event's X-Hub-Signature-256 using the raw request body and app secret before parsing; constant-time comparison, exact object/account allowlist, replay/deduplication and bounded payloads. Core owns these checks; no implementation is changed in this documentation PR.
- Review use of message data with privacy counsel/owner. Minimize data to the connected conversation and authorized account; role-based access and purpose-limited retention, deletion, revocation and audit. No social data scraping, enrichment, training, unrelated profiling or cross-channel promotion. If AI assistance is enabled, demonstrate the exact actual data-minimization and vendor disclosure/control posture; do not claim data processing terms not verified by the CTO.
- Confirm Business Verification, required access level, app settings, valid policies and actual accessible test flows. If the review environment is inaccessible or the feature is unimplemented, HOLD the submission.

## Official references (checked 12 December 2026)

- App Review introduction: https://developers.facebook.com/docs/resp-plat-initiatives/app-review/introduction
- Screen recordings: https://developers.facebook.com/docs/app-review/submission-guide/screen-recordings
- Common mistakes: https://developers.facebook.com/docs/app-review/submission-guide/common-mistakes
- Instagram messaging platform: https://developers.facebook.com/documentation/business-messaging/instagram-messaging
- Instagram Login permission changes: https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/
- Instagram messaging changelog and 2026 ad-origin exception: https://developers.facebook.com/documentation/business-messaging/instagram-messaging/changelog/
- Messenger messaging window: https://developers.facebook.com/docs/messenger-platform/send-messages/
- Page conversation requirements: https://developers.facebook.com/docs/graph-api/reference/page/conversations
- Webhook verification and event signatures: https://developers.facebook.com/docs/graph-api/webhooks/getting-started/
- Page webhook installation: https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages/

## Handover

This is a review text package, not evidence of a running feature. Actual account connection, verified inbound/outbound test, reviewer access, permission list, data-handling/retention and deletion checks, owner approval and screencast capture are pending Core/VOX and CTO. No Meta app changes, credentials, review submission, recording, live messaging or rollout performed.
