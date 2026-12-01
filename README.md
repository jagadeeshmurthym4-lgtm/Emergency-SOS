# Emergency SOS

Emergency SOS is an independent, responsive safety-planning prototype. SOS records, location capture, contacts, and history remain local to the browser. A separate, explicitly confirmed test action can submit a marked SMS to one server-configured allowlisted test number through a Vercel Node.js Function.

## Technology

- React 19 and TypeScript
- Vite
- npm
- Lucide React icons
- Vitest, Testing Library, and jsdom
- Vercel Node.js Serverless Functions
- Supabase Auth for Google sign-in and server-verified administrator authorization
- Twilio Node.js SDK and Upstash Redis for the test-only SMS route

## Features

- Five screens: Dashboard, Trusted Contacts, Alert History, Emergency Actions, and Settings.
- Confirmation-gated SOS activation, cancellation, and resolution with timestamped chronological events.
- Duplicate active SOS prevention and local alert-history persistence.
- Explicitly user-initiated browser geolocation with permission, timeout, unsupported-browser, and error states.
- Trusted-contact add/edit/delete, Indian mobile-number validation, duplicate prevention, emergency-contact flags, and persisted recipient selection.
- Dashboard status, location availability, selected-contact preview, and recent alert history.
- India call shortcuts: Police, Ambulance, and Fire (112), Women Helpline (181), and Child Helpline (1098). Users must confirm before a `tel:` link opens their device calling interface, and must place the call themselves.
- A separate confirmation-gated test SMS action. It only targets the server's `TWILIO_TEST_TO`; it never sends to saved contacts or automatically on SOS activation.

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
4. Open **Trusted Contacts** to add or edit a contact and select future alert recipients. The prototype does not notify them.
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

The route fails closed unless Supabase authentication and the server-configured administrator email validate, `SMS_MODE` exactly equals `allowlisted-test`, and all Twilio and Redis configuration is valid. The API verifies each Supabase access token with Supabase Auth and checks the verified, confirmed account email against `ADMIN_EMAIL`; the frontend session alone is not trusted. Upstash Redis atomically reserves each alert ID before contacting Twilio, without an expiry, and stores fixed-window limits of five requests per client and 25 globally per hour. A reserved ID is never retried, including when a provider error leaves the outcome uncertain; use a new local SOS record for another test. Clearing or recreating the Redis database removes these protections. The API validates the alert ID's format but cannot prove it came from this browser's local history. Same-origin checks remain a CSRF defense, not authentication; non-browser callers can forge an Origin header, so use Vercel Deployment Protection as an additional layer when appropriate. Test message contents are sent to Twilio; do not include sensitive or personal information.

## Tests and production

```sh
npx tsc --noEmit
npm test
npm run build
npm run preview
```

`npm run build` creates the production site in `dist/`; `npm run preview` serves that build locally.

The SMS endpoint tests mock Supabase Auth, Twilio, and Redis; the test suite never sends a real SMS.

## Implemented behavior and limitations

SOS lifecycle, location capture, contact management, selection, and history are implemented in the browser and persisted in local storage. The standalone test-SMS endpoint uses Twilio only after explicit user confirmation and sends exclusively to `TWILIO_TEST_TO`; it does not use contacts or send when an SOS is activated. A successful response means Twilio accepted the request, not that a handset received it. Emergency-call shortcuts are real `tel:` links but require user confirmation and a further user action in the device calling interface. Availability depends on the user's network and region.

There is no remote monitoring, automatic emergency call, SOS alert delivery, SMS/WhatsApp to contacts, or contact notification. Google authentication protects only the test-SMS feature and API; it does not make the rest of the prototype an authenticated service. The Settings profile and preference toggles are demo-only and do not represent an account or send reminders. Fictional starter contacts/profile values are sample data. Test SMS is disabled unless Supabase, administrator, server-side mode, Twilio, and durable Redis configuration are present.

## Privacy and safety

Core app data is stored in this browser's local storage, which is not encrypted and is accessible to other scripts running on the same origin. Only the Supabase project URL and anon key are used in frontend code; never expose a Supabase secret/service-role key. Twilio and Upstash credentials and `ADMIN_EMAIL` remain server-side and are never returned by the API or written to application logs. Supabase and Twilio may retain authentication and test-message records according to their account policies. Location permission is requested only after the user asks for it. Coordinates are shared with Google only if the user opens the map link. Contact selections do not send messages. The test route requires server-verified Supabase authentication and administrator-email matching; allowlisting, same-origin checks, durable idempotency, rate limits, and optional Vercel Deployment Protection provide additional safeguards but do not make this an emergency messaging service. This prototype does not guarantee emergency response; contact local emergency services directly when needed.
