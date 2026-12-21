# BU Blood Bank Email Template Guide

Status: **LOCAL IMPLEMENTATION GUIDE — NO HOSTED TEMPLATES OR LIVE EMAILS**

No hosted Brevo/Firebase console was accessed, no live email was sent, and no deployment was performed.

## 1. Email architecture

### Application notification email

1. A Firestore transaction creates a notification and, only when the recipient is Firebase-email-verified and has opted into email, an outbox record.
2. The outbox stores `userId` and `notificationPath`; it does not duplicate event content.
3. The separate notification worker rechecks the Auth identity, profile, notification, and current preferences before delivery. Non-membership notices require approved membership; a membership lifecycle email is allowed only for a recognized event whose expected status still matches the profile.
4. The worker selects a localized template from the notification type and an allowlisted English title.
5. The worker sends rendered `subject`, `textContent`, and `htmlContent` directly to Brevo's SMTP email API.

The worker does not send notification messages, metadata, related record IDs, request details, or contact details. Users sign in to review details in the application.

### Authentication email

The frontend calls Firebase Auth `sendEmailVerification` and `sendPasswordResetEmail` from [auth-form.tsx](../src/components/auth/auth-form.tsx). Firebase Authentication owns and sends these native action emails. Configure their content and approved action URLs in Firebase Console.

The separate verification service has a Brevo sender and `POST /send-verification-email`, but the application has no call site for this endpoint and no runtime use of `NEXT_PUBLIC_VERIFICATION_API_URL` was found. Do not connect this service as a second verification sender unless that architecture is separately reviewed. Its Firebase token, origin, disabled-account, and rate-limit checks remain in place. Delivery now additionally requires an explicit mode, and test mode permits sends only to the exact recipient allowlist for the matching staging-marked Firebase project.

### Verification service behavior

The existing service is a separate Node >=20 Express process. It exposes `GET /health` and `POST /send-verification-email`. The send endpoint requires a Firebase bearer ID token, verifies it with revocation checking, rejects disabled or email-less accounts, and returns without sending if the address is already verified. It applies a limit of three sends per UID and thirty per IP per 15 minutes. Its `APP_ORIGIN` is an exact HTTP(S) origin allowlist. It generates a Firebase Auth verification link and sends it through Brevo.

It requires `APP_ORIGIN`, `FIREBASE_PROJECT_ID`, and `EMAIL_DELIVERY_MODE`. Disabled mode starts without Brevo credentials and blocks sends. Test mode requires `EMAIL_RECIPIENT_ALLOWLIST`, an `EMAIL_TEST_PROJECT_ID` matching the staging-marked `FIREBASE_PROJECT_ID`, and Brevo credentials. Live mode requires literal `EMAIL_LIVE_SENDS_ENABLED=true`, a non-staging project ID, and Brevo credentials. Firebase Admin credentials may be supplied as the paired `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`, or omitted together to use Application Default Credentials. `PORT` defaults to 10000 and `BREVO_SENDER_NAME` defaults to `BU Blood Bank`. The service has not been wired into the frontend; Firebase Auth's native verification and password-reset flows are unchanged.

## 2. Actual event, payload, recipient, and preference mapping

The transactional notification sources are [request-operations.ts](../src/services/firestore/request-operations.ts), [donation-operations.ts](../src/services/firestore/donation-operations.ts), [community-operations.ts](../src/services/firestore/community-operations.ts), [registration-provisioning.ts](../src/services/firebase/registration-provisioning.ts), and [profile-operations.ts](../src/services/firestore/profile-operations.ts). Notification and outbox writes share the same Firestore transaction as the underlying registration or moderation change.

