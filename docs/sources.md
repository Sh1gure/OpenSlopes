# Rebuild the regional data

Ordinary builds already include the derived data. Only run this guide when updating the map snapshot. Work from a copy of the project and use one source date when possible. The upstream data changes. Preserve [source attribution and licenses](map-credits.txt) and review any changed line numbers before distributing a new snapshot.

## Atlas, places and terrain

Run the [global atlas and terrain steps](maps.md#rebuild-from-source) first. Use the same `.map-cache` directory for the commands below. The December 2026 tools used Python 3, osmium 4.4.0, laspy 2.6.1, lazrs 0.6.3, numpy 2.0.2, scipy 1.13.1 and pyproj 3.6.1. Install the optional tools in a separate environment.

```sh
python3 -m venv .map-cache/tools
source .map-cache/tools/bin/activate
python3 -m pip install osmium laspy lazrs numpy scipy pyproj
```

Download [Natural Earth 1:110m land](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/) in GeoJSON form as `land.geojson` in the cache. Use [Geofabrik](https://download.geofabrik.de/) extracts for [Czechia](https://download.geofabrik.de/europe/czech-republic.html), [Austria](https://download.geofabrik.de/europe/austria.html), [Switzerland](https://download.geofabrik.de/europe/switzerland.html), [Colorado](https://download.geofabrik.de/north-america/us/colorado.html), [Utah](https://download.geofabrik.de/north-america/us/utah.html) and [Montana](https://download.geofabrik.de/north-america/us/montana.html). The commands assume the shortened filenames shown.

```sh
python3 tools/index_maps.py .map-cache
python3 tools/local_features.py .map-cache/cz.pbf cz CZ
python3 tools/local_features.py .map-cache/swiss.pbf ch CH
python3 tools/local_features.py .map-cache/austria.pbf at AT
python3 tools/local_features.py .map-cache/colorado.pbf co US Colorado
python3 tools/local_features.py .map-cache/utah.pbf ut US Utah
python3 tools/local_features.py .map-cache/montana.pbf mt US Montana
```

The local importer stores nearby points, lines and mapped woods, omitting private paths and driveways where tagged. Validation counts records with overlap between resorts. It does not certify trail access. Review new names, changed OSM way IDs, pass coverage, areas whose IDs changed, and edits to `web/app/ore.js` and `web/app/atlas.js`.

## Klínovec

[The ski school](https://klinovec.cz/lyzarska-skola/) lists [1 · children’s park](https://mapy.cz/s/mekosusuve), [2 · ski-school building](https://mapy.cz/s/huzelagenu), [3 · upper Dámská station](https://mapy.cz/s/cupegegalu) and [4 · lower station](https://mapy.cz/s/caludarose). The meeting-area overlay uses the OSM chair A base as a nearby landmark for 1, the side entrance coordinates published in link 2 and the mapped Dámská terminals for 3 and 4. The display rings are approximate. Parking references follow the [operator’s directions](https://klinovec.cz/kde-nas-najdete/). The [MAX school](https://www.jpkklinovec.cz/cz_jpk-klinovec-jpk-max-klinovec-2) and the [regional guide to MAX](https://www.krusnehory.cz/cs/turisticke-cile/penzion-a-restaurace-max-262.html) identify a separate children’s park near Dámská. [The resort’s park guide](https://klinovec.cz/snowpark/) places the skicross course in MiniAreál. Checked 28 December 2026.

**Terrain.** Download the [ČÚZK DMR 5G ETRS89 tiles](https://atom.cuzk.gov.cz/DMR5G-ETRS89/DMR5G-ETRS89.xml) to `.map-cache/dmr/`, using the original filenames. The 22 archives are `X_Y.zip` for X in 348, 350, 352, 354, 356, 358 with Y in 5582, 5584, 5586, plus Y 5580 for X 352, 354, 356, 358. Example [354_5584.zip](https://openzu.cuzk.gov.cz/opendata/DMR5G/epsg-3045/354_5584.zip). The original local Terrarium crop supplies heights across gaps. The tool writes 1,703 × 1,157 cells and checks the summit height.

**Snow reference.** In the [ČHMÚ daily snow archive](https://opendata.chmi.cz/meteorology/climate/historical_csv/data/daily/snow/), save the following as CSV files directly inside `.map-cache/`.

| Local file | Source | Measure |
| --- | --- | --- |
| `czdepth.csv` | [11420 SCE](https://opendata.chmi.cz/meteorology/climate/historical_csv/data/daily/snow/dly-0-203-0-11420-SCE.csv) | Klínovec depth |
| `czwater.csv` | [11420 SVH](https://opendata.chmi.cz/meteorology/climate/historical_csv/data/daily/snow/dly-0-203-0-11420-SVH.csv) | Klínovec water equivalent |
| `cz2depth.csv` | [11430 SCE](https://opendata.chmi.cz/meteorology/climate/historical_csv/data/daily/snow/dly-0-203-0-11430-SCE.csv) | Měděnec depth |

The tool excludes missing, negative and flagged A, U and Z values and requires at least ten baseline observations. For weekly water measurements it chooses the nearest reading within three days per year. Jelení has recent measurements only. No value is borrowed from a different station.

```sh
python3 tools/klinovec.py .map-cache
python3 tools/ore_additions.py .map-cache/cz.pbf
```

**Aerial layer.** Use the [ČÚZK INSPIRE Orthoimagery catalog](https://atom.cuzk.gov.cz/OI/OI.xml). Store nine `X_Y.zip` files under `.map-cache/ortho/`, all combinations of X 352, 354, 356 and Y 5582, 5584, 5586. Example [354_5584.zip](https://openzu.cuzk.gov.cz/opendata/OI/354_5584.zip). The filenames also occur in DMR 5G. Keep these two directories separate.

Install `unzip` and the `rio` CLI with GDAL’s JPEG2000 driver. The December build used Rasterio 1.4.3. The tool checks the registration and coordinate system, merges the source tiles, reprojects and resamples to longitude and latitude, then records the acquisition year and extent. Empty cells beyond the border fall back to shaded terrain. Review attribution and dates if the survey changes.

```sh
python3 -m pip install rasterio
node tools/ortho.mjs .map-cache/ortho
```

**Map time.** The app stores an offline lookup of time zones by resort ID, derived using [geo-tz](https://github.com/evansiroky/node-geo-tz) and [Timezone Boundary Builder](https://github.com/evansiroky/timezone-boundary-builder). Browser and system time-zone rules supply the offsets. Review the printed list of ambiguous regions. A user can select UTC or device time, and can select Ürümqi time for the affected regions.

```sh
npm install --prefix .map-cache/zones --ignore-scripts --save-exact geo-tz@8.1.11
node tools/zones.mjs .map-cache/zones
npm run test:maps
npm run build
npm run test:review
```

## Optional live data

Android and iOS automatically request the selected resort’s trail and lift report when a supported map opens, including the last selected resort at startup. The apps contact the operator or the public data provider directly over HTTPS. The provider can see your IP address and the requested file. The request contains no GPS fix, friend ID or private relay credentials. Switch off **Settings → Automatic trail status** to check manually. Other conditions such as weather and station measurements load on request. [Source keys](../relay/sources.mjs) and [native request rules](../tools/public-patterns.mjs) restrict public requests. The local server and private relay allow known public endpoints. A third party can change formats, availability and terms.

- **Operations** uses [Klínovec](https://klinovec.cz/aktualne-z-klinovce/), [Whistler Blackcomb](https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx), [Vail](https://www.vail.com/the-mountain/mountain-conditions/terrain-and-lift-status), [Breckenridge](https://www.breckenridge.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx) and [Park City](https://www.parkcitymountain.com/the-mountain/mountain-conditions/terrain-and-lift-status). The app matches names and references conservatively. It keeps unmatched records in the report. Check the original report when data is missing.
- **Additional phone reports** cover Beaver Creek, Keystone, Heavenly, Northstar, Kirkwood, Crested Butte, Stevens Pass, Stowe, Okemo, Mount Snow, Hunter and Attitash. See the [fixed official URLs](../relay/sources.mjs). These destinations are exclusive to the native apps. The private relay keeps its existing list.
- **European discovery** matches names, aliases, country, proximity and lift counts against the [LiftRadar (liftradar.eu) directory](https://liftradar.eu/api) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The website and phone apps match locally, skip ambiguous areas, then request optional details for the selected area or visible rows in the website directory. The clients adapt names and status codes, display provider credits and mark only matching features. Individual details are experimental. A count alone never marks trails open. Read each file at most hourly. Reports expire six hours after the resort’s last successful check (`checked_at`) or at resort midnight, whichever comes first. The optional `updated_at` records the last change and does not affect expiry. Individual statuses and the change time must come from the same resort and check (`fetched_at`).
- **Czech regional reports** use the [SkiResort ČERNÁ HORA – PEC Data Hub](https://data.skiresort.cz/en/docs) from MEGA PLUS s.r.o. and its advertised validity windows for daytime operation. Zdroj dat: www.holidayinfo.cz, (c) Sitour CZ. The regional data takes priority when the resort is identified and supplies usable rows. The [Klínovec report](https://klinovec.cz/aktualne-z-klinovce/) remains independent. Neither provider requires new routes or a private relay.
- **Forecast** sends a resort center to [Open-Meteo](https://open-meteo.com/en/docs). The free endpoint has [non-commercial terms](https://open-meteo.com/en/terms). Daily and overnight amounts use local time. Historical forecast values are modeled estimates. The measurements view uses [ČHMÚ](https://opendata.chmi.cz/meteorology/climate/recent/data/daily/), [Swiss IMIS](https://www.slf.ch/en/services-and-products/slf-data-service/) or [British Columbia automated snow stations](https://www.env.gov.bc.ca/wsd/data_searches/snow/asws/data/). BC data includes [current measurements](https://catalogue.data.gov.bc.ca/dataset/current-season-automated-snow-weather-station-data) and [archived measurements](https://catalogue.data.gov.bc.ca/dataset/archive-automated-snow-weather-station-data) from the Province of British Columbia. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).
- **Bulletins** use [EAWS boundaries](https://regions.avalanches.org/), [Horská služba ČR](https://www.horskasluzba.cz/cz/pocasi-na-horach/lavinova-predpoved), [SLF](https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/), and [avalanche.report](https://avalanche.report/content/more/open-data/en.html). US map access requires a relay operator authorized by [Avalanche.org](https://api.avalanche.org/). Canada uses a link to [Avalanche Canada](https://avalanche.ca/). Route intersection happens locally. Absence of a published rating does not indicate safe conditions.
- **Rescue contacts** for Klínovec, Boží Dar and the Czech mountain rescue line were checked against [Horská služba, Krušné hory](https://www.horskasluzba.cz/cz/oblasti/krusne-hory) on 28 December 2026. Recheck the directory before releasing updated data. No emergency call is placed automatically.
