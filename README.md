# Emergency SOS

Emergency SOS is an independent, responsive safety-planning application. Local SOS records and location capture remain in the browser. Public SOS SMS is a separate, disabled-by-default server feature for contacts stored in an anonymous Supabase session; an owner records a one-time sender attestation during contact setup and must separately confirm each alert. Sender attestation is not recipient verification and does not prove recipient consent. A distinct Google-admin-only test action remains limited to one server-configured test number.

## Technology

- React 19 and TypeScript
- Vite
- npm
- Lucide React icons
- Vitest, Testing Library, and jsdom
- Vercel Node.js Serverless Functions
- Supabase Auth for Google sign-in and server-verified administrator authorization
- Twilio Node.js SDK and Upstash Redis for allowlisted test SMS and rate-limited public SOS SMS
- Cloudflare Turnstile for abuse controls on public session, sender attestation, contact management, and SOS actions

## Features

- Five screens: Dashboard, Trusted Contacts, Alert History, Emergency Actions, and Settings.
- Confirmation-gated SOS activation, cancellation, and resolution with timestamped chronological events.
- Duplicate active SOS prevention and local alert-history persistence.
- Explicitly user-initiated browser geolocation with permission, timeout, unsupported-browser, and error states.
- Trusted-contact add/edit/delete, Indian mobile-number validation, duplicate prevention, emergency-contact flags, and persisted recipient selection.
- Dashboard status, location availability, selected-contact preview, and recent alert history.
- India call shortcuts: Police, Ambulance, and Fire (112), Women Helpline (181), and Child Helpline (1098). Users must confirm before a `tel:` link opens their device calling interface, and must place the call themselves.
- A separate confirmation-gated test SMS action. It only targets the server's `TWILIO_TEST_TO`; it never sends to saved contacts or automatically on SOS activation.
- A separate list of up to five family contacts stored server-side for the current anonymous Supabase owner. Phone numbers are encrypted at rest; device-local contacts never authorize SMS.
- One-time sender attestation records the owner ID, version, timestamp, and hashed request metadata. It is an auditable statement by the sender, not verification of individual recipients or proof of their consent.
- Public SOS SMS requires a separate, explicit confirmation and is disabled by default. In development and tests, the send endpoint is always disabled even if its mode variable is set to `enabled`.
- Optional location sharing is off by default and limited to the browser-captured coordinates selected in the send confirmation.
- Durable per-alert idempotency, global/per-owner/per-IP/per-recipient rate limits, Twilio signature verification for delivery and supported opt-out callbacks, and safe per-message status display.

## Installation and development

Requirements: Node.js and npm.

```sh
npm install
npm run dev
```

`npm run dev` starts the Vite UI only; the serverless API is not available in that mode. To exercise the API locally, configure Vercel and use `npx vercel dev` as described below. Open the local URL printed by the command you use. To demonstrate the flows:

1. On Dashboard, choose **Activate SOS**, then confirm; the SOS record is local and does not send an alert.
2. Choose **Get current location** to request browser permission. Granting it stores the browser-provided coordinates locally; denial or timeout is shown without inventing a location.
3. Use **Mark resolved** or **Cancel alert** and confirm. Review status and event timestamps in **Alert History**.
4. Open **Trusted Contacts** to manage local device-only contacts, or add contacts to the separate server-stored SMS list. Local contacts are never used as message destinations.
5. In **Emergency Actions**, choose a call shortcut, review its confirmation, then use **Open calling interface** only if you intend to call.
6. To test SMS, use an alert ID from **Alert History**, review the test message, then confirm **Send test SMS**. It goes only to the server-configured test number; Twilio acceptance does not confirm delivery.

## Vercel test-SMS setup

