# Emergency SOS

Emergency SOS is an independent, responsive safety-planning prototype. It demonstrates a local SOS record, user-controlled browser location, trusted-contact organization, alert history, and emergency call shortcuts without a backend.

## Technology

- React 19 and TypeScript
- Vite
- npm
- Lucide React icons
- Vitest, Testing Library, and jsdom

## Features

- Five screens: Dashboard, Trusted Contacts, Alert History, Emergency Actions, and Settings.
- Confirmation-gated SOS activation, cancellation, and resolution with timestamped chronological events.
- Duplicate active SOS prevention and local alert-history persistence.
- Explicitly user-initiated browser geolocation with permission, timeout, unsupported-browser, and error states.
- Trusted-contact add/edit/delete, Indian mobile-number validation, duplicate prevention, emergency-contact flags, and persisted recipient selection.
- Dashboard status, location availability, selected-contact preview, and recent alert history.
- India call shortcuts: Police, Ambulance, and Fire (112), Women Helpline (181), and Child Helpline (1098). Users must confirm before a `tel:` link opens their device calling interface, and must place the call themselves.

## Installation and development

Requirements: Node.js and npm.

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. To demonstrate the flows:

1. On Dashboard, choose **Activate SOS**, then confirm; the SOS record is local and does not send an alert.
2. Choose **Get current location** to request browser permission. Granting it stores the browser-provided coordinates locally; denial or timeout is shown without inventing a location.
3. Use **Mark resolved** or **Cancel alert** and confirm. Review status and event timestamps in **Alert History**.
4. Open **Trusted Contacts** to add or edit a contact and select future alert recipients. The prototype does not notify them.
5. In **Emergency Actions**, choose a call shortcut, review its confirmation, then use **Open calling interface** only if you intend to call.

## Tests and production

```sh
npx tsc --noEmit
npm test
npm run build
npm run preview
```

`npm run build` creates the production site in `dist/`; `npm run preview` serves that build locally.

## Implemented behavior and limitations

SOS lifecycle, location capture, contact management, selection, and history are implemented in the browser and persisted in local storage. Emergency-call shortcuts are real `tel:` links but require user confirmation and a further user action in the device calling interface. Availability depends on the user's network and region.

There is no backend, remote monitoring, automatic emergency call, SMS/WhatsApp delivery, or contact notification. The Settings profile and preference toggles are demo-only and do not represent an account or send reminders. Fictional starter contacts/profile values are sample data.

## Privacy and safety

Data is stored in this browser's local storage, which is not encrypted and is accessible to other scripts running on the same origin. Location permission is requested only after the user asks for it. Coordinates are shared with Google only if the user opens the map link. Contact selections do not send messages. This prototype does not guarantee emergency response; contact local emergency services directly when needed.
