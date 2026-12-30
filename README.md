# ScholarCard Pro / Anivex ID Maker

School ID Maker with 30 CR80 templates (15 portrait and 15 landscape), matching reverse sides, QR student attendance, multi-school workspaces, teacher approval and class assignment, and a separate platform console.

## Run locally
Use a supported Node.js version (22.12+; current dependencies may require a later release). Install with `npm ci`.

- `npm run dev` — local Vite/Express development server.
- `npm run lint` — TypeScript verification.
- `npm run build` — production static build.
- `npm run test:offline` — synthetic policy, QR, billing, and attendance checks.
- `npm run test:functions` — bundle Netlify functions and confirm they load.
- `npm run test:rules` — demo-only Firestore rules emulator tests.
- `npm run test:browser` — demo-only Auth/Firestore + Chromium end-to-end tests (see release notes for prerequisites).

School administrators and teachers sign in with verified accounts. School registration and teacher approvals enforce their respective gates. Existing schools retain their data. Use `/platform-admin` for verified platform admins only; provision access through a trusted Firebase administrator, not the client.

See [platform operations release notes](docs/platform-operations-release.md) for billing, broadcasts, preservation, local testing, and production deployment steps. Do not deploy the development emulator configuration.

Parent WhatsApp attendance alerts use Meta WhatsApp Cloud API. See [WhatsApp notifications](docs/whatsapp-notifications.md) for the per-school ON/OFF switch, Netlify environment variables, and the required `firestore.rules` publish step.