1. Create a Twilio account and an Upstash Redis database with REST access. Configure a Twilio sender number and one test recipient that the Twilio account is permitted to message.
2. Create a Supabase project, enable Google under **Authentication → Providers**, configure the Google OAuth client, and allow the deployed app URL (and local Vercel development URL, if used) in Supabase's redirect URL settings. Set the Google OAuth callback URL shown by Supabase in the Google Cloud OAuth client.
3. In Vercel, import this repository and open **Project Settings → Environment Variables**. Add the following variables for the environment where you intend to test:
   - `VITE_SUPABASE_URL` — Supabase project URL (public)
   - `VITE_SUPABASE_ANON_KEY` — Supabase publishable/anon key (public; never use a secret or service-role key)
   - `ADMIN_EMAIL` — the verified Google account email authorized for the test-SMS endpoint (server-only)
   - `SMS_MODE=allowlisted-test`
   - `TWILIO_ACCOUNT_SID` (server-only)
   - `TWILIO_AUTH_TOKEN` (server-only)
   - `TWILIO_FROM_NUMBER` (server-only)
   - `TWILIO_TEST_TO` (server-only; the only SMS destination)
   - `UPSTASH_REDIS_REST_URL` (server-only)
   - `UPSTASH_REDIS_REST_TOKEN` (server-only)
4. Keep Twilio and Redis variables out of all `VITE_`-prefixed names; never put provider credentials or a Supabase secret/service-role key in client code. `.env.example` contains placeholders only. Copy it to `.env.local` for local Vercel development and replace every placeholder with real values; `.env*` files are ignored except `.env.example`.
5. Link the checkout with the Vercel CLI (`npx vercel link`), then run `npx vercel dev`. For a hosted environment, redeploy after setting variables, then open **Emergency Actions → Test SMS integration** and sign in with the configured Google administrator account.

The test route fails closed unless Supabase authentication and the server-configured administrator email validate, `SMS_MODE` exactly equals `allowlisted-test`, and all Twilio and Redis configuration is valid. The API verifies each Supabase access token with Supabase Auth and checks the verified, confirmed account email against `ADMIN_EMAIL`; the frontend session alone is not trusted. Upstash Redis atomically reserves each alert ID before contacting Twilio, without an expiry, and stores fixed-window limits of five requests per client and 25 globally per hour. A reserved ID is never retried, including when a provider error leaves the outcome uncertain; use a new local SOS record for another test. Clearing or recreating the Redis database removes these protections. The API validates the alert ID's format but cannot prove it came from this browser's local history. Same-origin checks remain a CSRF defense, not authentication; non-browser callers can forge an Origin header, so use Vercel Deployment Protection as an additional layer when appropriate. Test message contents are sent to Twilio; do not include sensitive or personal information.

## Public SOS SMS setup

Public SOS SMS remains disabled: `.env.example` sets `PUBLIC_SOS_SMS_MODE=disabled`, and the handler also refuses to send outside `NODE_ENV=production`. Do not change the mode or deploy this feature as an active messaging service without a separate compliance and security review. Ordinary local dashboard/SOS/GPS use does not require Google login or an anonymous session; the anonymous session is used only for remote contact ownership, alert requests, and status history. Before the app creates a new anonymous session for SMS contacts, it checks the server-side India eligibility endpoint.

1. In Supabase, enable **Anonymous Sign-Ins** and configure CAPTCHA protection with Cloudflare Turnstile. Use the same Supabase project URL and public anon key for `SUPABASE_URL` / `SUPABASE_ANON_KEY` and the existing `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`. The service-role key must be server-only and must never use a `VITE_` prefix.
2. Create a Turnstile widget for the exact app hostname. Configure Supabase Auth CAPTCHA with its secret, and set `VITE_TURNSTILE_SITE_KEY` (public) plus `TURNSTILE_SECRET_KEY` (server-only). The API verifies separate, action-bound Turnstile tokens for anonymous sessions, sender attestation, contact management, and SOS sends.
3. Review `supabase/migrations/20261201000000_public_sos_sms.sql` before applying it to the intended Supabase project. It creates private sender-attestation, contact, alert, and message tables plus service-role-only procedures; RLS is enabled and no browser-role table access is granted. Its preflight guard aborts before DDL if any of these tables or RPC functions already exist. This is a clean-database bootstrap, not an upgrade migration: inspect existing installations and prepare a separately reviewed upgrade migration rather than removing the guard. This repository does not link to or apply migrations to a live Supabase project.
4. Server-only Vercel variables for a future, separately approved public-SMS activation are `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TURNSTILE_SECRET_KEY`, `SOS_HASH_SECRET` (random, at least 32 characters, and stable while encrypted contacts exist), `PUBLIC_APP_URL` (the exact HTTPS site origin), `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER`. Set public `VITE_TURNSTILE_SITE_KEY`. Keep `PUBLIC_SOS_SMS_MODE=disabled`; these Twilio values are shared with the separate test-SMS integration, and `SMS_MODE=allowlisted-test` plus `TWILIO_TEST_TO` retain their existing restrictions.
5. Twilio status callbacks are per-message and signature-verified. STOP/revocation processing works only if the selected Twilio sender supports inbound messages and its inbound-message webhook is configured to `https://<your-app-host>/api/sos/twilio-inbound` using POST. An outbound-only sender cannot receive STOP replies; this code does not claim that it can.
6. This implementation keeps public message sending disabled. Do not enable it or deploy it as an active service as part of this setup. Contact setup stores encrypted numbers and a one-time sender attestation only; it sends no SMS. SOS text composition and location remain separately confirmed, with coordinates off by default.

