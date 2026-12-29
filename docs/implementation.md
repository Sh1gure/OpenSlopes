# OpenSlopes 0.3 feature review

The approved scope contains 90 independent choices. The ID in the first column matches the December 2026 review. Each note describes where to use the feature or which dependency limits it.

| ID | Choice | Implementation and limits |
| --- | --- | --- |
| A1 | Separate runs, lifts and stops | The recorder separates changes in elevation, lift rides and stops. A sustained wait near a turn helps find the end of one run and the next departure. Corridor matching includes flat and downhill lifts. Estimates need field validation. |
| A2 | Clean up noisy GPS and elevation | Isolated jumps, drift and brief speed spikes are filtered. The chart and peak use the same time-weighted readings. Day → Run table flags signal gaps, weak or sparse fixes, missing elevation and unusually high readings that were reduced. |
| A4 | Cat skiing | Map → Options → Cat skiing. Identifies assisted climbs with a lower vertical threshold and separates snowcat rides. |
| A6 | Automatic resort tagging | A route sample is matched against nearby trails. Finish offers linked resorts, single-resort choices and an unmapped option. |
| A7 | Start, pause and finish reminders | Settings → Recording reminders. Optional lift proximity checks while the app is open. The phone apps can schedule pause and end-of-day notifications. Delivery depends on OS permissions and power settings. |
| A8 | Drive-away detection | Possible driving at the end of a recording produces an optional trim. Restore the original points on the saved day. |
| A9 | All-day recording reliability | Pauses automatically after recovery from the on-device GPS journal. Signal, battery and storage warnings. Recovery checks include a forced Android process stop, a truncated iPhone journal and 27,440 GPS fixes on both platforms. Cold-weather endurance needs field testing. |
| C1 | Live dashboard | Expand Run details while recording for current and previous laps and time split. |
| C2 | Run-by-run table | Day → Run table. Sort by any column, see moving, riding and idle time and tap a run to replay it. Blue marks the day’s maxima. Stars compare individual recorded ski or snowboard runs within that sport. Samples and manual days never count. |
| C3 | Linked charts and map | Day → Top speed jumps to the matching fix on the map. Scrub graphs by elapsed time or jump to the highest altitude, speed or absolute grade. Recording gaps lets you jump to either side of a pause or missing GPS interval. Resort time uses an offline time zone lookup. |
| C4 | More accurate trail names | Distances along compatible map segments give approximate trail labels and ambiguous results. Select a leg to enter a name. |
| C5 | Compare two of your runs | Day → Compare. Align two runs from this or another saved day at their first movement. View both routes on one map or on separate maps. Inspect times, differences, distance, speed and elevation. Stops during a run count toward its duration. |
| D1 | Search and filter the logbook | Logbook → Find days. Search notes, conditions, visits, trip names, activity and source or filter by favorites and partners. |
| D2 | Season comparisons and records | Stats → Compare seasons. Includes cumulative curves, streaks and lifetime comparisons. Select a hemisphere preset in Settings. |
| D3 | Resort and country history | Stats → Your mountains. Rotate the visited-resort globe or select a resort, country or tagged partner. |
| D4 | Pass value calculator | Stats → Pass value. Enter your own prices. Multiple sessions on a date count once. |
| D8 | Share cards | Day → Share card. Preview selected stats, an illustration, a one-time device photo, terrain, route, speed colors, your resort history or a separately approved friend comparison. Only the rendered PNG is exported. |
| E1 | Unified search | Search on the map. Find towns, trails, places, saved days and coordinates. Filter by region, pass or favorite. Klínovec includes names with and without diacritics. |
| E2 | Resort guide | Guide groups visited days, slopes, sectors, passes, elevation and operator links. At Klínovec it includes four numbered ski-school meeting areas and three parking groups. Search prioritizes favorites, nearby areas and trips. |
| E3 | Detailed trail and lift cards | Browse trails and lifts or tap a line. Slope angles use a rolling distance of roughly 40 m. Capacity depends on operator and map data. |
| E4 | Amenities and mountain landmarks | Guide → Places & paths. Lift stations use the global atlas. Detailed OSM places, paths and woods cover selected regions, including Czechia. At Klínovec, search by parking group or meeting point. The marked areas are approximate. |
| E5 | Compass and orientation | Compass shows course or optional device heading. The map is north up. Restore the resort view or recenter the live recording. |
| E6 | Compare mountains | Guide → Compare. Shows the share of mapped trail length in each grade and angle band. |
| E8 | Map corrections | Guide → Map corrections, or Correction on a trail card. Approve local changes and export reports for review. No changes are automatically sent upstream. |
| F1 | Official trail maps | Guide → Trail maps. Open a listed official or archive map, then import a permitted PDF or image. PDF viewing uses the system file handler. |
| F2 | High-resolution topographic maps | Map layers include contours, shaded terrain and forest, road and cliff overlays in covered areas. Klínovec has a 5 m ČÚZK DMR 5G grid with a regional Mapzen surround. Other terrain coverage and spacing vary. |
| F4 | Satellite imagery | At Klínovec, select Layers → Aerial photo for the offline 2025 ČÚZK survey, also in 3D and replay. Elsewhere use Offline maps to add NASA MODIS regional imagery for a date. Cloud and coarse pixels are possible. |
| F5 | Downloadable resort packs | The base catalog works offline. Optional terrain downloads have estimates, checksums, refresh, remove and a combined storage budget of 128 MB. |
| F6 | Custom offline regions | Offline maps → Draw region. Terrain, overlays and optional imagery use the bounding box of the selected region. The chosen area is visible to tile providers. |
| G1 | Lift operations | Phones and the website automatically [discover European reports](sources.md#optional-live-data). Phones also support 17 individual operator pages. Manual refresh, operator links and timestamped JSON imports remain in Guide → Conditions. The Klínovec table has a retrieval time and expires in 30 minutes. |
| G2 | Trail status and grooming | Status filter, grooming where reported, dimmed closures and map symbols for matched lines. Ambiguous and unmatched entries remain unmarked. |
| G3 | Mountain forecast | Update forecast retrieves Open-Meteo data for the resort center. Night and day are split at 06:00 and 18:00 in the resort time zone. Temperature, wind, freezing levels and gust flags are model estimates. |
| G4 | Snow comparison for favorites | Conditions → Compare favorites. Sort the preceding three days or next five. The resort forecast shows the prior 30 days of modeled snowfall. |
| G5 | Snowpack history | Conditions → Measured snowpack. Czech and BC stations include historical medians when enough years exist. Swiss IMIS stations show recent snow depth. Reading dates and retrieval times are separate. |
| G6 | Community snow reports | Voluntary group snow reports. The selected relay sees the resort, surface and time. No rider identity or track. Reports dissolve after 24 hours or a relay restart. |
| G7 | Ski patrol and coordinates | Ski patrol & coordinates. Verified listed contacts for selected areas, operator links where available, accuracy and fix time. Calling and sharing require a tap. |
| G8 | Official avalanche bulletins | Map or route → Avalanche bulletins. Intersect downloaded boundaries, check times and open the original advice. Coverage includes Switzerland, parts of Austria and Italy, Krkonoše and Jeseníky. Klínovec has a rescue link and no local rating. Canada opens the provider. US map data needs an authorized relay. |
| H1 | Personal map library | Map library or long press the map. Organize pins, routes and areas by collection, color, symbol and notes. Toggle visibility independently. |
| H2 | Save a recorded route | Day options → Save route. Duplicate, crop or hide the saved copy independently of the recording. |
| H3 | Import and export map files | Map library → Import or export GPX, GeoJSON and KML. Geometry support varies by format. Timed activity imports are separate. |
| H4 | Route drawing | Map library → New route. Tap, draw, adjust, undo, redo, close or retrace. Follow a saved line on the map. |
| H5 | Snap routes to paths | Enable snapping while planning in detailed regions. Uses connected path and road geometry with manual fallback. Access and winter suitability require local confirmation. |
| H6 | Distance measurement | Measure a new line or choose a range on a saved route. |
| H7 | Route profiles | Terrain & sun on a trail or route. Profile grade and terrain angle are calculated separately. |
| H8 | Share places and collections | Map library → Share. Select a collection or individual items. Pick a friend and allow notes or future edits separately. A withdrawal reaches the other device at the next successful exchange. Saved copies may remain. |
| I1 | Personal heatmap | Terrain & history → Personal heatmap. Zoom and show or hide lifts. The track overlay stays local. |
| I2 | Aspect, steepness, flats and cliffs | Combine slope, aspect, flats and abrupt terrain estimates. Resolution limits apply, especially beyond detailed areas. |
| I3 | Ridges and gullies | The curvature overlay highlights ridges, gullies and rolls estimated from the elevation grid. |
| I4 | First sun and exposure | Terrain & sun estimates first sun and exposure. Forest masks apply where available. Dates and hours default to map time near a resort. Change to device time or UTC. UTC is used away from known zones. |
| I5 | Sunlight simulator | Map layers → Sunlight. Move the time slider in 15-minute steps, change days or pick a date. The time label includes the UTC offset on clock-change days. |
| I6 | Snow preservation model | Snow preservation is a relative shade and terrain index. It does not predict snow cover. |
| I7 | Wind loading simulator | Wind direction changes the modeled loading index. Check official bulletins separately. |
| I8 | Inspect any map point | Adjust opacity and combine layers. Inspect a point for coordinates, slope, aspect, elevation, resolution and modeled values. |
| J1 | Invites and profiles | Friends → Invitations. Pass a one-time link or QR, then accept or decline. Use the private inbox or return the encrypted response manually. Profile image sharing is optional per friend. |
| J2 | Friend pins with context | Pins show fix time, accuracy, age and likely mapped feature. Tap a label or use Enter to open details. Overlapping markers offer a choice of friends. Check your own location for distance and bearing. The recent label lasts two minutes. Each pin expires one hour after its GPS fix, including after an offline restart. |
| J3 | Same-resort sharing rule | Friend → Sharing & alerts. The same-resort option needs two fresh mapped check-ins and an explicit per-ride pin grant. Restricted updates require both apps open. Pause and finish revoke the grant. |
| J4 | Friend arrival alerts | Enable check-ins and arrival alerts for a contact. Each matching start produces at most one alert while the app can process incoming check-ins. |
| J5 | Rode together | Day options → Rode together. Local tags and mutual-summary date and resort suggestions. |
| J6 | Daily comparisons | Friend → Shared days & totals. Compare private totals for a date, including splits. Available summaries cover the latest three groups by date, sport and resort online, or three entries nearby. |
| J7 | Private season leaderboards | Friends → Compare. Both people opt into season comparisons. Only matching season start months are ranked. Includes ties, change from the prior season and head-to-head totals. |
| J8 | Opt-in speed ranking | Sharing & alerts → Include season top speed. Mutual permission is separate from sharing speed in a daily summary. |
| J9 | Group replay and lap comparison | Day options → Share a recorded section. Select a contact and confirm the exact range each time. Shared tracks expire after seven days. Friend → Shared tracks opens group replay or aligned laps. |
| K1 | Plan upcoming trips | Friends or Logbook → Trips. Set dates, multiple resorts, countdown, edits and cancellation. |
| K2 | Trip invitations | Organizers create single-use invitations and manage participants. Guests can leave or request a permanent friendship. |
| K3 | Temporary trip contacts | Temporary contacts are scoped to active dates and trip resorts. Per-contact summary and pin choices start off. Removing a member or leaving ends temporary access after exchange. |
| K4 | Trip dashboard | Trip view combines participating contacts, available reports and resort links with matching days and personal totals. |
| K5 | Past trips and totals | Select existing days in a trip. Past trips show totals, best days and riders where shared. |
| L1 | Apple Watch recording | Start on Watch, even away from the iPhone. Use the paired iPhone to review and save a completed recording. Heart data can be omitted. Watch-only recording does not send live pins. |
| L2 | Watch and phone controls | Settings → Watch & lock screen. Choose a default recorder, control the other reachable device, see pending copies and transfer progress, send a safety copy at 15% battery or move a paused day to iPhone. Resume explicitly. |
| L3 | Watch shortcuts and protection | Watch face and Smart Stack entries for the latest stats, lifts and forecast. Action button workout intents, Double Tap for the main action and optional Water Lock require compatible hardware and OS settings. |
| L4 | Apple Health and Fitness | Fitness → Save workout or start an optional Apple workout. HealthKit manages measured energy and credit toward rings. Configure your zones locally. Heart permissions and Bluetooth sensor access are separate. |
| L5 | Android Health Connect | Fitness on Android 14+ uses Health Connect. Each read or write requests the corresponding data types. The app checks for overlapping workouts and uses stable record identifiers. |
| L6 | Heart-rate sensors | Fitness → Pair monitor for standard Bluetooth heart sensors. Also reads authorized health samples. Live Apple workouts support Watch and compatible sensors selected by HealthKit, including supported AirPods on iOS 26+. Sensor hardware still needs testing. |
| L7 | Fitness analytics | Day → Fitness. Measured heart rate, zone time, effort by run or climb, missing-signal gaps and optional calorie estimates. Estimates stay local. Heart data is omitted from friend, file and cloud exports. |
| M1 | Lock-screen stats and controls | The Android recording notification and iPhone Live Activity show current and last-run data with pause, resume and finish controls. Live Activities use the Lock Screen and a compatible Dynamic Island. |
| M3 | Siri and system shortcuts | Apple App Shortcuts for recording, stats, resort search and conditions. Spotlight indexes the bundled public resort names. Control Center controls require iOS 18+. Voice and hardware triggers still need field tests. |
| M4 | Map and panel layouts | Fold the dock from the grip or Map view. Recording retains time, stats and pause/resume. Separate layout rules cover wide, short and split screens. Dual segments are tested through simulated display dimensions. |
| M5 | Languages and local formats | Settings → Display & controls → Language. English and Czech, device default, regional numbers, dates, map search, country names, terrain ratings and compass. Local and publisher names keep their original spelling. Third-party reports and system messages can be in their source language. |
| M6 | Readability and accessibility | Settings → Display & controls. Light or dark mode, larger text, high contrast, larger controls and optional speech and haptics. Recording and map controls have accessible names. |
| M7 | Setup and troubleshooting | Settings → Help & setup. Klínovec four-step tour, sample, recovery tips, local checks and a reviewable diagnostic text file. The report excludes identifiers, tracks and health data. |
| N1 | Bulk migration | Header or Settings → Import recordings. Review multiple files, correct the resort, date, title, equipment or notes and skip duplicates. The preview keeps selections across pages. |
| N2 | Ski Tracks imports | Import SKIZ archives with Nodes.csv. Read known Track.xml name, sport, notes and time zone fields. The preview flags errors and omitted proprietary fields. |
| N3 | Portable backups | Settings → Protected backup, or Day options → Back up this day. Optional AES-GCM protection with a user passphrase. Large libraries split between complete records. The preview reports missing parts. |
| N4 | Optional accounts | Settings → Private backup & account. Connect an optional private server. Email sign-in with a recovery code, optional email confirmation, password and address changes, session revocation and account deletion. |
| N5 | Automatic backup and device sync | Create a restore key, then select days and places. Automatic sync runs while the app is open. Per-item revisions protect concurrent changes. Choose restore, export, resolve conflicts or delete online copies. Keep the restore key separately. |
| N6 | KMZ export | Day options → Export KMZ. Each uninterrupted track becomes a separate LineString. Missing elevations use the viewer’s ground model. |
| X1 | Mesh reliability and visibility | Bluetooth retry with visible backoff and manual stop. Friends → Delivery shows receipts and expiry. Verified Android emulator multi-hop, shared Bluetooth protocol fixtures across Swift, Java and JavaScript, and a two-way Android/iPhone relay exchange. Mixed physical Bluetooth devices still need a field test. |
| X2 | Easier self-hosted relay setup | Friends → Internet relay. Scan or paste an invite and verify connectivity. Delivery shows the last success and retries. The one-hour lifetime starts at the fix time. |
| X3 | Internet delivery of day summaries | Enable the optional personal inbox, then choose individual summary recipients. This consent is independent of check-ins, live pins and nearby exchange. |
| X5 | Direct Slopes import | Import .slopes ZIP exports with GPS.csv or RawGPS.csv and optional Metadata.xml. Matches action tags by overlap. Older database backups require timed GPX. |

## Outside this release

- A3 Hiking and backcountry touring
- A5 More sports and equipment
- B1 Timeline editor
- B2 Precise trimming
- B3 Split an activity
- B4 Merge recordings
- B5 Edit day details
- B6 Find and correct bad readings
- C6 3D mountain replay
- C7 Augmented reality replay
- D5 Photos on the map and timeline
- D6 Season highlights
- D7 Vertical challenges
- E7 Typical day at a resort
- F3 True 3D terrain
- J10 Temporary live web link
- M2 Home and lock-screen widgets
- M8 Alternate app icons
- N7 Apple and Google sign-in
- O1 Strava
- O2 Garmin Connect
- O3 Ikon Pass
- O4 Insta360
- P1 Paid access and passes
- P2 Family plans
- P3 Physical rewards and promotions
- P4 Gifts and resort benefits
- X4 Longer group outings
