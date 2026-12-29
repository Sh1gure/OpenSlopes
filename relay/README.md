# OpenSlopes private relay

Host a small group's optional internet services on a machine you control. No server, credentials or public endpoint come with the app. A logbook, maps and nearby Bluetooth exchange work offline.

## Public website reports

Website visitors can see supported operator reports without joining a group. The easiest setup is to run `node relay/public.mjs` from the **web** package. It serves the site and `GET /mountain/<key>` together. With an existing static site, start `node relay/public.mjs --feeds-only` and proxy `/mountain/*` to `127.0.0.1:4173`, preserving the path. This process needs no relay key.

To share the private relay's host instead, set `PUBLIC_FEEDS=1` on the relay process and route `/mountain/*` to it. This opt-in route can serve anyone on the internet. It has a separate cache and request limit. No permissions change for the private endpoints. The backup-only process never exposes feeds. With the supplied Compose stack, add `PUBLIC_FEEDS=1` to the existing `.env` after setup and run `docker compose up -d --force-recreate relay https`. Running setup again replaces the file. Check `GET /mountain/bcdeff232b` for HTTP 200. Build the public website with `PUBLIC_FEED_ORIGIN=https://relay.example.org npm run build` if the origin differs from the website. Only use the bare public origin. Never publish an invitation or group key. See `docs/public-feeds.md` in the source package for examples.

## Connect two phones

1. Share the private group invite with your group via a trusted channel. It has the form `https://relay.example.org#…`. Treat the whole invite as a secret. Do not visit it as a website.
2. On each phone choose **Friends → Internet relay**. Scan or paste the same invite. Confirm the hostname and check the last successful connection. **Sync now** requests an immediate exchange.
3. Exchange **My ID** codes in person and add one another, or confirm a friend invitation. The group credential alone never establishes a friendship. A recipient can receive a pin without granting GPS access.
4. Start a phone recording and choose a friend. Enable **Share my position** for that person. A previous Bluetooth-only grant stays Bluetooth-only when you connect a server. Turn it off and on to issue a new grant. The sender can use **Stop sharing** at any time.
5. The other phone can choose **Show on map**. Test **Pause** on the sender and **Sync now** on the receiver. The previously shared pin should clear. Resume sharing manually.
6. To exchange summaries, both people separately enable the personal inbox under **Delivery**. Choose what to send under each friend's **Sharing & alerts**. For a patrol number or current conditions, use the official sources. This service cannot locate or assist someone in an emergency.

The receiving phone shows a recent fix in purple and a last-known fix in amber from two minutes. The pin expires **one hour from the original GPS fix**. Neither polling nor restarting extends it. **Clear pin** suppresses that fix locally. A new measurement may appear. Sharing grants also have a one-hour limit and end on pause, finish or app restart. An encrypted withdrawal supersedes the last pin once delivered. An offline recipient may retain the prior fix until the deadline. The app cannot recall screenshots or other copies.

Native recording can send unrestricted pins with the screen locked, subject to OS limits. Bring the receiver to the foreground for updates. Check-ins, restricted sharing, invitations, other inbox messages and device backup depend on the open app.

## Host with Docker Compose

Use a dedicated DNS name, current Docker Compose and a supported Node.js version. The bundled configuration uses Node 24, a separate backup process and [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https). Point the name to the host. Make TCP ports 80 and 443 available. Run these commands from the extracted `relay` directory as the account that will own the data. Use your own name in place of `relay.example.org`.

```sh
node setup.mjs https://relay.example.org
docker compose config --quiet
docker compose up -d
docker compose ps
```

