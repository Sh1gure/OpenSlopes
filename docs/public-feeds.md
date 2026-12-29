# Public resort status

The website can read lift and trail reports without a friend ID, login or group token. For a first check, open `/mountain/bcdeff232b` on the website host or the configured public feed origin. Expect the [Klínovec operator report](https://klinovec.cz/aktualne-z-klinovce/) as plain text. A 404 or the site's own HTML means the host is missing the feed route. Hosting the front end and the private relay on different domains is fine.

The browser fetches forecast data separately. These routes provide access to supported operator reports and station sources that browsers often cannot read directly. Choose one deployment below. If you have Caddy and only need operator reports, the [Caddy-only setup](static-site.md) also works. Keep the existing private service and its credentials separate.

## 1. Serve the website and feeds together

From the unzipped web package with Node 24, run the following command. No npm installation, relay setup or data directory is required.

```sh
node relay/public.mjs
```

In a source checkout run `npm ci`, `npm run build` and `npm run public`. The process serves `dist/site` from source or the extracted website next to the bundled `relay` folder. Set `SITE_DIR` to select a different built website directory. The default listener is `127.0.0.1:4173`. Set `HOST` and `PORT` to change it. Keep the service on loopback or a private network behind your TLS proxy. For Caddy on the same host, use this site block with your own domain.

```caddyfile
slopes.example.org {
    reverse_proxy 127.0.0.1:4173
}
```

## 2. Keep the current static file server

If Caddy already serves the web files, start just the public reader on the same host. Only `public.mjs`, `mountain.mjs` and `sources.mjs` from the web package are required in its `relay/` folder. Keep the Node process running under your host's service manager.

```sh
node relay/public.mjs --feeds-only
```

Add a path rule alongside your file server. Set `root` to the public site directory. Preserve the `/mountain/` prefix and keep the rule ahead of fallback rewrites to `index.html`.

```caddyfile
slopes.example.org {
    handle /mountain/* {
        reverse_proxy 127.0.0.1:4173 {
            header_up -Cookie
            header_up -Authorization
        }
    }
    @site path / /index.html /privacy.html /tracker.html /app/* /assets/* /maps/* /manifest.webmanifest /style.css /mountain.css /sw.js
    handle @site {
        root * /srv/openslopes/site
        header Cache-Control no-cache
        file_server
    }
    handle {
        respond 404
    }
}
```

If Caddy runs in Docker, use the internal Node service name and port on a shared network. The loopback address in the example refers to the Caddy container in that case. Never expose a private relay directory as a static site.

## 3. Use a separate public feed host

A static host with no proxy can point the website at a different HTTPS origin. Run the feed-only service there behind HTTPS. Alternatively, opt in on an existing **updated** OpenSlopes relay with `PUBLIC_FEEDS=1`. Its backup-only process never exposes feeds. The relay's six private API routes keep their normal authentication.

For Compose, update the scripts, `compose.yaml` and `Caddyfile` without replacing `data`, `backups` or `.env`. Add `PUBLIC_FEEDS=1` to the existing relay `.env` and run `docker compose up -d --force-recreate relay https`. If you rerun `setup.mjs`, restore that optional line afterward. For a Node relay, set `PUBLIC_FEEDS=1` in the service environment, restart it and proxy `/mountain/*` to the same process as `/v1/sync`.

Build the website using only the public origin. Do not include an invitation, path, token, query string or URL fragment.

```sh
PUBLIC_FEED_ORIGIN=https://feeds.example.org npm run build
```

Deploy the new `dist/site` together, including `sw.js`. A separate host sees visitors' IP addresses and the requested report keys. For a private relay whose domain should stay private, use option 1 or 2 instead.

## Verify the route

Use the public origin chosen above. On the first request expect HTTP 200, `Content-Type: text/plain` and `X-OpenSlopes-Fetched-At` in Unix milliseconds. The second request should return 404.

```sh
curl -sS -D - -o /dev/null https://slopes.example.org/mountain/bcdeff232b
curl -sS -D - -o /dev/null https://slopes.example.org/mountain/unknown
```

The reader supports GET and HEAD with exact keys from `relay/sources.mjs`. No client URL, request body or query string is accepted. US map products that require permission remain limited to the authorized private API. Incoming credentials are never forwarded to providers. Responses are plain text so provider HTML stays inert.

The timestamp records when this service obtained a report. A repeat read keeps the same timestamp for the cache lifetime of one minute, or up to a day for the BC snow archive. A provider failure returns 502 for ten seconds before retry. A busy service returns 429. Each process permits 600 public reads and 60 upstream downloads per minute with separate quotas for the private service. Configure access logging and additional rate limits at the proxy to suit your host.
