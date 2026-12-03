# Emergency SOS

Emergency SOS is a local-first safety-planning prototype for creating and managing an SOS incident record from a responsive web app. It is designed to make the current state and limitations clear: activating SOS saves a record on this device; it does **not** contact emergency services or send an SMS.

> **Prototype notice:** This project is not an emergency service. Do not rely on it to request help in a real emergency. Use your local emergency number or an established emergency service.

## What it does

- Creates one active, timestamped SOS record at a time after a cancelable 3–5 second countdown, with cancellation/resolution confirmation, cooldown protection, and an event history.
- Requests browser GPS only through the browser permission flow and displays permission, availability, and accuracy states.
- Stores trusted contacts and incident history in browser local storage; profile and Medical ID are stored only after explicit opt-in.
- Opens call, SMS, and WhatsApp apps with optional live-location details for a trusted contact; the user reviews and sends any message.
- Keeps SOS and bystander records in a browser-local pending queue. A sync endpoint is optional; no endpoint is configured by default, so reconnecting does not transmit queued records.
- Provides a bystander incident form, emergency-call shortcuts that require confirmation, accessibility controls, voice commands where supported, and hash-based section navigation.
- Provides local JSON backup/restore, data clearing, an emergency-number region selector, SOS countdown/haptic controls, and optional voice controls.
- Provides a Nearby Services screen for real OpenStreetMap hospitals, medical clinics, pharmacies, and police stations, with optional provider-returned OSRM driving routes.
- Includes an explicitly simulated responder route for demonstration. It is not a real responder, dispatch request, or live tracking service.

## Implemented and simulated

| Implemented in the web client | Demonstration / not connected |
| --- | --- |
| Local SOS and bystander records, history, status transitions, contacts, and browser storage warnings | Emergency dispatch or automatic notification to responders or contacts |
| Browser geolocation after an explicit location action, and current-position display | The responder route, movement, status, and ETA |
| Optional same-origin record-sync request when explicitly configured | SMS sending from the client; no client SMS flow is enabled |
| User-initiated `tel:`, `sms:`, and WhatsApp links with optional coordinates | Automatic dialing or message delivery without user confirmation |
| Voice input through browser speech-recognition support, with touch controls as fallback | Any guarantee that a local record or queued record reaches another device |

The repository also contains server-side API sources and a Supabase migration. They are separate from the Vite browser application and are not called by the current client SOS flow. Their presence does not mean SMS or emergency dispatch is configured or available.

## Architecture and technology

- **Client:** React 19, TypeScript (strict mode), Vite 8, and CSS.
- **Browser services:** geolocation, speech recognition/synthesis, browser storage, optional same-origin sync, and OpenStreetMap tiles.
- **Tests:** Vitest, jsdom, and Testing Library.
- **Separate server-side sources:** `api/` contains API handlers that use Supabase, Twilio, and Upstash Redis; `supabase/migrations/` contains database migration source. `npm run build` only builds the browser client.

See [ARCHITECTURE.md](ARCHITECTURE.md) for component boundaries, data flow, limitations, and a future integration outline.

## Requirements and local setup

Use Node.js 24.11 or later and npm.

```sh
git clone <repository-url>
cd Emergency-SOS
npm ci
cp .env.example .env
npm run dev
```

Open the local URL printed by Vite. `.env` is ignored by Git; `.env.example` contains placeholders only. The client can be developed without server credentials. Browser geolocation requires a secure context (localhost is treated as secure by browsers) and user permission. Map tiles require network access.

### Install and use offline

The production build includes a web app manifest and a service worker that caches the app shell and its built JavaScript, CSS, and static assets. Serve the built `dist/` directory over HTTPS (or localhost), open the app once while online, and then:

- **Android:** In a supported browser such as Chrome, open the browser menu and choose **Install app** or **Add to Home screen**.
- **Desktop:** In a supported browser such as Chrome or Edge, use the install icon in the address bar or the browser's **Install Emergency SOS** menu item.

The installed app can reopen its previously cached interface offline. An SOS can be activated without a network connection; its record and any available GPS snapshot are saved in this browser's local storage and shown as pending. Contacts and opted-in profile/Medical ID are also available offline. When connectivity returns, synchronization is attempted only if a same-origin `VITE_SOS_SYNC_ENDPOINT` was configured at build time. Requests carry an idempotency key, and a pending record remains local unless that endpoint acknowledges it. No endpoint is configured by default.

