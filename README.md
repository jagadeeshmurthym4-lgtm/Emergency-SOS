# Emergency SOS

Emergency SOS is a responsive safety-planning app. It opens directly to the dashboard with no sign-in or sign-up flow.

## Features

- Confirmed SOS activation, cancellation, and resolution with a local timestamped event history.
- Duplicate-active-alert protection and a 30-second cooldown after activation.
- An interactive OpenStreetMap with pan and zoom controls. Browser geolocation is watched while the site is open; the marker appears and updates only with real browser-provided coordinates.
- A Profile screen for a name and multiple phone numbers. Profile details live in page memory only and are cleared on reload or tab close.
- Add, edit, remove, and select trusted contacts. Contact records and SOS history remain in this browser's local storage; the app does not contact selected people.
- Confirmed India emergency-call shortcuts. Opening a `tel:` link still requires a separate action in the device calling interface.
- Online/offline status and a browser-local pending-record queue. Each SOS snapshot is written to the local queue before any configured sync request; the queue deduplicates by alert ID and retries with the same idempotency key.

The submission UI does not expose authentication, messaging controls, remote recipient management, or fake notifications. `.env.example` keeps both SMS modes disabled. Legacy serverless API sources remain in the repository but are not connected to the UI; do not enable SMS modes or treat this prototype as an emergency-response service.

## Development

Requirements: Node.js and npm.

```sh
npm ci
npm run dev
```

The browser must grant location permission for live tracking. If location is denied, unsupported, or unavailable, the map reports that state and does not invent a marker. Map tiles are loaded from OpenStreetMap and require network access.

To run checks:

```sh
npm test
npm run build
```

## Privacy and limitations

Profile details are not written to local storage, a database, or an API. Trusted contacts and SOS history are stored in browser local storage, which is not encrypted. Live location is held in page memory while the app runs; the visible map area is requested from OpenStreetMap. A point-in-time location may be saved to a local SOS record only after the user requests it.

With the project's current configuration, SOS activation creates a local record only. It does not contact selected people, place a call, or contact emergency services. If a trusted same-origin sync endpoint is configured, the record and its location/notes may be sent to that endpoint for storage; this still does not contact emergency services. Browser geolocation availability and accuracy depend on the device, browser permission, secure-context requirements, GPS/network signal, and network access. The app does not provide remote monitoring or guarantee emergency response; contact local emergency services directly when needed.

No SOS sync endpoint is configured in this project, so pending records remain marked local-only and reconnects do not transmit them. A `VITE_SOS_SYNC_ENDPOINT` may be configured only for a trusted same-origin endpoint that honors each snapshot's stable `Idempotency-Key`; a successful response means that endpoint acknowledged receipt, not that anyone was contacted or help is arriving. Browser storage can be unavailable, quota-limited, or cleared by the user/device, so the app cannot guarantee persistence if the browser refuses a write or removes its data.