| Event title(s) | Type / recipient | Source payload and fields | Email preference / delivery |
|---|---|---|---|
| `Blood request submitted` | `request`; requesting member | Notification type/title/message, `relatedEntityType=blood_request`, request ID as `relatedEntityId`, dedupe key; outbox `userId` and `notificationPath` | Firebase-verified email, global `emailEnabled`, and `bloodRequestEnabled` must be true. |
| `New blood request awaiting review` | `request`; approved admins returned by the request workflow | Same notification fields; email body deliberately omits requester, patient, hospital, and request details | Same request email preferences. |
| `Blood request approved`; `Blood request not approved` | `request`; requester | Same fields; a private review note can exist in the source record but is not passed to the renderer | Same request email preferences. |
| `Critical blood request`; `Urgent blood request`; `Blood request near your preferred location` | `request`; eligible preliminarily matched donor | Source message can contain blood group, units, hospital, and location; notification also includes request ID | Same request email preferences. The email omits all match/request data and states that a preliminary match is not a clinical decision. |
| `Donor response received` | `request`; requester | Response notification and request ID; donor response/contact details stay in the application | Same request email preferences. |
| `Blood request fulfilled`; `Blood request cancelled`; `Blood request expired` | `request`; requester, matched donors, and assigned moderators as applicable | Status title/message, request ID; expiration is produced by the worker's scheduled request-expiration workflow | Same request email preferences. |
| `Blood request status changed` | `request`; requester for workflow status changes | Status title/message, request ID; status metadata may be present | Same request email preferences. |
| `Request assigned to you` | `request`; assigned approved moderator | Assignment notice and request ID | Same request email preferences. |
| `Moderator assigned to your request`; `Moderator accepted your request` | `request`; requester | Assignment state and request ID | Same request email preferences. |
| `Donation received` | `donation`; submitting member | Notification title/message, donation ID as `relatedEntityId` | Firebase-verified email, global `emailEnabled`, and `donationEnabled` must be true. |
| `New donation awaiting verification` | `donation`; approved admins returned by the donation workflow | Review-queue notice and donation ID; proof, member, and hospital data are not required by the email | Same donation email preferences. |
| `Donation approved`; `Donation not approved` | `donation`; record owner | Review result and donation ID; `adminNote` is not included in the email | Same donation email preferences. |
| `Membership application received` | `membership`; newly registered applicant | Created with the pending profile, donor profile, and email-index document in the registration transaction. Notification includes `metadata.status=pending`; no client-supplied role/status is trusted. | Global `emailEnabled` is required along with Firebase-verified email. New applicants currently cannot edit preferences before approval and default to email off, so this event is normally not emailed and is not an email verification message. The notification-list service is approved-member-only; pending applicants use the membership-pending screen for current status. |
| `Membership approved`; `Membership rejected`; `Membership suspended`; `Membership restored`; `Membership status updated` | `membership`; member whose access status changed | Created only when status actually changes, in the same authorized admin transaction as the profile and audit update. `metadata.status` records the resulting status and is used only for stale-event authorization. | Firebase-verified email and global `emailEnabled` are required. No membership-specific category toggle exists. A queued status email is sent only if the current profile still has the event's expected status. |
| `Post approved`; `Post not approved` | `system`; community-post author | Localized in-app notification with post ID | The current producer does not stage an email outbox record. A matching renderer template does not make it an active email flow. |
| Campaign/system announcements, `New membership application`, donation review-note events, password/login security events | None currently produced by an active application workflow | Some title strings exist in translation helpers or schemas, but no current producer was found for these event names | No normal email delivery. Do not treat translated titles or generic type templates as event producers. |

### Common event and worker payload

Application notifications can contain `userId`, `type`, `title`, `titleBn`, `message`, `messageBn`, `relatedEntityType`, `relatedEntityId`, `dedupeKey`, `metadata`, read/dismissal flags, and timestamps. The outbox contains only `userId` and `notificationPath` plus processing state. The worker loads the canonical notification, then uses the trusted Firebase Auth identity, matching verified profile email, current membership status, notification preferences, and the recipient's own `fullName`.

The email renderer receives only the notification type, allowlisted title, saved locale, recipient name, and configured application origin. It never uses notification message text, arbitrary metadata, entity IDs, request/donation proof, patient/donor contact information, admin notes, hospital names, or locations. For membership events, resulting status metadata is checked before delivery but is not rendered.

Email is only staged when Firebase email verification is trusted and `emailEnabled` is explicitly true. Request and donation events also require their category toggle. The worker checks these preferences again immediately before sending. Membership and system have no individual category toggle. Pending, rejected, and suspended users cannot currently edit notification preferences; defaults are opt-out. The notification-list service itself requires approved membership, so pending applicants use the existing membership-pending screen. Public registration creates no admin notification, preventing registration attempts from flooding the admin inbox.

## 3. Firebase versus Brevo responsibilities

