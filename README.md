# Emergency SOS

Emergency SOS is a responsive safety-planning prototype that opens directly to its dashboard without account registration.

## Features

- One-tap SOS activation with duplicate-alert protection, a 30-second cooldown, and a timestamped event history.
- Browser geolocation tracking while the site is open, including GPS accuracy and permission states, displayed on an interactive OpenStreetMap.
- A profile for names and phone numbers held in page memory for the current session.
- Trusted-contact management and incident history in browser local storage.
- Confirmed emergency-call shortcuts for India. The device calling interface opens first; the call must be placed there.
- Online/offline status and a browser-local pending-record queue. Each snapshot is saved locally before an optional sync request and uses a stable idempotency key for retries.
- A bystander incident form and an explicitly simulated responder route.

The website client does not include account flows or emergency-service dispatch. Legacy serverless API sources are separate from the client, and both SMS modes remain disabled in `.env.example`.

## Development

Requirements: Node.js and npm.

```sh
npm ci
npm run dev
```

Live location requires browser permission and a secure context. If location is denied, unsupported, or unavailable, the map shows that state without generating a position. Map tiles are provided by OpenStreetMap and require network access.

Run checks:

```sh
npm test
npm run build
```

## Data handling and limitations

Profile details remain in page memory and are cleared on reload or when the page is closed. Trusted contacts and SOS history are stored in browser local storage, which is not encrypted. Live coordinates remain in page memory until included in a saved SOS record. Opening a location link shares its coordinates with Google Maps.

The current project has no configured SOS sync endpoint. SOS and bystander records therefore remain in the browser queue, and reconnecting does not transmit them. A trusted same-origin endpoint may be configured through `VITE_SOS_SYNC_ENDPOINT`; snapshots are saved locally before requests and retried with their stable `Idempotency-Key`. An endpoint response acknowledges receipt only and does not indicate emergency-service dispatch.

Browser storage may be unavailable, quota-limited, or cleared by the browser or device. The app cannot guarantee persistence when a storage write fails or stored data is removed. Browser geolocation accuracy and availability depend on device hardware, permission, secure-context requirements, and GPS/network conditions. Responder routes are simulations and do not represent live services.