Offline use has limits: browser storage can be cleared or unavailable, GPS depends on device/browser support and permission, and OpenStreetMap tiles and other remote services are not guaranteed offline. A local record or endpoint acknowledgement does not contact emergency services or contacts, dispatch help, or send SMS. If the cached application shell is unavailable, the offline fallback page explains how to reach local emergency services but cannot create or send an SOS. Service worker updates are activated by the browser after the current app sessions release the previous worker.

### Configuration

| Variable | Use | Default / handling |
| --- | --- | --- |
| `VITE_SOS_SYNC_ENDPOINT` | Optional URL for an explicitly configured record-sync endpoint | Unset by default; records stay local. The client only accepts a configured same-origin endpoint. An acknowledgement means receipt by that endpoint, not dispatch. |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Public Supabase project URL and public anon key referenced by the separate API sources | Placeholder values in the example; never put service-role keys or other secrets in `VITE_*` variables. |
| `VITE_TURNSTILE_SITE_KEY` | Public Turnstile site key for separate API-related flows | Placeholder; not required for the client build. |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Server-side Supabase API configuration | Server runtime only; never expose the service-role key. |
| `BEFORE_USER_CREATED_HOOK_SECRET`, `IPINFO_TOKEN`, `ADMIN_EMAIL` | Server-side signup hook and test-SMS authorization configuration | Server runtime only. |
| `SMS_MODE`, `PUBLIC_SOS_SMS_MODE` | Server-side SMS feature gates | Both disabled in the example. Enabling them is not required for the client and does not create client dispatch. |
| `PUBLIC_APP_URL`, `TURNSTILE_SECRET_KEY`, `SOS_HASH_SECRET` | Server-side request validation and protection settings | Server runtime only; use real secrets only in a secret manager. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TWILIO_TEST_TO` | Separate server-side Twilio endpoints | Server runtime only; use verified, authorized test settings. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Durable server-side rate limiting and coordination | Server runtime only. |

Do not copy placeholder values into production. Any `VITE_*` value used by browser code is public. The frontend does not need server-only credentials to run or build.

## Checks

```sh
npm test
npm run lint
npm run build
```

`npm run build` runs the TypeScript project build before producing static files in `dist/`. To serve that output locally:

```sh
npm run preview
```

GitHub Actions runs tests, ESLint, and a production build on pull requests targeting `main` and pushes to `main`. The build is a verification step only; this repository does not configure deployment.

## Deployment

For a static web deployment, run `npm ci` and `npm run build`, then publish the generated `dist/` directory to a static host over HTTPS. If a sync endpoint is intentionally configured, set `VITE_SOS_SYNC_ENDPOINT` in the host's build environment and ensure it is a trusted same-origin endpoint. Do not add server-only credentials to the client build.

This repository does not configure a hosting provider or deploy its separate API and migration sources. Deploying those sources would require their own server runtime, secrets, database setup, and operational review; it does not turn the client SOS flow into emergency dispatch.

## Data, privacy, and limitations

- Profile and Medical ID details stay in page memory unless the user opts in to local persistence; browser storage is not encrypted. Contacts and incident history are stored in browser local storage.
- JSON backups may contain sensitive personal and location information and are not encrypted. Import validates the records before replacing local data; clearing data removes Emergency SOS browser-storage keys.
- Coordinates are obtained through browser permission and may be inaccurate or unavailable. A location link shares coordinates with Google Maps when opened.
- GPS is not requested automatically on startup. Nearby Services requests it only when you choose **Use my location**; coordinates stay in memory and are sent to the public Overpass API to search for nearby places. Selecting **Get driving route** sends the origin and selected destination coordinates to the public OSRM routing service. These providers' availability and coverage are not guaranteed.
- OpenStreetMap tile requests reveal the approximate map area being viewed, along with ordinary connection metadata such as your IP address, to the tile provider. The app loads tiles for visible areas even when you have not shared GPS with the app. Tiles and place/route lookups need a network connection and are not guaranteed offline.
- Offline records remain on this device unless an explicitly configured endpoint accepts a sync request. The app does not dispatch, send SMS, or contact trusted contacts from its current web client.
- Browser storage can be unavailable, cleared, or quota-limited. The app reports failures but cannot guarantee persistence.
- Speech recognition depends on browser support and microphone permission; touch controls remain available as a fallback.
- Responder location, route, status, and ETA are generated locally for demonstration and do not correspond to a real person or service.

No project screenshots are included because no genuine screenshots are currently provided in the repository.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow and change expectations.
