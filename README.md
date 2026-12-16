# bikeguard

BikeGuard is a self-hosted bicycle security console built with TanStack Start, React 19, TypeScript, PostgreSQL and Leaflet. The Arduino firmware targets ESP32 Dev Module. No Lovable account or API key is required.

## Run locally

Install Node.js 24. Download and extract the repository or clone it with Git. In a terminal in the folder containing package.json run

```sh
npm ci
npm run build
npm run local
```

Open http://127.0.0.1:5180. Choose **Sign in**, then **Sign up**. The first database startup can take a few seconds. For this local command, the terminal prints a single-use confirmation link instead of sending mail. Follow the link, then sign in. Local testing does not verify inbox ownership. Use a separate database when going live.

The app creates a PostgreSQL data directory in .bikeguard using PGlite. Run one process per directory. Use BG_DATA for an absolute private persistent path if needed. For Vite hot reload, use npm run dev with BG_DEV_MAIL=1 in the local environment. Keep the development server private.

## Pair a bicycle

1. Open Settings, add your bicycle, and register a unique hardware ID. Save the one-time token in a password manager.
2. Follow [the ESP32 guide](firmware/bike_guard/README.md). Copy the Settings configuration to secrets.h and add your own network values, token and reachable HTTPS URL. Pin the server root CA.
3. Check Device Status for the firmware version, battery and last sync. Take the tracker outdoors with a clear view of the sky. Wait for a valid fix.
4. Check Live Map and Location History. The marker comes from tracker GPS. Center resumes following after panning. Request fix queues LOCATE_NOW for the next sync. Satellites, HDOP and fix age help assess GPS quality. HDOP is dimensionless and cannot guarantee an accuracy in meters.
5. Arm while stationary. Verify the tracker reports armed. Test vibration, tilt and tamper under controlled conditions. Check security events and acknowledge them.

The tracker needs Wi-Fi with Internet access and NTP at startup. On the road it needs a hotspot or cellular networking solution. An offline tracker cannot respond on demand. A 2-minute silence makes the device offline. After 10 minutes its last valid position becomes stale. History shows the latest 200 reports, including invalid fixes. Alerts appear in the console. SMS and push notifications are outside this release.

## Deploy

Run npm ci and npm run build. Supply environment variables to npm start or run node --env-file=.env server.mjs. Set APP_ORIGIN to the external HTTPS origin without a trailing slash. Leave BG_DEV_MAIL unset. Do not expose source files, logs, environment variables or database storage. Default port is 5180 and can be changed with PORT.

- Set SMTP_URL and MAIL_FROM for email verification. Use a verified sender, URL-encode credentials and test delivery. For Google sign-in, configure GOOGLE_ID and GOOGLE_SECRET for a web OAuth client with your exact APP_ORIGIN plus /auth as redirect URI.
- For external PostgreSQL use a dedicated empty database and DATABASE_URL. On first run the database owner needs permission to create the authenticated role and schema and to SET ROLE authenticated. Alternatively, apply src/lib/init.sql as the owner and grant that owner membership of authenticated. Use a direct connection that supports LISTEN/NOTIFY. Allow a listener connection per open console. Back up the database and plan migrations before upgrades.
- Use HTTPS with a reverse proxy forwarding the public Host and protocol. Disable buffering for /api/stream. Set request size limits, authentication and device rate limits, and timeouts at the proxy. Restrict access to the Node port. Monitor disk usage and define a GPS data retention policy.
- Leaflet uses OpenStreetMap by default. Optional satellite imagery uses Esri. Providers receive the viewed tile area. Review usage terms before public deployment. Directions opens Google Maps with the selected coordinates.
- Tokens are shown once and stored as SHA-256 hashes. Rotating a token requires updating the board. Physical arm state and pending commands are separate. Commands are retried until the device returns their IDs.
- Firmware defaults to prototype TLS until ROOT_CA is set. Never deploy without verifying the server certificate. Test the physical system before relying on alerts.

## API and tests

Send JSON to POST /api/public/device/sync with Authorization set to Bearer followed by the device token. See src/lib/schema.ts for limits, src/lib/sync.server.ts for transaction processing, and the firmware for the full payload. To send a minimal report to your own test installation, set APP_ORIGIN and DEVICE_TOKEN and use the registered hardware ID.

```sh
curl -X POST "$APP_ORIGIN/api/public/device/sync" \
  -H "Authorization: Bearer $DEVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"device_id":"esp32-bike-01","armed":false,"battery_voltage":3.78,"firmware_version":"1.0.0"}'
```

Run npm test for the shared rules and in-memory PostgreSQL integration tests, npm run check for strict TypeScript, and npm run build for both production bundles. Tests use an isolated in-memory database. The application starts with no bicycles or sample coordinates.

See the two font license files for Space Grotesk and JetBrains Mono.
