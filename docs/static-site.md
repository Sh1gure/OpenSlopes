# Serve the website and operator reports with Caddy

Use this setup if Caddy already serves the website and you want to keep the private relay separate. Caddy reads five individual operator pages. Other European reports use direct browser requests to https://liftradar.eu and https://data.skiresort.cz. If you restrict connect-src to specific domains, allow both origins alongside the forecast provider. The visitor needs no account, invitation or relay connection. The forecast comes from Open-Meteo independently. For snow stations, regional reports, caching and request limits, use the [public feed service](public-feeds.md) instead.

## Add reports to an existing Caddy site

1. Replace the public files with the new web build, including `index.html`, `privacy.html`, `tracker.html`, `app/`, `assets/`, `maps/`, both stylesheets, the manifest and `sw.js`. Keep the old build separately if you need to roll back. Never copy a private relay's configuration, credentials or data into the website.
2. Copy [operators.caddy](../deploy/operators.caddy) next to your **website** Caddyfile. Put the file import at top level after any global options. Import the route inside the website block. Leave the private relay site untouched.
3. Keep static handlers and any fallback rewrites inside the final `handle`. If your site already has security and cache headers, keep them in the static handler so the operator reports retain their own restrictions. Use the complete [Caddyfile](../deploy/Caddyfile) for a sample including those headers.

```caddyfile
import operators.caddy

slopes.example.org {
    import openslopes-operators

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

Replace the example domain and directory. Keep the default same-origin feed setting when building the site. If you previously set `PUBLIC_FEED_ORIGIN`, unset it and rebuild. Validate the running service's configuration before reloading it. Use your actual path and service manager.

```sh
caddy validate --config /etc/caddy/Caddyfile
caddy reload --config /etc/caddy/Caddyfile
```

For **Klínovec only**, keep the `import openslopes-operator bcdeff232b` line and remove the four imports below it in `operators.caddy`. No client-provided URL is accepted. Each key requests one fixed HTTPS page. The proxy drops visitor cookies, request headers, request bodies and query strings. The response is plain text with a restrictive content security policy. Redirects and upstream errors become HTTP 502. These direct routes do not cache or combine requests, so use the [public feed service](public-feeds.md) for a busy site.

## Try the supplied configuration locally

From the extracted full website ZIP, run the following command using Caddy 2.11 or later. For the small update, set `SLOPES_ROOT` to the complete updated public directory. In a source checkout, use `SLOPES_ROOT="$PWD/dist/site"` after `npm run build`.

```sh
SLOPES_ROOT="$PWD" caddy run --config deploy/Caddyfile
```

The sample defaults to [the loopback interface on port 8080](http://127.0.0.1:8080/). Use this standalone command only if there is no other Caddy process using the default admin port. For public hosting, the sample accepts `SLOPES_SITE` for the domain, `SLOPES_BIND` for the listening address and `SLOPES_ROOT` for the absolute public directory. If you already run Caddy, prefer the existing-site steps above.

## Check the result

Load the website while online and reload once to pick up the replacement service worker. Open `/mountain/bcdeff232b` on the same origin. Expect HTTP 200 and a text copy of the [Klínovec operations report](https://klinovec.cz/aktualne-z-klinovce/). A 404 indicates a missing route or a disabled key. The website's own HTML indicates a fallback rewrite. A 502 indicates the operator request failed. Check the operator directly if the report cannot be read. Connecting a private group does not configure the website.

The source checkout includes `deploy/check.mjs`. It creates a temporary local site and a simulated operator. From a source checkout, run `node deploy/check.mjs` to test the five exact routes, Klínovec-only mode, omitted credentials, website file restrictions, safe response headers and error behavior. Set `CADDY_BIN` to an absolute binary path if Caddy is outside your PATH. Add `--live` to also parse the five public resort pages. The local and live checks passed with Caddy 2.11.9. Operators can change their report pages at any time.

For details on request rewriting and response handling, see the Caddy documentation for [reverse proxies](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy), [imports](https://caddyserver.com/docs/caddyfile/directives/import) and [URI rewriting](https://caddyserver.com/docs/caddyfile/directives/rewrite).
