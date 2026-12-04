# Architecture

## Current system

```mermaid
flowchart TD
  Browser[Browser app: React + TypeScript] --> Screens[Dashboard, actions, contacts, history]
  Screens --> Services[Geolocation, alerts, contacts, offline queue, local data, voice]
  Services --> LocalStorage[Browser local storage]
  Services --> BrowserAPIs[Geolocation and speech APIs]
  Screens --> Map[OpenStreetMap tiles and local map overlay]
  Screens --> Nearby[Nearby Services screen]
  Nearby --> Overpass[Overpass place search]
  Nearby --> OSRM[OSRM route requests]
  Nearby --> Map
  Services -. optional same-origin request .-> Sync[Configured sync endpoint]
  API[Separate API source: api/] --> Supabase[Supabase]
  API --> Twilio[Twilio]
  API --> Redis[Upstash Redis]
  Migration[Supabase migration source] -. schema only .-> Supabase
```

`npm run dev` and `npm run build` operate on the Vite browser application. The `api/` handlers and `supabase/` migration are separate source areas; the Vite build does not deploy them, and the browser SOS flow does not call the SMS API.

## Browser SOS flow

1. The user presses and holds SOS for at least the configured two seconds. The client creates a timestamped local incident record and applies duplicate-active-alert and cooldown checks; keyboard activation is supported and releasing early cancels the hold.
2. The browser requests GPS using its permission API. A denial, timeout, unsupported browser, or invalid reading is represented as an unavailable/error state rather than invented coordinates.
3. The app persists alert history and a local pending record. When offline, the snapshot stays queued locally.
4. If `VITE_SOS_SYNC_ENDPOINT` is configured, an online retry can submit the saved snapshot with a stable idempotency key. A successful response only acknowledges endpoint receipt; it does not mean that anyone was notified or dispatched.
5. Cancellation and resolution update the local record and its timeline. A simulated responder route can be started, stopped, or restarted in the dashboard; its positions and status are generated in the browser.

Contacts and alert history are kept in `localStorage`; profile and Medical ID details are kept only in page memory unless the user opts in to save them on this device. JSON backup import validates known data formats before replacing app-owned records; backups may contain sensitive details. The service worker caches only the static application shell and does not store contacts or Medical ID. Browser storage is not encrypted and may be removed by the browser or device.

Each sidebar screen has a stable hash route, such as `#/nearby`, `#/contacts`, `#/help-someone`, and `#/settings`, so refresh, deep links, and browser history restore the selected section. Settings also provide local-data export/import/clear controls, haptics, configurable hold duration (never below two seconds), voice-command preference, and a country/region selector. Verified emergency numbers are listed only for India; other selected regions show no unverified numbers.

## Boundaries and limitations

- No client-side account flow or emergency-service dispatch is enabled.
- The current client does not send SMS or notify trusted contacts.
- No sync endpoint is configured by default; offline data does not automatically leave the device on reconnect.
- GPS quality and speech-recognition support depend on the browser, device, permission, and network/hardware conditions.
- The responder simulation is illustrative only and has no external identity, dispatch, or tracking source.
- Server API files and migration sources are not equivalent to a deployed, configured, or supported production service.

## Future real-responder integration

A future integration would need a deliberately selected, authorized dispatch provider or public-safety partner. It should use server-side credentials only, authenticate and authorize the request, collect explicit user consent, validate and minimize location data, enforce idempotency and abuse/rate limits, and record auditable request and provider responses. It would also need clear delivery/acceptance states, retries that cannot duplicate dispatch, secure retention/deletion rules, operational monitoring, provider failure handling, and legal/safety review. The browser should display only provider-confirmed states and must never label a local simulation or queued record as dispatched. Until those controls and a real provider are implemented, this repository makes no dispatch claim.

Nearby Services uses Leaflet with the public OpenStreetMap tile service. Tile requests disclose the approximate visible map area to that provider. After an explicit GPS action, the browser sends coordinates to Overpass for nearby place search; OSRM receives the current and selected-place coordinates only when a route is requested. Nearby location state is memory-only and is not added to browser storage. These public services can be unavailable, rate limited, or incomplete, and their data is not emergency dispatch.
