# Review Klínovec

**Resort website** · [Desktop](screens/website-desktop.png) · [Phone](screens/website-phone.png) · [Česky](screens/website-phone-cs.png) · [Hourly forecast](screens/website-hourly.png) · [Find Dámská](screens/website-search.png) · [Pařezovka](screens/website-trail.png)

The website starts with conditions and automatically checks the public report. Type a name or number to see status or select a route on the map. These screenshots show the local website on 29 December 2026. See [deployment and usage](website.md).

## Offline tracker

Run `npm ci` and `npm run build` from the project root. Open `dist/Klinovec-screens.html` for the gallery or `dist/OpenSlopes-Klinovec.html` for the tracker. Keep both files together. The gallery has 35 screenshots with English and Czech captions and links into specific views. Use arrow keys or the topic buttons. Select an image to enlarge it.

The view shortcuts below work in the offline tracker. Append the indicated query to its file URL, for example `OpenSlopes-Klinovec.html?view=parezovka`.

![Aerial map showing numbered trails, forest clearings and lifts between Jáchymov, Neklid and Boží Dar](screens/klinovec/klinovec-aerial.png)

## Five minutes on the mountain

1. **Find a run.** Search `Parezovka` without accents, or open Pařezovka directly (`?view=parezovka`). Follow red 3 beneath the Přemostěná area. The measured map path is 1.41 km. The [operator lists 1,500 m and 285 m vertical](https://klinovec.cz/mapa/). The profile shows the mapping data. The separate operator row explains the difference.
2. **Follow Rondo.** Open the directory (`?view=directory`) and search `24`. The official trail is 5,200 m. The app highlights three separate sections. Tap a section for its own profile. Search `Hranice` to see mapped area boundaries or `Hugo` for the separate conveyor listings. Open **Map sections** to compare raw traces with the resort list.
3. **Explore the terrain.** Under **Map layers** turn on **Aerial photo**. Switch between the flat and tilted views. The [ČÚZK survey](https://ags.cuzk.gov.cz/opendata/) shows the 2025 landscape. It cannot show current snow, terrain changes or closures. Beyond the survey footprint, shaded terrain remains visible.
4. **Compare sunlight.** Open Sunlight & shadows (`?view=sun`), choose 28 December 2026 and set 08:45. Move the slider to 12:45. Map time is Europe/Prague. Tap a spot on the mountain to inspect estimated first light and exposure. The calculation considers terrain and mapped woods. Local cloud, changing tree cover and nearby obstacles can alter direct light.
5. **Replay a day.** Choose **Try a sample day** or go straight to the replay (`?view=sample`). The track follows mapped trails with simulated speeds and timing. Drag the chart or jump to top speed on Pařezovka (`?view=peak`). The peak is 44.1 km/h at 09:18:46 Prague time. Choose a row in the six-run table (`?view=runs`), then compare Pařezovka and Dámská together (`?view=compare`) or side by side (`?view=split`). The sample stays out of recorded days, stats, backups and sharing.

The app honors the device language by default. Change it with **Settings → Display & controls**. Map names preserve Czech spelling in both languages. The gallery’s EN and CZ buttons change the captions only.

## Meeting points and arrival

Open Meeting points & parking (`?view=arrival`) in **Guide**. The [Czech list](screens/klinovec/klinovec-cs-meeting.png) and [English list](screens/klinovec/klinovec-meeting.png) use the numbering from [Klínovec ski school](https://klinovec.cz/lyzarska-skola/). Search `sraz 3` or `MP3` for the upper Dámská station. Each card has the school's own map link. A shaded ring gives orientation only. Check the physical sign against your booking. Select the label to save an approximate place or clear the highlight.

| Area | Meeting places | Arrival |
| --- | --- | --- |
| Jáchymov | 1 · Dětský park u Huga (`?view=meet1`) near the base of chair A and 2 · ski school (`?view=meet2`) at the side entrance | [P4 and P5](screens/klinovec/klinovec-arrival-base.png) |
| Klínovec summit | 3 · upper Dámská station (`?view=meet3`) | Check the lift report before heading up. |
| Loučná pod Klínovcem | 4 · lower Dámská station (`?view=meet4`) | P1, P2 and P3 |
| Neklid | No numbered school meeting point listed here | P6 and P7 |

Search `P5 Klinovec` to find the Jáchymov group. The [operator’s directions](https://klinovec.cz/kde-nas-najdete/) describe the three parking groups. The app supplies nearby lift landmarks. It has no information on available spaces.

## What to check in person

| View | What it shows |
| --- | --- |
| [Resort overview](screens/klinovec/klinovec-cs-aerial.png) · [Guide](screens/klinovec/klinovec-cs-guide.png) | The Klínovec, Neklid and Boží Dar sectors. The [operator](https://klinovec.cz/) lists 31.5 km, five chairlifts, eight tows and five conveyors. The map drop is derived from mapped points. |
| [Directory](screens/klinovec/klinovec-cs-directory.png) · [Rondo](screens/klinovec/klinovec-cs-rondo.png) | 31 trail listings and 18 lift listings. The 53 ski lines and 20 lift lines include short links, split segments and unnamed equipment. The two counts describe different things. |
| [Pařezovka](screens/klinovec/klinovec-cs-aerial-parezovka.png) · [Tilt](screens/klinovec/klinovec-aerial-tilt.png) | On desktop use the contour heights, clearings and terminals for comparison. On a phone, use the grip above the trail name to fold the card. |
| [Dámská](screens/klinovec/klinovec-trail.png) · [CineStar Express](screens/klinovec/klinovec-chairlift.png) | Check listed slope grade, length, snowmaking, night skiing and lift capacity. A night skiing listing describes facilities. Check the evening schedule separately. |
| [Morning](screens/klinovec/klinovec-cs-sun-morning.png) · [Midday](screens/klinovec/klinovec-cs-sun-noon.png) · [Inspection](screens/klinovec/klinovec-cs-sun-point.png) | Compare shaded areas near Rondo with surrounding terrain on the same day. |
| [Sample replay](screens/klinovec/klinovec-replay.png) · [Run table](screens/klinovec/klinovec-cs-runs-desktop.png) | Six simulated runs on the local trails. Compare any two descents. |
| [School at 320 × 520](screens/klinovec/klinovec-cs-compact-school.png) · [Resort card expanded](screens/klinovec/klinovec-cs-compact-school-panel.png) · [Lower Dámská](screens/klinovec/klinovec-cs-compact-damska.png) | The short layout opens a larger map. Tap the grip at the bottom to bring back the resort card. The label keeps the number and destination. |
| [Android guide](screens/klinovec/klinovec-android-meeting.png) · [Android summit view](screens/klinovec/klinovec-android-meet-summit.png) | The Czech guide lists all four meeting areas. Tapping the label on the map reopens the details and the option to remove the ring. |
| [iPhone guide](screens/klinovec/klinovec-iphone-meeting.png) · [iPhone summit view](screens/klinovec/klinovec-iphone-meet-summit.png) | Check the numbered rows and map label with the device safe areas. |
| [Jáchymov](screens/klinovec/klinovec-cs-hugo.png) · [Dámská](screens/klinovec/klinovec-cs-meet-summit.png) | Compare the overhead survey with the ski-school meeting areas and the mapped terminals. |
| [Speed peak](screens/klinovec/klinovec-peak.png) · [One map](screens/klinovec/klinovec-cs-compare-map.png) · [Side by side](screens/klinovec/klinovec-cs-compare.png) | Each simulated run starts at the first movement. The total includes stops during the descent. The two routes have different lengths and drops. |
| [Android survey](screens/klinovec/klinovec-android-aerial.png) · [Trail](screens/klinovec/klinovec-android-aerial-trail.png) · [Replay](screens/klinovec/klinovec-android-aerial-replay.png) | The same survey data appears in overview, trail view and replay. |
| [iPhone peak](screens/klinovec/klinovec-iphone-peak.png) · [Android peak](screens/klinovec/klinovec-android-peak.png) · [iPhone comparison](screens/klinovec/klinovec-iphone-laps.png) · [Android comparison](screens/klinovec/klinovec-android-laps.png) | Check the selected second on the speed chart and compare the two starts on phone screens. |
| [Interrupted recording](screens/klinovec/klinovec-android-recovered.png) · [Two separate sections](screens/klinovec/klinovec-android-sections.png) | The Android test follows Pařezovka with simulated GPS, force-stops the app and reopens it paused. Both sections survive. The gap adds no distance or speed. |
| [iPhone map](screens/klinovec/klinovec-iphone-aerial.png) · [Android map](screens/klinovec/klinovec-android.png) · [Apple Watch](screens/klinovec/klinovec-watch-cs.png) | Simulator and emulator screenshots. [Watch transfer](screens/klinovec/klinovec-transfer.png) and [iPhone resume](screens/klinovec/klinovec-handoff.png) show the same simulated ride. |
| [Select on Android](screens/klinovec/klinovec-android-backup-before.png) · [Restore on iPhone](screens/klinovec/klinovec-iphone-restore.png) · [Saved track](screens/klinovec/klinovec-iphone-restored.png) · [Six runs](screens/klinovec/klinovec-iphone-restored-runs.png) | Check what migrated. Of two test days only the six-run Klínovec recording was selected. |
| [Friend pin](screens/klinovec/klinovec-android-friend.png) · [Location details](screens/klinovec/klinovec-friend-profile.png) | Test positions. Sharing requires separate consent, and each pin expires one hour after its original fix. |

## A long recording with a break

The review app’s six-run sample is short. For the recovery checks, the phone tests repeat the circuit eight times with a 40-minute lunch pause. These are simulated positions on the mapped lines. The repeat stays out of the default logbook.

1. Compare [Android after interruption](screens/klinovec/klinovec-android-full-paused.png) and [iPhone after a partial write](screens/klinovec/klinovec-iphone-full-paused.png). Both show 48 runs, 48 lifts and 69.04 km with recording paused.
2. On the [full-day chart](screens/klinovec/klinovec-cs-gap-day.png), the amber marker separates two recorded sections. Select **Recording gaps** for the [two timestamps](screens/klinovec/klinovec-cs-gap-detail.png). Compare [Android](screens/klinovec/klinovec-android-full-gap.png) and [iPhone](screens/klinovec/klinovec-iphone-full-gap.png). The interval is measured from the preceding fix to the first one after the break. Selecting either timestamp opens the matching map point. The replay skips that time.
3. Choose the last run in the table. The app opens Pařezovka with replay controls in view. Compare the [Czech phone](screens/klinovec/klinovec-cs-last-phone.png), [short display](screens/klinovec/klinovec-cs-last-small.png), [landscape view](screens/klinovec/klinovec-cs-last-wide.png), [iPhone simulator](screens/klinovec/klinovec-iphone-full-final.png) and [Android emulator](screens/klinovec/klinovec-android-full-final.png).

## Follow friends at Klínovec

Use **Friends** in the gallery (`dist/Klinovec-screens.html#iphone-friend`) for an example of a two-way exchange on a local test relay. [Finn's Android position appears on iPhone](screens/klinovec/klinovec-iphone-friend.png). [Alex's iPhone position appears on Android](screens/klinovec/klinovec-android-mixed.png). The Android recorder has paused, so Finn can still receive a pin while his own sharing has stopped. See the [iPhone details](screens/klinovec/klinovec-iphone-friend-detail.png) and [Android details](screens/klinovec/klinovec-android-mixed-detail.png).

In a separate test the relay went offline before each phone restarted. Both native apps retained the original GPS timestamp and removed the pin at the one-hour deadline. Each row uses its own test clock and simulated GPS data.

| Device | Time and accuracy | After the restart | After one hour |
| --- | --- | --- | --- |
| iPhone simulator | [Pařezovka at 14:41:34](screens/klinovec/klinovec-iphone-near-expiry.png) | [59 minutes](screens/klinovec/klinovec-iphone-last-known.png) | [No pin](screens/klinovec/klinovec-iphone-expired.png) |
| Android emulator | [Pařezovka at 14:40:45](screens/klinovec/klinovec-android-near-expiry.png) | [59 minutes](screens/klinovec/klinovec-android-last-known.png) | [No pin](screens/klinovec/klinovec-android-expired.png) |

A separate one-hour test started with a fresh position and disconnected the relay. The other phone followed the Klínovec circuit with its screen locked. Compare the [recording on wake](screens/klinovec/klinovec-android-hour-live.png), [original fix time and expiry](screens/klinovec/klinovec-android-hour-peer.png), [map at 59 minutes](screens/klinovec/klinovec-android-hour-last-known.png), [map after expiry](screens/klinovec/klinovec-android-hour-expired.png) and [saved runs](screens/klinovec/klinovec-android-hour-runs.png). The receiving Android emulator and local relay used their normal clocks. The friend and route were simulated.

[The Czech map](screens/klinovec/klinovec-friend-map.png) shows two simulated riders near Rondo. The same-resort test started with one rider across the border on Fichtelberg. The app held back the position until both riders checked in to Klínovec. See [sharing settings](nearby.md).

## Map coverage

**Mapping gaps.** Trails 22 and 27 have a mapped outline. Trail 7 SCROSS, trail 12 Dětský park u Huga, conveyors I and J (Hugo) and T and U (MAX) have specifications and no confirmed centerline. The live status applies to the correct directory entry. No marker is attached to an unnamed conveyor by proximity. Use the [illustrated resort map](https://klinovec.cz/mapa/) for the operator’s view. Fichtelberg is a separate German ski area with [shared-pass conditions](https://klinovec.cz/propojeny-interskiregion/) and a [ski bus](https://klinovec.cz/skibus/).

## Fresh conditions

[Status](screens/klinovec/klinovec-status.png), [map markers](screens/klinovec/klinovec-operations.png), [forecast](screens/klinovec/klinovec-forecast-phone.png) and [station measurements](screens/klinovec/klinovec-stations.png) are captures from **28 December 2026**. Reading dates and forecast validity may differ. Never rely on a screenshot for a current opening or safety decision.

On the website and in the phone apps the report loads automatically. On Android and iOS tap the open trail count on the map for the full list, then choose **Filter → Open**. You can turn off direct checks in **Settings → Automatic trail status**. For a manual update open **Guide → Conditions**. The browser tracker can use the [public website route](website.md) or an explicitly chosen private relay. Choose **Check status** for [Skiareál Klínovec](https://klinovec.cz/aktualne-z-klinovce/). The operator’s news timestamp and the time the app read the status tables are separate. Status markers disappear after 30 minutes. Use the [operator’s webcams](https://klinovec.cz/zive-vysilani-webkamer/) or site for changes. A blank grooming field gives no confirmation.

Choose **Update forecast** for [Open-Meteo](https://open-meteo.com/en/docs) or **Measured snowpack** for [ČHMÚ observations](https://opendata.chmi.cz/meteorology/climate/) at Klínovec, Měděnec and Jelení. Missing observations stay blank. The app keeps Czech avalanche ratings within their published regions. Klínovec is outside the Czech bulletin areas supported here. Consult the [Krušné hory mountain rescue service](https://www.horskasluzba.cz/cz/oblasti/krusne-hory) directly for local information.

## Suggest a map change

Use **Correction** on a trail card or **Guide → Map corrections**. Include the number or letter, the current name and what you observed. Review local corrections before applying them. Exporting a report saves a file on your device. It does not publish a map edit.

See [map sources](maps.md), [credits](map-credits.txt) and the [verification record](verification.md).