### Before User Created signup hook

The HTTP hook is implemented at `https://<your-vercel-host>/api/auth/before-user-created`. In the Supabase dashboard, open **Authentication → Hooks → Before User Created**, select an HTTP hook, and set that URL. Generate/copy the Standard Webhooks signing secret shown by Supabase and set it as the server-only Vercel environment variable `BEFORE_USER_CREATED_HOOK_SECRET` in the exact `v1,whsec_...` format. Also set `IPINFO_TOKEN` to a server-side IPinfo API token. Redeploy after setting these variables, then enable the hook in Supabase. No Supabase service-role key or SQL function is used by this hook.

The handler reads the raw request body, validates `webhook-id`, `webhook-timestamp`, and `webhook-signature` using Standard Webhooks HMAC-SHA256 with a five-minute timestamp window, and only then parses the event. Signed non-anonymous signups are allowed without GeoIP checks. Signed anonymous signups require a syntactically valid `metadata.ip_address`; IPinfo must respond within three seconds with exactly `IN`, or the signup is denied. Missing configuration, bad signatures, invalid payload/IP, non-India country, provider errors, and timeouts fail closed for anonymous signup. The raw IP and both server secrets are not logged. The country decision is IP geolocation, not proof of residence or physical location; VPNs, proxies, provider outages, and GeoIP inaccuracies can deny legitimate users. This hook controls new user creation only and does not revoke existing accounts or substitute for the independent server-side India checks on SOS APIs.

The public API never accepts a browser-supplied owner ID, destination, or custom message as authority. It verifies the Supabase bearer token server-side and requires an anonymous user; the owner ID comes only from that verified user. Public contact registration, attestation, contact access, alert history and sending are restricted server-side to requests whose Vercel-provided `x-vercel-ip-country` header is `IN`; missing or non-Indian country data is denied. Vercel derives this country code from the requester's public IP. This is IP geolocation, not proof of residence or physical location: VPNs, proxies, and geolocation errors can affect the result. The public contact API accepts only Indian mobile numbers in E.164 form (`+91` followed by ten digits beginning 6–9), and sending revalidates stored contact numbers before claim. Supabase's anonymous-auth endpoint remains public by design, so a caller could create an auth-only anonymous identity directly outside the app; that identity cannot use any SOS API unless the Vercel country check reports India. The API reads at most five active contacts for the verified owner, decrypts numbers only on the server, and uses an atomic database claim keyed to the owner and local alert ID. Durable Redis quotas cap public sends globally (50 per 24-hour window), per owner (5 per 24 hours), per IP (3 per hour), and per recipient (3 per hour); contact addition has separate per-IP and per-number limits. The global limit is a volume safeguard, not a financial guarantee or substitute for provider spend caps. Missing Redis, CAPTCHA, database, or required secrets fails closed. Contact numbers are AES-256-GCM encrypted at rest; keyed HMACs support deduplication and opt-out matching. Twilio `accepted` is presented as queued, never delivered; delivery status is updated only by signed callbacks. A sender attestation is not independent recipient consent verification and may be abused by a sender who falsely asserts permission; it does not satisfy every legal or carrier-policy requirement. STOP processing is available only through an inbound-capable sender with a reachable signed webhook. Clearing browser storage or losing the anonymous Supabase session makes its remote contacts and history unrecoverable; there is no recovery account. Same-origin checks and CAPTCHA are abuse controls, not proof of identity. A compromised service-role key, weak/rotated `SOS_HASH_SECRET`, compromised browser session, provider outage, carrier filtering, or removed/reset Redis/database state can still affect availability or protection. Do not treat this feature as guaranteed emergency response; contact local emergency services directly.

