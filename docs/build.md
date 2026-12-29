# Build and test

The shared client, two phone hosts, Apple Watch and extensions, optional relay and backup service and all base maps live in this folder. Extract the full source ZIP before opening a native project. It includes the generated client files. A clean checkout needs the web build first.

## Shared client

Use Node.js 24 or newer with npm for the ES module, JSON import and Web Crypto features. Run these commands from the folder with `package.json`.

```sh
npm ci
npm run build
npm test
npm run test:maps
```

`npm run build` refreshes the bundled notices and creates these outputs.

| Output | Use |
| --- | --- |
| `dist/OpenSlopes.html` | Standalone desktop version with all maps embedded. Open the file directly. |
| `dist/OpenSlopes-Klinovec.html` | Offline standalone with Klínovec selected. Also accepts `?view=aerial`, `parezovka`, `directory`, `conditions`, `sun`, `guide` or `sample`. |
| `dist/Klinovec-screens.html` | Bilingual offline screenshot gallery with links to the adjacent Klínovec app. |
| `dist/site/` | Public website at `/` and optional offline tracker at `/tracker.html`. |
| `dist/phone/OpenSlopes.html` | Interface for the native hosts, which read packed map blocks from their own bundles. |
| `dist/phone/resorts.json` | Public search index for Apple Spotlight and Shortcuts. |
| `dist/phone/public-patterns.txt` | Fixed public resource patterns checked by both phone hosts. |
| `dist/recording-mesh.js` | Shared code for refreshing messages while recording with the display locked. |

Rerun the build after changes in `web/`, the public resource lists, shared source, gallery template or [Klínovec screenshots](screens/klinovec/). Native builds copy the relevant generated phone files and `web/maps/`. The gallery is a separate file and adds no weight to the phone apps. The map import tools are needed only to [update the map data](maps.md).

## Browser and self-hosting