| Message | Owner | Current behavior |
|---|---|---|
| Email verification | Firebase Authentication | Native Firebase client SDK flow; configure Firebase templates and action URLs in Firebase Console. |
| Password reset | Firebase Authentication | Native Firebase client SDK flow; reset codes are not sent through Brevo. |
| Password changed confirmation | Unsupported | No event producer or sender found. |
| New login/security alert | Unsupported | No event producer or sender found. |
| Application notifications | Notification worker + Brevo | Only notifications that already have an eligible outbox record are sent. |
| Custom verification service | Separate Express service + Brevo | Not connected to the current frontend; keep separate unless intentionally activated. |

## 4. Template inventory and event-to-template behavior

The worker uses a shared responsive HTML layout and bilingual category templates:

| Notification type | English heading / body purpose | Bangla heading / body purpose | Producer status |
|---|---|---|---|
| `request` | Mapped known event title; directs recipient to review request status and notes that preliminary matches do not establish clinical eligibility | Equivalent localized copy | Active producers in request operations |
| `donation` | Mapped known event title; directs recipient to review the donation record | Equivalent localized copy | Active producers in donation operations |
| `membership` | Static lifecycle messages for application received, approval, rejection, suspension, restoration, and status reset | Equivalent localized copy | Registration and authorized member-access transactions |
| `campaign` | Generic community update | Equivalent localized copy | No campaign producer |
| `system` | Generic BU Blood Bank notice; known post-review titles are translated | Equivalent localized copy | Post-review currently creates in-app notifications only |

Membership lifecycle notifications are created only after successful registration or a real status change. Applicant email is normally unavailable because new accounts cannot opt into email before approval and their default preference is off. Campaign announcements, donation stories, password-changed confirmations, login alerts, and important system announcements are not active event integrations.

The renderer intentionally does not include notification messages, arbitrary title text, metadata, or related entity IDs. Membership status metadata is checked for current-state authorization but never rendered. Known event titles are selected from a static allowlist; unrecognized titles use a neutral category heading. This prevents patient/requester information, donor contact details, hospital/location strings, and record identifiers from leaking into email.

### Exact subject and body copy

The subject is the localized subject below followed by ` | BU Blood Bank`. The HTML and plain-text bodies use the corresponding localized body and a separately localized status badge.