Setup prints the invite in that terminal. It reuses `data/token` on repeat runs and writes the domain and numeric owner in `.env` when using standard HTTPS. [Compose](https://docs.docker.com/compose/how-tos/networking/) publishes only Caddy's ports. The relay can write to `./data`. The backup service can write to `./backups` and has a read-only mount for the group token. [Caddy routes](https://caddyserver.com/docs/caddyfile/directives/handle) forward the six named private endpoints and read requests for `/mountain/*`. The latter return 404 by default. Compose enables optional account hosting. Users remain signed out by default. To run just the friends service see the next section.

Check the public URL without transmitting a credential or position. Expect HTTP 401 on the first request. The second should also return 401 when hosting accounts, or 404 when that feature is disabled.

```sh
curl -i -X POST https://relay.example.org/v1/sync
curl -i -X POST https://relay.example.org/v2/account
```

Stop with `docker compose down`. To rotate the group credential, stop the stack, move `data/token` to a private location outside the project, repeat setup and start the services. Give the new invite to the remaining members. They should disconnect and reconnect. For accounts, keep the backup restore key, sign out, reconnect with the new invite, sign in and unlock again. Rotation leaves stored records and expiry deadlines intact.

## Host with Node

No npm packages are required. Run one process per writable directory. Use a dedicated HTTPS reverse proxy or trusted certificates. Keep plain HTTP on loopback or inside a private proxy network. The server defaults to `127.0.0.1:8787`. A local test can use `node setup.mjs` with no arguments, then `node server.mjs` and two browser profiles on that computer. Release phone builds require HTTPS.

For the friends service alone, run the following behind your HTTPS proxy.

```sh
node setup.mjs https://relay.example.org
node server.mjs
```

To add account hosting in a separate process, leave the first one running and start the next command in another terminal. Route only `/v2/account` and `/v2/vault` to port 8788. For one combined process instead, start the first server with `ENABLE_BACKUPS=1 BACKUP_DIR=./backups node server.mjs`.

```sh
BACKUP_ONLY=1 BACKUP_DIR=./backups RELAY_PORT=8788 node server.mjs
```

Preserve the Authorization header on the six private routes. Permit POST and browser OPTIONS on them. Disable caches and avoid logging credentials, bodies or query strings. Set rate controls at the proxy. Use [the included Caddyfile](Caddyfile) as a routing reference. Never serve the project, `.env`, `data` or `backups` as a website. [OWASP's REST guidance](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html) discusses these controls.

For [Node HTTPS](https://nodejs.org/api/https.html) without a reverse proxy, use a certificate for your own host. Set both TLS paths, protect the key and restart after renewals.

```sh
node setup.mjs https://relay.example.org:8787
RELAY_TLS_CERT=/path/to/fullchain.pem RELAY_TLS_KEY=/path/to/privkey.pem \
  RELAY_BIND=0.0.0.0 node server.mjs
```

- `RELAY_BIND`, `RELAY_PORT` and `RELAY_DIR` select the listener and private group directory. `RELAY_TOKEN` can override the file with a secret of 32 random bytes in unpadded base64url. Supply secrets through the host's secret manager. Keep them out of source, app bundles, command arguments and archives.
- `BACKUP_DIR` defaults to the `backups` subdirectory of the group data directory. Use a separate directory for durable backups as shown above. The default setup treats an email address as a username. Account recovery uses a one-time recovery code. For email confirmation, set `SENDMAIL` to an absolute, local sendmail-compatible executable and `BACKUP_FROM` to a working sender address on the Node host. This requires a configured mail transport. The supplied containers have no mail service. Codes expire in ten minutes.
- Leave `AVALANCHE_ORG_PERMISSION` unset unless the host has arranged authorization with [Avalanche.org](https://api.avalanche.org/). A value of `1` permits that specific public map request. This is separate from sharing and location services.

## Retention and access

All six POST endpoints require the group bearer credential. A group member can use capacity and public group reports. Their invite does not contain any pair's keys or give them a backup account session. There is no user directory or endpoint for a history of positions.

| POST path | Stored information | Lifetime and limits |
| --- | --- | --- |
| `/v1/sync` | Latest encrypted pin or withdrawal per directional mailbox in `data/latest.json` | One hour from the fix or withdrawal. Up to 2,048 mailboxes and 20 KiB per request. |
| `/v2/mail` | Latest encrypted invitation, decision, personal snapshot, receipt or check-in per channel in `data/latest.json.mail/` | Up to seven days. Check-ins last two minutes. 4,096 slots and 128 MiB of encoded bodies across the group. |
| `/v2/reports` | Resort, surface, timestamp and a derived removal identifier in memory | Up to 24 hours, cleared on restart. Group members can read this information. |
| `/v2/source` | A fixed public source key is requested. The host can see the chosen source. Returns `text` and the retrieval time `fetchedAt` in Unix milliseconds. | Short memory cache. No client-supplied URLs. The BC history response can be reused for a day. |
| `/v2/account` | Email address, salted password verifier, recovery and session digests and an encrypted proof in `accounts.json` | Up to 100 accounts. 12-hour or optional 30-day sessions, up to eight per user. |
| `/v2/vault` | Encrypted day or place, opaque identifier, revision, encrypted metadata and size in `records-*` | Up to 5,000 identifiers including deletion markers, 512 MiB per account, 12 MiB per request. No automatic expiry. Deleting a record removes its body. Account deletion removes the user's stored records. |

The server sweeps expired messages at startup and every 15 seconds. It also checks expiry before serving them. An offline host can retain ciphertext until it runs again. Keep transient files out of snapshots if expiry matters. Protect account data separately and document any independent retention policy. The software cannot delete external backups. Each server process accepts up to 600 authenticated requests per minute across the group. Accounts have additional attempt limits.

The [TweetNaCl.js](https://tweetnacl.js.org/) client seals personal messages for the intended friend. The receiver checks the identities, GPS time and accuracy inside each position message. The host can observe IP addresses, request timing, opaque channel identifiers, update times and sizes. It can delay or interrupt delivery. Keep devices and the host on automatic time. Account login relies on the host and HTTPS. The client generates a separate restore key for encrypted logbook contents. A password reset cannot recover this key. This implementation has no independent security audit or forward secrecy.