- `npm start` serves the source without an offline worker. After `npm run build`, use `npm run public` for the release [website](website.md) and public operator feeds. Visit [Klínovec](http://127.0.0.1:4173/?resort=klinovec) or the [browser tracker](http://127.0.0.1:4173/tracker.html?resort=klinovec). Set `PORT` to change the listener.
- Use the [Caddy deployment](static-site.md) or the [public reader](public-feeds.md). Static files alone support weather, maps and European discovery. Klínovec and four North American operator reports require a website route such as `/mountain/bcdeff232b` on the same origin or the configured public feed origin. Keep the tracker on a dedicated HTTPS origin because site storage and script trust are shared across an origin.
- `python3 tools/package.py --website` creates the full website, small 0.3.0 update, relay and source archives, rebuilds the portable ZIP and retains any existing mobile releases in the checksum list. It does not rebuild phone binaries. The full web ZIP contains the selected static files at the root and a Node.js server under `relay/`. The small update uses `site/` for public files. See [update instructions](website.md).
- Serve JavaScript as JavaScript and `.gz` maps as binary files. The app also understands responses transparently decompressed by a web server. Avoid returning `index.html` for missing assets. Allow service-worker updates. The included [local server](../tools/server.mjs) shows the content types and policy headers.
- For offline tracking, open `/tracker.html` once while connected. Check **Settings** for **Available offline** before switching off data. Reload after closing older tabs when updating the hosted version. Export a backup before moving between web addresses or browsers.
- Recent Safari and Chromium engines support the local maps. Browser permissions and background execution vary. For all-day GPS and automatic nearby exchange, use a phone build.

## Internet relay

The [relay guide](../relay/README.md) covers private invites, Docker Compose, an existing reverse proxy, direct Node HTTPS and local testing. `node relay/setup.mjs` and `npm run relay` are enough for a local browser test. No npm dependencies are required for the server. Add `ENABLE_BACKUPS=1` and a separate `BACKUP_DIR` to the server environment for optional private backups. Keep `relay/data/`, `relay/backups/` and `relay/.env` outside source control. The packaging script selects only the host scripts, their instructions, the two proxy configuration files and license for the relay ZIP.

The web app needs permission to connect to the configured HTTPS host in the site's Content Security Policy. The included server allows HTTPS and loopback testing. The native apps use a separate endpoint client, so their web views continue to render only local content.

## Android

The local APK targets SDK 36 with a minimum SDK of 26. Use a current Android System WebView. For a build from source, install JDK 17 and Android SDK 36, set `ANDROID_HOME` or use Android Studio’s local SDK configuration, and open the `android` folder. The Gradle wrapper downloads its dependencies on first use.

```sh
cd android
./gradlew :app:assembleLocal :app:assembleDebug :app:lintLocal
```

`app/build/outputs/apk/local/app-local.apk` is an installable non-debuggable local build. It uses the build machine’s Android development signing certificate. For a private install, copy the APK to your Android phone and open it, or use `adb install -r app/build/outputs/apk/local/app-local.apk` with a selected test device. Updating an existing installation requires the same signing key. Export your days before changing installations. Keep your signing keys separate from this project.

The `debug` variant enables WebView inspection for the emulator tests. For public distribution, build and sign the `release` variant with your own signing credentials and choose your own application ID. No signing keys are included.

[MainActivity](../android/app/src/main/java/org/openslopes/app/MainActivity.java) serves bundled content through a local WebView origin and handles OS permission requests and files. [TrackService](../android/app/src/main/java/org/openslopes/app/TrackService.java) writes the active GPS recording to a local SQLite journal. Nearby discovery uses BLE. [RecordingMesh](../android/app/src/main/java/org/openslopes/app/RecordingMesh.java) checks for an available [Android JavaScript sandbox](https://developer.android.com/develop/ui/views/layout/webapps/jsengine) before offering locked sync. The manifest now includes [internet access](https://developer.android.com/develop/connectivity/network-ops/connecting) for the optional [RelayClient](../android/app/src/main/java/org/openslopes/app/RelayClient.java). Local and release builds require HTTPS. The debug-only [network policy](https://developer.android.com/privacy-and-security/security-config) permits HTTP on 127.0.0.1 for the emulator test.

[Health Connect](https://developer.android.com/reference/android/health/connect/datatypes/ExerciseSessionType) support in this app uses Android 14+ platform classes. [Workouts](../android/app/src/main/java/org/openslopes/app/Workouts.java) requests exercise, distance and heart permissions per action. [HeartMonitor](../android/app/src/main/java/org/openslopes/app/HeartMonitor.java) uses a standard Bluetooth heart-rate characteristic separately. Denied health access leaves GPS available. The Health Connect rationale page, location service, Bluetooth, notifications, app links and packaging rules are declared in the Android source.

## iPhone, iPad and Apple Watch

Use Xcode 26.1 or later on a Mac with both the iOS and watchOS platforms installed. The app targets iOS 17+ and watchOS 10+. Development used Xcode 26.1.1 with the 26.1 simulators.

1. Open [OpenSlopes.xcodeproj](../ios/OpenSlopes.xcodeproj) and select the **OpenSlopes** scheme.
2. Select a simulator and press Run. On an Apple silicon Mac you can also unzip `OpenSlopes-iOS-Simulator.zip` and drag `OpenSlopes.app` to a running compatible Simulator.
3. For paired tests, create and pair a disposable iPhone and Apple Watch in Xcode. Boot both. The iPhone app embeds `WatchSlopes.app` and `Controls.appex`. The Watch app embeds `WatchDisplays.appex`. The simulator archive cannot be installed on a physical phone.
4. For devices set your development team on all four targets. Choose available bundle identifiers. Keep the extension and Watch identifiers under the corresponding parent, and match `WKCompanionAppBundleIdentifier` in [Watch-Info.plist](../ios/Watch-Info.plist) to the phone app. Ensure your team can provision HealthKit for the phone and Watch and the same App Group for the Watch and its extension. If changing `group.org.openslopes.app`, change [Watch.entitlements](../ios/Watch.entitlements), [WatchWidgets.entitlements](../ios/WatchWidgets.entitlements) and [WidgetStore.swift](../ios/WidgetStore.swift) together. The simulator scripts use the original identifiers.
5. Choose the connected device and run. Allow precise location when recording. Bluetooth in Friends, a heart sensor, notifications and Health access have separate purposes. Verify radio discovery and background behavior on physical phones.

[App.swift](../ios/App.swift) loads the bundled app in a WKWebView and provides a file picker, export sheet, camera scanner and native messaging. [Recording.swift](../ios/Recording.swift) saves fixes in Application Support. [RecordingMesh.swift](../ios/RecordingMesh.swift) runs the shared worker in JavaScriptCore during authorized recordings. GPS and Bluetooth background modes are declared in `Info.plist`.

[RelayClient.swift](../ios/RelayClient.swift) uses an ephemeral [URLSession](https://developer.apple.com/documentation/foundation/urlsession) with redirects, cookies and caching disabled. Only debug simulator testing permits HTTP loopback.

[PairLink.swift](../ios/PairLink.swift) uses [Watch Connectivity](https://developer.apple.com/documentation/WatchConnectivity/WCSession). Phone and Watch exchange controls and pending recording files. Replies to recording commands include a timestamped, coordinate-free activity snapshot so the controls can update even when the background status is delayed. Only the separate recording transfer carries the track. The Watch complication group holds a limited stats and conditions cache. [RideActivity.swift](../ios/RideActivity.swift) manages [Live Activities](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities). The iPhone controls require iOS 18+ in Control Center. Live phone HealthKit workouts use iOS 26+. [Shortcuts.swift](../ios/Shortcuts.swift) exposes voice actions and public resort search. No personal track is indexed in Spotlight.

## Verification

```sh
npx playwright install chromium
CREW_FULL=1 npm run test:all
npm run test:protocol
```

`test:all` rebuilds the clients, then runs the unit, atlas, website, browser, feature, migration, sharing, relay, TLS and offline gallery suites. Set `CADDY_BIN` to exercise the proxy too. Run an individual suite with `npm run test:migration`, `npm run test:review` or another script from [package.json](../package.json). Run `npm run build` first when invoking standalone or production tests. The UI tests start an ephemeral localhost server and use isolated browser profiles. They simulate GPS, switch the browser offline and exercise the standalone file, replay, imports, backup restore, QR codes, friend consent and layout changes. The protocol suite requires `java`, `javac` and `swiftc`. On macOS it also exercises the Apple JavaScriptCore worker.

The TLS test uses a local OpenSSL installation, generates a one-day test certificate and exercises the server scripts in a temporary directory. If `CADDY_BIN` is set to an installed Caddy executable, it also verifies the reverse-proxy route locally. The browser test uses an ephemeral shared group and a simulated clock to check expiry after an offline restart.

Most browser tests supply local fixtures. To check changes against the [live sources](sources.md), run `LIVE_MOUNTAIN=1 node tests/browser-klinovec.mjs` with an internet connection. Those screenshots can contain time-sensitive data. Review the date and source before reusing them.

The independent Java and Swift checks use temporary output directories.

```sh
CHECKS=$(mktemp -d)
javac -d "$CHECKS" android/app/src/main/java/org/openslopes/app/RideCounter.java \
  android/app/src/main/java/org/openslopes/app/HeartReading.java tests/NativeChecks.java
java -ea -cp "$CHECKS" org.openslopes.app.NativeChecks
swiftc ios/RideJournal.swift ios/DayPacket.swift ios/RideStats.swift ios/HeartSamples.swift \
  tests/watch/main.swift -o "$CHECKS/watch-test"
"$CHECKS/watch-test"
```

For iOS, use Product → Test in Xcode on a clean English-language simulator. The tests record simulated positions, relaunch the app, and verify ID and logbook persistence. If Xcode reports metadata errors while signing, choose an unsynced Derived Data directory on the local Mac.

The extra iOS relay test needs a second installation. The local harness supplies it. With a fresh simulator running, set `UDID` to its identifier and `DERIVED` to a temporary build directory. Use a debug simulator build and grant test location access before running the harness. Only the simulator receives synthetic coordinates.

```sh
xcodebuild -project ios/OpenSlopes.xcodeproj -scheme OpenSlopes -configuration Debug \
  -destination "platform=iOS Simulator,id=$UDID" -derivedDataPath "$DERIVED" build-for-testing
xcrun simctl install "$UDID" "$DERIVED/Build/Products/Debug-iphonesimulator/OpenSlopes.app"
xcrun simctl privacy "$UDID" grant location org.openslopes.app
node tests/ios-relay.mjs "$UDID" "$DERIVED"/Build/Products/OpenSlopes_*.xctestrun
```

Test the offline cutoff with `node tests/ios-relay.mjs "$UDID" "$TESTRUN" expiry`. Set `TESTRUN` to the full generated `.xctestrun` path. For a paired Watch, set `WATCH_ID` to its simulator identifier and run `node tests/ios-watch.mjs "$UDID" "$WATCH_ID" "$TESTRUN"`. Add `handoff` to pause the Watch and continue on iPhone. Use separate clean installations for independent scenarios.

For Android use three **disposable** API 34+ emulators with shared Bluetooth emulation and a recent WebView. Install the debug APK on each with runtime permissions granted and open it. Replace the emulator serials below with yours. Run these from the project root in order. The scripts change test device location, power state, permissions and app data. They reject physical-device serials.

```sh
node tests/android-pair.mjs emulator-5560 emulator-5562 pair
node tests/android-pair.mjs emulator-5560 emulator-5562 locked
node tests/android-pair.mjs emulator-5560 emulator-5562 lockedRelay emulator-5564
node tests/android-pair.mjs emulator-5560 emulator-5562 bothLocked
node tests/android-pair.mjs emulator-5560 emulator-5562 privacy
```

The test outputs go to `test-results/`. The [nearby guide](nearby.md) covers the sharing boundaries, OS limits and troubleshooting.

For internet relay tests, install a fresh debug APK on two disposable emulators **without** `-g`. Start both apps. Run `node tests/android-pair.mjs emulator-5560 emulator-5562 internet`. This sets up a temporary loopback relay with `adb reverse`. It checks Bluetooth permissions are absent, allows GPS on the sender only, verifies locked sending, restarts the receiver offline and checks a withdrawal. The internet test is independent of the Bluetooth sequence above.

To check a transition between channels, use two disposable phones and run `pair` followed by `handoff`. This is a separate sequence. It first makes the relay unreachable and waits for a direct Bluetooth fix. It then disables nearby sync on the receiver, restores internet access on the sender and checks for a newer pin with the sender asleep. Both relay tests remove the temporary pair at the end.

To test summaries with GPS denied on Android 12+, use two fresh disposable emulators. Install the debug build without `-g` and open the app on both. Run `node tests/android-pair.mjs emulator-5560 emulator-5562 summaries` instead of the full sequence. It grants only Nearby devices, checks that neither emulator has given location access and verifies both run counts without a position.

For the Klínovec test, start the debug app on a disposable Android emulator with precise location allowed. Run `node tests/android-klinovec.mjs emulator-5560`. Append `--cached-fix` to hold the last coordinate across a restart and exercise GPS reacquisition. Add `--health` only on a test profile with the corresponding exercise and distance permissions. Run `node tests/android-expiry.mjs emulator-5560` on a separate clean installation to test offline pin removal with no GPS permissions. If `adb` is outside your path, set `ADB` to the SDK's full executable path.

For the longer exercise, start with an empty English debug app on a separate disposable Android 14 emulator. Run `node tests/android-hour.mjs emulator-5560` with the appropriate serial. Allow about 62 minutes of uninterrupted wall time. This test grants location and notification permissions on that emulator, injects a synthetic six-run Klínovec route at one-second intervals, turns the emulator display off, checks recording status and tracks when the offline UI and the idle relay remove an original fix. It never advances the clock. A host sleep or a clock adjustment invalidates the interval check.

For the mixed relay test start a clean Android debug installation and a clean, English-language iPhone simulator with location granted. Run `node tests/mixed-group.mjs "$UDID" "$TESTRUN" emulator-5560`. This changes test location, relay and contact state on both devices. It observes the actual app-to-app messages through a local server. It does not test the physical Bluetooth radios.

For the cross-platform backup check, start again with two empty English debug installations on disposable simulators. Run `node tests/mixed-backup.mjs "$UDID" "$TESTRUN" emulator-5560`. The test creates a temporary local account, imports a synthetic GPX, backs up just one selected item and restores it on the iPhone. Use test devices only. The temporary server is removed on exit. The two test logbooks remain on the simulators.

### Offline review in other browsers

The default `npm run test:review` checks the standalone Klínovec app and gallery in Chromium. To test a release archive directly, unzip it and set `REVIEW_ROOT` to the directory containing both HTML files. Optional engine checks use the versions supplied by Playwright.

```sh
npx playwright install firefox webkit
REVIEW_ENGINE=firefox npm run test:review
REVIEW_ENGINE=webkit npm run test:review
```

These are desktop browser engine tests. The native phone and watch tests run separately.

### Full-day recovery

Use a fresh disposable installation that has never been opened. The test refuses to overwrite an existing journal. It loads a synthetic Klínovec recording of 27,440 GPS fixes, a 40-minute lunch interruption and 48 runs. The test apps save this day to the local logbook. These tests exercise restart and review of an existing journal. They do not measure eight hours of battery use.

- Android requires a freshly installed debug APK, an emulator, Python 3 with SQLite and the Android SDK platform tools on the path (or set `ADB`). Run `node tests/full-day.mjs emulator-5560`. The fixture uses the older recording schema and exercises the upgrade, recovery, save and replay of the last run after a restart.
- For iOS, build for testing and install the Debug app on a fresh booted iPhone simulator. Run `node tests/full-day.mjs "$UDID" "$TESTRUN"`. The test app encounters an interrupted final JSON line after the last complete fix. The Swift tests also check a resumed fix followed by another restart.
- Run `node tests/browser-gaps.mjs` for the Czech chart, gap times, keyboard navigation, gap list pagination and layout tests for the same day. The test browser uses a North American device clock with the map set to Prague time.

## Packaging

After `npm run build`, `python3 tools/package.py` creates a two-file Klínovec review ZIP plus source, relay and static web archives in `dist/`. To include a local Android build and a Release iOS simulator app, pass `--apk android/app/build/outputs/apk/local/app-local.apk --simulator /path/to/Release-iphonesimulator/OpenSlopes.app`. The packaging script verifies the bundled maps and generated phone files, excludes caches and local credentials, and writes `SHA256SUMS`. Device signing and app-store submission are separate steps.
