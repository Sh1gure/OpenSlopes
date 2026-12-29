# OpenSlopes resort website

The root page opens on Klínovec for a first visit. Use `/?resort=klinovec` for a permanent link, `/?resort=klinovec&lang=cs` for Czech or `/?resort=fc76f378a2` for Zermatt. Returning visitors see their last resort. The heart saves resorts in this browser.

The resort and directory footers link to [OpenSlopes on GitHub](https://github.com/Sh1gure/OpenSlopes) and [the English and Czech privacy policy](../web/privacy.html). The source link contacts GitHub only when opened. The policy describes the deployment at slopes.shigure.fyi. If you self-host, check the logging, storage and third-party requests on your host and adjust both languages before publishing.

## Trail map

Open **Layers** to choose trails, lifts, status markers, labels, local details, terrain shading and contours. Select a row to reveal the corresponding route, even when its layer is hidden. Live markers require a fresh report and a reliable match to a mapped route. An unmatched report stays in the list. Zoom in on the flat map for paths, woods and landmarks where available. Use **3D** to inspect relief or **Aerial** for the Klínovec survey.

The website and tracker share the [terrain selection and local map data](maps.md). Each chooses the finest available grid that covers the whole resort. The website loads the selected mountain on demand. A tracker's personal routes, downloads, logbook and friends stay in the tracker.

## Browsing resorts

Open **Browse resorts** or `/?browse=1`. Search for a resort or region, choose a country and switch on **Live trail status only** to compare reports. For example, `/?browse=1&country=CZ&live=1` shows Czech reports. The initial order is most trails open. Add `&sort=name` for alphabetical order. Back restores the filters, search and page. The search string stays in the local history entry.

The browser matches the full atlas before filtering. Checked totals appear immediately, and optional details load as rows become visible. A fresh report with zero confirmed openings qualifies. A lift count alone, map geometry or an expired report cannot supply a trail count. The resort page explains missing reports, failed requests and expired data and links to the operator when available.

For LiftRadar, **Checked** shows when the provider last read this resort’s status successfully. **Last change** shows when the resort last changed the report, when available. Both use resort time. A successful check today can confirm conditions unchanged since yesterday. A new directory download alone cannot make an old check current.

## Updating the 0.3.0 website behind Caddy

The small `OpenSlopes-web-update.zip` is for the original web build with `71ef6e41710f7057` at the top of `sw.js`. Use the complete `OpenSlopes-web.zip` on a new host or if the original map and asset directories are missing.

1. Unzip the update outside the public directory. Keep a rollback copy of the previous website. Copy the contents of `site/` over the previous web build, preserving `assets/`, `maps/` and the existing origin. With the complete ZIP the public files are at its root.
2. Copy `deploy/operators.caddy` beside the website's Caddyfile. Put `import operators.caddy` at the top level, after global options. Put `import openslopes-operators` inside the website block. Follow the [Caddy example](static-site.md) for routing and headers. Keep the existing private relay configuration. The update has no keys and needs no group credentials.
3. Validate and reload Caddy. Open `/mountain/bcdeff232b` on the website. Expect HTTP 200 and a text copy of the operator page. Reload the website once if a previous offline installation still shows the tracker. Leave browser storage intact.
4. Verify the current temperature, wind, snowfall and open counts at the top. Search for `Damska`. The trail and lift have separate status rows. Select one to locate it on the map. Visit `/tracker.html` to check that the existing logbook is accessible.

For a new website with Node.js 24, the complete ZIP also supports `node relay/public.mjs` behind your existing HTTPS proxy. No npm dependencies are needed for that ZIP. The [public reader guide](public-feeds.md) covers caching, separate origins and optional relay integration. Choose one handler for the public route. The Caddy-only setup handles five operators directly. The Node setup also supports the tracker's station and regional requests.

## Using the resort page

- **Conditions.** The current temperature and wind, next 24 hours of forecast snow, and today's open lifts and trails need no interaction. At Klínovec, the resort's reported snow depth is separate from predicted snowfall. For areas without a reported depth, the page displays sunset and sunrise. The top clock uses resort time.
- **Forecast.** Tap a day or **Hourly** for hourly temperature, snowfall, wind, gusts and freezing level. Slide the forecast horizontally on narrow screens. Highs and lows use calendar days at the resort. Hourly snow represents the preceding hour. Missing readings use a dash.
- **Search.** Press `/` or use the search box for ski areas, trails and lifts at the current mountain. Accents are optional. Arrow keys move through suggestions. Press Enter to open one. Choose a lift or trail total for the corresponding list. Select **Open only** to show confirmed openings.
- **Map.** Tap a row to highlight it, or select a mapped line to see the matching row. Expand the map to pan on a phone. Use **3D** where terrain is available. Klínovec has a local aerial survey. Two areas have outlines and six listings have no verified line.
- **Privacy.** The public page requests the selected ski area's forecast from [Open-Meteo](https://open-meteo.com/en/docs) and uses either the configured public feed or the [European public data sources](sources.md#optional-live-data). It does not ask for GPS, open the tracker database or send friend IDs, invitations or recorded positions. Public providers can see the requester's IP address. Saved resorts, units, language and recent reports are stored locally where permitted. The [free weather service terms](https://open-meteo.com/en/terms) apply to non-commercial hosting. Review the terms before a commercial launch.
- **Tracker.** The footer link opens the original tracker, logbook and Friends interface on the same origin. Phone apps and standalone HTML still open on recording. Old invitation links open the tracker review screen. The public page does not install a tracker or download the whole atlas on first visit. The optional tracker installs its offline cache.

## Coverage and failures

The website uses five fixed reports for Klínovec, Whistler Blackcomb, Vail, Breckenridge and Park City. For other European resorts it checks a Czech regional source where relevant, then looks for a unique match in the LiftRadar directory. The report names the area covered, which can be a sector of a larger map. If only totals are known, the counters remain available and the individual map lines have no status markers. Other ski areas display weather and mapped trails, with a link to the operator where available. A missing feed never means a closed resort. Blank statuses and dashes mean there is no verified current value.

While the page is visible, direct reports normally refresh every five minutes and forecasts every ten. Each LiftRadar file is cached for one hour. The displayed check time comes from the source. Directory reports expire within six hours or by resort midnight, whichever comes first. An earlier model or report cannot replace a newer valid copy. Klínovec status expires 30 minutes from the original table check. Its news post has a separate date. North American reports expire two hours from their published time. Forecasts expire after 30 minutes, at an hour of model age or at local midnight, whichever comes first. The page checks again after reconnect or return to the tab. Check the [operator](https://klinovec.cz/aktualne-z-klinovce/) for changes and follow local signs.

If the tracker is connected to a private relay, **Refresh via relay** checks the selected mountain once. Enable **Use relay for public feeds** for regular requests through it. Saving this switch off keeps the private relay out of public status checks. The public homepage works independently of these preferences.