| Type / stored title | Subject and body (English) | Subject and body (Bangla) |
|---|---|---|
| membership — `Membership application received` | **Membership application received.** Your membership application was received and is awaiting review. Email verification does not guarantee membership approval. | **সদস্যতার আবেদন জমা হয়েছে।** আপনার সদস্যতার আবেদন গ্রহণ করা হয়েছে এবং পর্যালোচনার অপেক্ষায় রয়েছে। ইমেইল যাচাই সদস্যপদ অনুমোদনের নিশ্চয়তা দেয় না। |
| membership — `Membership approved` | **Membership approved.** Your membership application has been approved. Sign in to access member features. | **সদস্যপদ অনুমোদিত হয়েছে।** আপনার সদস্যতার আবেদন অনুমোদিত হয়েছে। সদস্যদের সুবিধা ব্যবহার করতে সাইন ইন করুন। |
| membership — `Membership rejected` | **Membership application not approved.** Your membership application was not approved. Sign in to review your current membership status. Private review notes are not included in this email. | **সদস্যতার আবেদন অনুমোদিত হয়নি।** আপনার সদস্যতার আবেদন অনুমোদিত হয়নি। বর্তমান সদস্যতার অবস্থা দেখতে সাইন ইন করুন। ব্যক্তিগত পর্যালোচনা নোট এই ইমেইলে অন্তর্ভুক্ত নয়। |
| membership — `Membership suspended` | **Membership suspended.** Your membership has been suspended. Sign in to review your current membership status. Private review notes are not included in this email. | **সদস্যপদ স্থগিত করা হয়েছে।** আপনার সদস্যপদ স্থগিত করা হয়েছে। বর্তমান সদস্যতার অবস্থা দেখতে সাইন ইন করুন। ব্যক্তিগত পর্যালোচনা নোট এই ইমেইলে অন্তর্ভুক্ত নয়। |
| membership — `Membership restored` | **Membership restored.** Your membership has been restored. Sign in to continue using member features. | **সদস্যপদ পুনর্বহাল হয়েছে।** আপনার সদস্যপদ পুনর্বহাল করা হয়েছে। সদস্যদের সুবিধা ব্যবহার করতে সাইন ইন করুন। |
| membership — `Membership status updated` | **Membership status updated.** Your membership status has changed. Sign in to review the current status. | **সদস্যতার অবস্থা হালনাগাদ হয়েছে।** আপনার সদস্যতার অবস্থা পরিবর্তিত হয়েছে। বর্তমান অবস্থা দেখতে সাইন ইন করুন। |
| request — `Blood request submitted` | **Blood request submitted.** Your blood request was received. Sign in to review its current status and any next steps. | **রক্তের অনুরোধ জমা হয়েছে।** আপনার রক্তের অনুরোধ গ্রহণ করা হয়েছে। বর্তমান অবস্থা ও পরবর্তী করণীয় দেখতে সাইন ইন করুন। |
| request — `New blood request awaiting review` | **Blood request awaiting review.** A blood request is waiting for administrator review. Sign in to open the review queue. Requester and patient details are not included in this email. | **নতুন রক্তের অনুরোধ পর্যালোচনার অপেক্ষায়।** একটি রক্তের অনুরোধ প্রশাসকের পর্যালোচনার অপেক্ষায় রয়েছে। পর্যালোচনা তালিকা দেখতে সাইন ইন করুন। অনুরোধকারী ও রোগীর তথ্য এই ইমেইলে অন্তর্ভুক্ত নয়। |
| request — `Blood request approved` | **Blood request approved.** Your blood request was approved. Sign in to review its current status and coordination details. | **রক্তের অনুরোধ অনুমোদিত হয়েছে।** আপনার রক্তের অনুরোধ অনুমোদিত হয়েছে। বর্তমান অবস্থা ও সমন্বয়ের তথ্য দেখতে সাইন ইন করুন। |
| request — `Blood request not approved` | **Blood request not approved.** Your blood request was not approved. Sign in to review the current status and any next steps. | **রক্তের অনুরোধ অনুমোদিত হয়নি।** আপনার রক্তের অনুরোধ অনুমোদিত হয়নি। বর্তমান অবস্থা ও পরবর্তী করণীয় দেখতে সাইন ইন করুন। |
| request — `Blood request fulfilled` | **Blood request fulfilled.** The blood request has been marked as fulfilled. Sign in to review the record. | **রক্তের অনুরোধ পূরণ হয়েছে।** রক্তের অনুরোধটি পূরণ হয়েছে বলে চিহ্নিত করা হয়েছে। রেকর্ড দেখতে সাইন ইন করুন। |
| request — `Blood request cancelled` | **Blood request cancelled.** The blood request has been cancelled. Sign in to review its current status. | **রক্তের অনুরোধ বাতিল হয়েছে।** রক্তের অনুরোধটি বাতিল করা হয়েছে। বর্তমান অবস্থা দেখতে সাইন ইন করুন। |
| request — `Blood request expired` | **Blood request expired.** The blood request has expired. Sign in to review its final status. | **রক্তের অনুরোধের সময় শেষ হয়েছে।** রক্তের অনুরোধের সময় শেষ হয়েছে। চূড়ান্ত অবস্থা দেখতে সাইন ইন করুন। |
| request — `Blood request status changed` | **Blood request status updated.** The status of a blood request has changed. Sign in to review the current status. | **রক্তের অনুরোধের অবস্থা হালনাগাদ হয়েছে।** রক্তের অনুরোধের অবস্থা পরিবর্তিত হয়েছে। বর্তমান অবস্থা দেখতে সাইন ইন করুন। |
| request — `Critical blood request` | **Critical blood request.** A critical blood request is available. Sign in to review details. A preliminary match does not establish medical compatibility or donor eligibility. | **অত্যন্ত জরুরি রক্তের অনুরোধ।** অত্যন্ত জরুরি রক্তের একটি অনুরোধ রয়েছে। বিস্তারিত দেখতে সাইন ইন করুন। প্রাথমিক মিল চিকিৎসাগত সামঞ্জস্য বা দাতার যোগ্যতা নিশ্চিত করে না। |
| request — `Urgent blood request` | **Urgent blood request.** An urgent blood request is available. Sign in to review details. A preliminary match does not establish medical compatibility or donor eligibility. | **জরুরি রক্তের অনুরোধ।** জরুরি রক্তের একটি অনুরোধ রয়েছে। বিস্তারিত দেখতে সাইন ইন করুন। প্রাথমিক মিল চিকিৎসাগত সামঞ্জস্য বা দাতার যোগ্যতা নিশ্চিত করে না। |
| request — `Blood request near your preferred location` | **Nearby blood request.** A blood request may be near your preferred area. Sign in to review it; this email does not include location or requester details. | **আপনার পছন্দের এলাকার রক্তের অনুরোধ।** আপনার পছন্দের এলাকার কাছাকাছি একটি রক্তের অনুরোধ থাকতে পারে। দেখতে সাইন ইন করুন; এই ইমেইলে অবস্থান বা অনুরোধকারীর তথ্য নেই। |
| request — `Donor response received` | **Donor response received.** A donor has responded to the blood request. Sign in to review the response and coordinate safely. | **দাতার সাড়া পাওয়া গেছে।** রক্তের অনুরোধে একজন দাতা সাড়া দিয়েছেন। সাড়া দেখতে এবং নিরাপদে সমন্বয় করতে সাইন ইন করুন। |
| request — `Request assigned to you` | **Request assigned to you.** A blood request has been assigned to you for moderation. Sign in to review the request. | **আপনাকে অনুরোধটি বরাদ্দ করা হয়েছে।** মডারেশনের জন্য একটি রক্তের অনুরোধ আপনাকে বরাদ্দ করা হয়েছে। অনুরোধটি দেখতে সাইন ইন করুন। |
| request — `Moderator assigned to your request` | **Moderator assigned to your request.** A moderator has been assigned to your blood request. Sign in to review its status. | **আপনার অনুরোধে মডারেটর বরাদ্দ হয়েছে।** আপনার রক্তের অনুরোধে একজন মডারেটর বরাদ্দ হয়েছেন। অবস্থা দেখতে সাইন ইন করুন। |
| request — `Moderator accepted your request` | **Moderator accepted your request.** The assigned moderator has accepted your blood request. Sign in to review its status. | **মডারেটর আপনার অনুরোধ গ্রহণ করেছেন।** বরাদ্দকৃত মডারেটর আপনার রক্তের অনুরোধ গ্রহণ করেছেন। অবস্থা দেখতে সাইন ইন করুন। |
| donation — `Donation received` | **Donation record received.** Your donation record was received and is awaiting verification. Submission does not mean the record has been approved. | **রক্তদানের তথ্য জমা হয়েছে।** আপনার রক্তদানের তথ্য গ্রহণ করা হয়েছে এবং যাচাইয়ের অপেক্ষায় রয়েছে। জমা দেওয়া মানেই তথ্য অনুমোদিত নয়। |
| donation — `New donation awaiting verification` | **Donation awaiting verification.** A donation record is waiting for administrator verification. Sign in to open the review queue. Member and hospital details are not included. | **নতুন রক্তদানের তথ্য যাচাইয়ের অপেক্ষায়।** একটি রক্তদানের তথ্য প্রশাসকের যাচাইয়ের অপেক্ষায় রয়েছে। পর্যালোচনা তালিকা দেখতে সাইন ইন করুন। সদস্য ও হাসপাতালের তথ্য অন্তর্ভুক্ত নয়। |
| donation — `Donation approved` | **Donation record approved.** Your donation record has been verified. Sign in to review the updated record. | **রক্তদানের তথ্য অনুমোদিত হয়েছে।** আপনার রক্তদানের তথ্য যাচাই করা হয়েছে। হালনাগাদ রেকর্ড দেখতে সাইন ইন করুন। |
| donation — `Donation not approved` | **Donation record not approved.** Your donation record was not approved. Sign in to review its status and any next steps. | **রক্তদানের তথ্য অনুমোদিত হয়নি।** আপনার রক্তদানের তথ্য অনুমোদিত হয়নি। অবস্থা ও পরবর্তী করণীয় দেখতে সাইন ইন করুন। |
| system — `Post approved` | **Post approved.** Your community post has been approved. Sign in to review it. | **পোস্ট অনুমোদিত হয়েছে।** আপনার কমিউনিটি পোস্ট অনুমোদিত হয়েছে। দেখতে সাইন ইন করুন। |
| system — `Post not approved` | **Post not approved.** Your community post was not approved. Sign in to review its status. | **পোস্ট অনুমোদিত হয়নি।** আপনার কমিউনিটি পোস্ট অনুমোদিত হয়নি। অবস্থা দেখতে সাইন ইন করুন। |

