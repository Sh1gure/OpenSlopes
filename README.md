<p align="center">
  <img src="https://raw.githubusercontent.com/Sh1gure/OpenSlopes/main/web/assets/icon-192.png" width="82" alt="">
</p>
<h1 align="center">OpenSlopes</h1>
<p align="center">
  Check the mountain before you leave. Record the day offline. Replay your favorite run.
</p>
<p align="center">
  <a href="https://slopes.shigure.fyi/?browse=1"><strong>Browse resorts</strong></a> ·
  <a href="https://slopes.shigure.fyi/?resort=klinovec">Klínovec</a> ·
  <a href="https://slopes.shigure.fyi/?resort=6d58238a76">Fichtelberg</a> ·
  <a href="https://slopes.shigure.fyi/tracker.html?resort=klinovec"><strong>Try the tracker</strong></a>
</p>

[![Klínovec resort page with current conditions, trail and lift counts, the seven-day forecast and trail map](https://raw.githubusercontent.com/Sh1gure/OpenSlopes/main/docs/screens/klinovec.png)](https://slopes.shigure.fyi/?resort=klinovec)

OpenSlopes is an open-source ski and snowboard guide and logbook. The **resort website** answers “What’s open today?” The **tracker** records your runs and keeps them on your device. Both use the same maps. You can browse, record and replay without an account or a private server.

**3,950 ski areas** · **69 countries and territories** · **896 detailed local maps** · **English and Czech**

[Run locally](#run-locally) · [Build for a phone](#build-for-a-phone) · [Sharing](#sharing-and-privacy) · [Self-hosting](#self-hosting) · [Feature guide](docs/implementation.md) · [Data and licenses](#data-and-licenses)

## Plan a day

1. **Find a mountain.** Open [Czech resorts with live trail reports](https://slopes.shigure.fyi/?browse=1&country=CZ&live=1). Change the country or turn off the live filter to see the full atlas. Compare open trails and lifts before choosing a resort.
2. **Check the weather.** View the current temperature, wind, snowfall and seven-day forecast. Choose a day to see hourly conditions. The times follow the resort’s time zone.
3. **Find a run.** At [Klínovec](https://slopes.shigure.fyi/?resort=klinovec), search for `Damska`. The trail and lift have their own entries. Select a row to highlight the route or pick a line on the map.

| Klínovec · Czechia | Fichtelberg · Germany |
| :---: | :---: |
| [![Klínovec with the layer controls open over local terrain and woods](https://raw.githubusercontent.com/Sh1gure/OpenSlopes/main/docs/screens/klinovec-layers.png)](https://slopes.shigure.fyi/?resort=klinovec) | [![Fichtelberg with numbered runs, lift lines, contours and open or closed markers](https://raw.githubusercontent.com/Sh1gure/OpenSlopes/main/docs/screens/fichtelberg-map.png)](https://slopes.shigure.fyi/?resort=6d58238a76) |
| 5 m survey, local paths and an optional 2025 aerial photo | Ore Mountains elevation grid and 25 m contours |

Open **Layers** to control trails, lifts, live markers, labels, local details, shading and contours. Zoom in for paths and landmarks or tilt the terrain in **3D**. The build [ranks the available terrain](docs/maps.md#automatic-terrain) by resolution and checks that each grid covers the whole trail and lift network. Both views try the finest complete grid first, then fall back if it cannot load.

**Reading a report.** A dash means the opening count is unknown. A zero means the source reported zero open. Coverage varies by resort. OpenSlopes checks operator reports and discovers additional European resorts through shared directories. LiftRadar’s last check determines freshness, so an unchanged report can stay visible. The last change is shown separately. A total can be available even when individual runs have no reliable map match.

The website captures above show 29 December 2026. Weather by [Open-Meteo](https://open-meteo.com/), operations from [Klínovec](https://klinovec.cz/aktualne-z-klinovce/) and adapted [LiftRadar](https://liftradar.eu/api) data. Map credits and license links are [below](#data-and-licenses).

## Record and replay

| Start a day · Android | Replay a run · iPhone | Compare runs · Android |
| :---: | :---: | :---: |
| ![Czech Android tracker at Klínovec with skiing and snowboarding choices](https://raw.githubusercontent.com/Sh1gure/OpenSlopes/main/docs/screens/klinovec/klinovec-android-cs-final.png) | ![iPhone replay with an aerial photo, a recorded route and an elevation chart](https://raw.githubusercontent.com/Sh1gure/OpenSlopes/main/docs/screens/klinovec/klinovec-iphone-aerial-replay.png) | ![Android side-by-side comparison of two runs with synchronized playback](https://raw.githubusercontent.com/Sh1gure/OpenSlopes/main/docs/screens/klinovec/klinovec-android-laps.png) |

**Take a test run.** Open the [Klínovec tracker](https://slopes.shigure.fyi/tracker.html?resort=klinovec) and choose **Try a sample day**. Six simulated runs let you try the chart, run table and replay without granting location access or adding anything to your logbook. The phone screenshots use simulated rides. See the [illustrated Klínovec tour](docs/klinovec.md) for aerial views, sunlight, meeting points and Watch examples.

- **On the mountain** choose skiing or snowboarding, start recording and wait for a GPS fix. The recorder separates runs, lifts and stops. Pause for travel, then finish and review suggested edits before saving.
- **Afterwards** inspect speed, elevation and grade, compare laps, review season statistics or make a share card. Import timed GPX and supported ski app exports. Export a track or save a protected backup.
- **Away from coverage** the base atlas, recording, replay and logbook work offline in a prepared installation. Save additional map packs in **Guide → Offline maps**. The hosted tracker needs a first online load and enough browser storage. Check offline availability in Settings before leaving.

For all-day recording with a locked screen, use the native Android or iPhone app. Keep the browser tracker visible and the screen awake. Apple Watch can record independently and transfer the day to a paired iPhone.

## Sharing and privacy

Sharing starts off. Both people add each other’s IDs or accept an invitation. Each person chooses what to send to each friend.

| Feature | How it works |
| --- | --- |
| Nearby summaries | Supported phones exchange summaries over Bluetooth. Consenting friends can pass along the latest three days. |
| Live position | Turn it on separately while recording. A fix goes directly to an approved friend over Bluetooth or through an optional [internet relay](relay/README.md). |
| Lost signal | A pin shows the GPS time, becomes last known after two minutes and expires **one hour after the fix**. Stopping sharing requests removal. A disconnected recipient can retain the pin until removal arrives or it expires. |
| Backup | Use a protected export or an optional private backup service. Keep the restore key separately. Export before clearing site storage or changing devices. |

The public site loads forecasts and reports without a friend connection. Providers can see network requests and the requested resort. Your tracker’s local logbook relies on device protection. Plain track exports can reveal locations and dates.

[Website privacy](https://slopes.shigure.fyi/privacy.html) · [What friends receive](docs/nearby.md) · [Backup and recovery](docs/backup.md) · [Public data sources](docs/sources.md#optional-live-data)

## Run locally

Use Node.js 24 or newer and npm. The map data ships with the checkout.

```sh
git clone https://github.com/Sh1gure/OpenSlopes.git
cd OpenSlopes
npm ci
npm run build
npm run public
```

Open the [local resort page](http://127.0.0.1:4173/?resort=klinovec) or [local tracker](http://127.0.0.1:4173/tracker.html?resort=klinovec). The public server includes the website routes used for Klínovec’s report. Weather and current reports require internet access.

For a portable demo, open `dist/OpenSlopes-Klinovec.html` directly. Its companion `dist/Klinovec-screens.html` has 35 annotated views in English and Czech. Keep the two files together.

### Build for a phone

Run the web build first. It generates the shared client used by the native hosts.

| Platform | Getting started |
| --- | --- |
| [Android](android/) | Use JDK 17 and Android SDK 36. Run `cd android` and `./gradlew :app:assembleDebug`. Minimum Android 8. |
| [iPhone and Apple Watch](ios/) | Open `ios/OpenSlopes.xcodeproj` in Xcode 26.1 or later with iOS and watchOS installed. Targets iOS 17+ and watchOS 10+. Select your signing team for physical devices. |

See the [build guide](docs/build.md) for simulator setup, native permissions, Watch pairing and packaging.

### Self-hosting

Serve **only** `dist/site/` as the web root. The [Caddy guide](docs/static-site.md) and [public feed server](docs/public-feeds.md) describe the fixed operator routes. Static hosting alone supports the atlas, weather and European discovery. Klínovec’s operator report needs its public feed route. Review the privacy page for your deployment.

The [optional relay](relay/README.md) runs separately. Keep its credentials, data and backups outside the web root and source control. The public website runs without it.

### Tests and contributions

```sh
npm test
npm run test:maps
npx playwright install chromium
npm run test:site
npm run test:ui
```

The [verification notes](docs/verification.md) describe the checks and device limitations. The [map guide](docs/maps.md) explains the atlas and the [source guide](docs/sources.md) covers rebuilding it. For a missing or incorrect report, include the resort link, local time and public operator source in an issue. Remove personal tracks, private invites and recovery details from screenshots.

## Data and licenses

- Original code is available under the [MIT license](LICENSE). OpenSlopes is independent of Slopes, openGym and the resorts shown.
- Ski data from [OpenSkiData](https://www.openskidata.org/) and [OpenSkiMap](https://openskimap.org/), © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The [modified map database](web/maps/) is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
- Terrain includes Mapzen Terrain Tiles. Klínovec uses a processed DMR 5G survey and a cropped 2025 orthophoto © [ČÚZK](https://ags.cuzk.gov.cz/opendata/). See [map credits](docs/map-credits.txt) for the survey, imagery and regional sources.
- [LiftRadar](https://liftradar.eu/api) status data and the ČÚZK orthophoto are adapted under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Review [provider terms](docs/sources.md#optional-live-data) and [bundled notices](web/assets/NOTICES.txt) before redistributing or hosting.

Weather, GPS, trail matching and terrain models are estimates. Check posted closures and patrol instructions on the mountain. Friend sharing cannot guarantee emergency contact.