Public SOS message records start as `sending`; they become `accepted` only after Twilio confirms message creation with a valid SID in its API response or signed callback. Definite provider rejections become `failed`. Timeouts, HTTP 408, server errors, malformed provider responses, and persistence failures remain `uncertain` (or fail-closed as `sending` if persistence itself is unavailable). Repeating an alert ID returns its stored status and never calls Twilio again; callbacks can advance uncertain/sending messages but cannot regress delivered or failed states. All durable Redis global, owner, IP, and recipient quota checks and recipient decryption happen before the database claim. A Redis outage returns 503 without creating the alert or message rows; a rejected quota returns 429 without a claim. Quota counters can still be consumed if a later database claim fails, and an outage that prevents recording a provider result can leave a claim in `sending` until storage recovers or a signed callback arrives.

## Tests and production

```sh
npx tsc --noEmit
npm test
npm run build
npm run preview
```

`npm run build` creates the production site in `dist/`; `npm run preview` serves that build locally.

The SMS endpoint tests mock Supabase Auth, Twilio, Turnstile, and Redis; the test suite never sends a real SMS. The SQL migration is not applied or integration-tested against a live Supabase project in this repository session.

## Implemented behavior and limitations

SOS lifecycle, location capture, local contact management, selection, and history remain in the browser. Public SMS contacts, sender-attestation records, alert sends, and provider status are server-side and separate from local contacts. The standalone test-SMS endpoint uses Twilio only after Google admin authorization and explicit confirmation and sends exclusively to `TWILIO_TEST_TO`; it does not use contacts or send when an SOS is activated. A successful Twilio API response means the request was accepted/queued, not that a handset received it. Emergency-call shortcuts are real `tel:` links but require user confirmation and a further user action in the device calling interface. Availability depends on the user's network and region.

There is no remote monitoring, automatic emergency call, WhatsApp integration, or guaranteed emergency response. Google authentication protects only the test-SMS feature and API; the public recipient store uses Supabase anonymous sessions, not Google login. The Settings profile and preference toggles are demo-only and do not represent an account or send reminders. Fictional starter contacts/profile values are sample data. Both SMS paths fail closed until their separate modes, server configuration, migration, and providers are explicitly configured.

## Privacy and safety

Core app data and local contacts are stored in this browser's local storage, which is not encrypted and is accessible to other scripts running on the same origin. Only the Supabase project URL, anon key, and Turnstile site key belong in frontend code; never expose a Supabase secret/service-role key. Twilio, Upstash, Turnstile secret, `SOS_HASH_SECRET`, `ADMIN_EMAIL`, and service-role credentials remain server-side and are never returned by the API or written to application logs. Server-stored contact numbers are AES-256-GCM encrypted; names, masked last four digits, sender-attestation audit metadata, and alert statuses are stored in Supabase. Supabase, Twilio, Cloudflare, and Upstash may retain service data under their account policies. Location permission is requested only after the user asks for it. Coordinates are sent only when the sender explicitly selects location for that alert. Local contact selections do not send messages. The test route requires server-verified Supabase authentication and administrator-email matching; public routes require a server-verified anonymous owner, one-time sender attestation, CAPTCHA, durable idempotency, rate limits, and signature-verified callbacks. Sender attestation does not prove recipient consent. These controls do not make this an emergency service or guarantee response; contact local emergency services directly when needed.