`Post approved` and `Post not approved` are template mappings only; their current producer is in-app-only and does not create an email outbox job. `campaign` has a generic category fallback but no active event mapping or producer. Unknown titles are replaced with a neutral localized category heading. Unsupported notification types fail without sending.

## 5. Template data and language selection

Actual worker input is derived as follows:

- Recipient address: Firebase Auth identity, required to be enabled and email-verified; it must match the user's Firebase-verified profile email.
- Greeting: recipient's own `users/{uid}.fullName`, HTML-escaped.
- Category and known title: `notifications/{uid}/items/{notificationId}.type` and `.title`.
- Locale: `notificationPreferences/{uid}.locale`; `bn` selects Bangla. Missing or invalid values select English.
- Action URL: optional validated `APP_ORIGIN`. Non-membership notices link to `/notifications`; membership lifecycle links use the event's fixed destination (`/auth/pending`, `/dashboard`, or the rejected/suspended membership-status route) so the recipient is not sent to an approved-member-only notification center. The origin must be HTTPS, or loopback HTTP for local development; credentials, path, query, and fragment are rejected. If no origin is configured, no button/link is rendered.

The browser's `bu-blood-bank-locale` local-storage preference is not the worker's source of truth. The user must save the locale in notification preferences for email language selection.

## 6. HTML and accessibility conventions

