# Contributing

Thanks for helping improve Emergency SOS. It is a safety-planning prototype, not an emergency service; keep that distinction clear in code, tests, and documentation.

## Development

1. Use Node.js 24.11 or later and run `npm ci`.
2. Create a local `.env` from `.env.example` only when needed. Never commit credentials or real personal data.
3. Run `npm test`, `npm run lint`, and `npm run build` before submitting changes.
4. Keep changes focused and add regression tests for changed behavior.

## Change expectations

- Preserve existing user-visible behavior unless a change explicitly requires otherwise.
- Do not describe the local record, offline queue, or simulated responder route as real dispatch or notification.
- Keep secrets and privileged API keys on the server. Never add private values to `VITE_*` variables.
- Avoid changing server API, SMS, database, or migration behavior without a clearly scoped requirement and review.
- Update the README or architecture documentation when behavior, configuration, or limitations change.
- Include the reason for a change and the checks run in your pull request.

## Pull requests

Open a pull request against `main`. GitHub Actions runs tests, lint, and the production build. Resolve failed checks before requesting review; green checks do not replace safety or privacy review.