- Responsive 600px maximum-width table layout, viewport metadata, and inline styles for email-client compatibility.
- Forest-green `#123C32` identity header and action button, crimson `#A51C30` accent, white content surface, and neutral background.
- System font stack including a Bangla fallback; no externally hosted fonts, images, JavaScript, or third-party tracking.
- Semantic heading, greeting, event-specific status indicator (`role="status"` and accessible label), short body, optional descriptive anchor styled as a button (`role="button"`), and automated-message footer.
- HTML-escape the recipient name, visible text, and configured action URL; dynamic values used in markup are restricted to the recipient name and validated origin-derived URL.
- No university logo asset is embedded; the header uses a text-only BU Blood Bank / Bandarban University lockup rather than inventing a logo.

## 7. Brevo integration and manual setup

The worker uses the existing direct API integration in [brevo.mjs](../services/notification-worker/src/brevo.mjs). It submits `subject`, `textContent`, and `htmlContent` to Brevo's SMTP email endpoint. It does **not** use hosted Brevo templates or template IDs; no IDs are invented or configured.

For a future hosted-template migration, an owner must create and review templates, map the actual event values to template parameters, and change/test the worker request format. Do not substitute `templateId` or deploy hosted templates as part of this local implementation.

Required manual Brevo setup before any authorized live send:

1. Verify sender/domain ownership in Brevo.
2. Configure approved sender email and display name.
3. Store the API key only in the notification worker's secret store.
4. Set the worker's `APP_ORIGIN` to the exact approved frontend origin to enable the notification-center link.
5. Use controlled synthetic inboxes in staging and obtain separate approval before sending.

The worker continues to treat HTTP 429 as retryable; rejected requests and uncertain provider outcomes are not blindly retried. Outbox deduplication and quarantine behavior remain in the existing processor.

### Notification worker endpoints

The existing worker remains a separate Node >=20 service; `PORT` defaults to 10000.

- `GET /healthz` and `GET /livez`: liveness checks.
- `GET /readyz`: configuration and Firestore readiness; it does not prove a live Brevo send.
- `POST /process`: requires a bearer `NOTIFICATION_WORKER_TOKEN`.
- `POST /expire`: requires the same worker bearer-token mechanism; existing dry-run defaults remain unchanged.

The worker's credential checks and endpoint authorization are preserved. No email delivery was moved into Next.js request handlers.

## 8. Environment variable checklist

Names only; no values are included.

### Next.js browser configuration

- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_USE_EMULATORS`
- `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST` (local only)
- `NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST` (local only)
- `NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST` (local only)

`NEXT_PUBLIC_VERIFICATION_API_URL` appears in the root example but has no verified runtime use. The Next.js application does not send Brevo mail.

### Notification worker

- `PORT`
- `APP_ORIGIN` (required for `test` or `live`; exact application origin for rendered action buttons)
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `FIRESTORE_EMULATOR_HOST` (local only)
- `FIREBASE_AUTH_EMULATOR_HOST` (local only)
- `NOTIFICATION_WORKER_TOKEN`
- `EMAIL_DELIVERY_MODE` (`disabled`, `test`, or `live`; required)
- `EMAIL_RECIPIENT_ALLOWLIST` (required for `test`)
- `EMAIL_TEST_PROJECT_ID` (required for `test`; must match a staging-marked Firebase project ID)
- `EMAIL_LIVE_SENDS_ENABLED` (literal `true` required for `live`)
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

Disabled mode requires provider credentials, allowlist, and test project settings to be absent. `/process` remains blocked while disabled or misconfigured; `/expire` remains separately authenticated. The worker's test mode requires a valid provider configuration and exact staging origin; the renderer rejects an invalid origin without contacting Brevo.

### Verification service

- `PORT`
- `APP_ORIGIN`
- `FIREBASE_PROJECT_ID`
- `EMAIL_DELIVERY_MODE` (`disabled`, `test`, or `live`; required)
- `EMAIL_RECIPIENT_ALLOWLIST` (required for `test`)
- `EMAIL_TEST_PROJECT_ID` (required for `test`; must match a staging-marked Firebase project ID)
- `EMAIL_LIVE_SENDS_ENABLED` (literal `true` required for `live`)
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

The verification service requires `APP_ORIGIN`, `FIREBASE_PROJECT_ID`, and an explicit delivery mode. It requires Brevo credentials in `test` and `live` modes, but disabled mode starts without them. Test mode checks the authenticated account's email against the exact allowlist before generating a Firebase verification link. Firebase credential choice and `PORT`/sender-name defaults are documented above.

### Public values versus secrets

- `NEXT_PUBLIC_*` Firebase web configuration and site origin are browser-visible configuration, not Admin credentials.
- `APP_ORIGIN`, `PORT`, project IDs, sender address/name, and emulator hosts are configuration, not secrets.
- `FIREBASE_PRIVATE_KEY`, `BREVO_API_KEY`, `NOTIFICATION_WORKER_TOKEN`, `CRON_SECRET`, and `FIREBASE_CLIENT_EMAIL` must remain server-side. Do not put them in browser variables, source, URLs, logs, or email content.
- The root example contains service variables for local convenience; their presence does not mean Next.js consumes them.

## 9. Firebase Console email configuration

For the native Firebase Auth flow:

1. Enable the approved sign-in provider.
2. Configure the authorized application domain and verification/reset action URLs.
3. Review Firebase's verification and password-reset templates, sender identity, language behavior, and branding.
4. Confirm the `/auth/verified` and `/auth/reset-password` continuation routes are valid for the configured application origin.
5. Do not send Firebase action codes or reset links through the notification worker.

These are preparation steps only; no Firebase Console changes were made.

## 10. Tests and local verification

Run locally:

```powershell
npm run test:firebase
npm --prefix services/notification-worker test
npm --prefix services/verification test
npm run lint
npm run typecheck
git diff --check
```

Worker tests mock the Brevo API and cover English/Bangla selection, missing/invalid locale fallback, title mapping, HTML escaping, invalid action origins, unsupported types, omission of private notification details, delivery-mode validation, allowlist enforcement, and recipient blocking. Verification-service tests use mocked Auth/Brevo dependencies and cover disabled/missing configuration, allowlist denial, and generic privacy-safe delivery failures. These tests do not send real email. Firebase Auth's native verification and password-reset behavior is unchanged.

## 11. Failure handling and privacy

- The worker must revalidate current Auth/profile/preference state before delivery.
- Non-membership notifications require current approved membership. A membership email can reach an unapproved recipient only for an exact allowlisted lifecycle title whose expected status in `metadata.status` matches the current profile status. Stale and unsupported membership events are skipped.
- Email is opt-in and category preferences are honored.
- Unsupported notification types and invalid configured app origins return explicit failed delivery results without a provider request.
- Notification bodies are deliberately generic; the application remains the authorized place to review request/donation details.
- Never log email body, Firebase action links/codes, recipient contact details, patient identity, or donor contact details.
- Provider 429 responses are retryable under the existing bounded retry policy; uncertain outcomes follow existing quarantine/failure behavior.

## 12. Unsupported or future integrations

Not implemented because no active producer or approved integration exists:

- An administrator notification for public registration. The admin pending-member dashboard remains the review queue; no public-registration path writes to it.
- Campaign announcements and important system announcements.
- Password-changed confirmations and new-login/security alerts.
- Donation stories or other community-feed messages.
- Brevo-hosted template IDs.
- Any email containing a blood-request message, patient/requester details, donor contact details, proof data, or full hospital/location information.

These require a separate event-source, authorization, privacy, and notification review before implementation.
