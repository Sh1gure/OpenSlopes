# Offline maps

The December 2026 build includes 3,950 downhill areas in 69 countries or territories. It has 102,319 run segments and 25,535 lift lines, counting trails shared between ski areas. Mapped distance can include overlapping routes and connectors. It can differ from a resort’s advertised distance.

## Data and rights

[OpenSkiData](https://www.openskidata.org/) supplies the [OpenSkiMap](https://openskimap.org/) data. Credits include [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [Skimap.org](https://skimap.org/), [Who’s On First](https://whosonfirst.org/docs/licenses/) for place names and [© Mapterhorn](https://mapterhorn.com/attribution/) for profile heights. The modified ski database is offered under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The full derivative is included in `web/maps/catalog.gz` and `web/maps/pistes-*.gz`. Keep attribution and make the modified database available on those terms when redistributing it.

[Mapzen Terrain Tiles via AWS Open Data](https://registry.opendata.aws/terrain-tiles/) supply the separate elevation grids. Consult [regional credits](map-credits.txt), [the source list](https://github.com/tilezen/joerd/blob/master/docs/data-sources.md) and [the attribution guide](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). The app uses cropped, resampled, quantized elevation grids. It computes contours and terrain shading on the device. Provider rights remain with their respective owners.

## Automatic terrain

The resort website and tracker use the same terrain choices. Each build checks the resort centre, every trail and every lift against the available regional grids and the resort’s own elevation crop. It compares the larger of the east–west and north–south sample spacings in metres at the resort latitude. The finest complete grid wins. Small sample spacing alone does not guarantee a precise survey.

For example, Fichtelberg uses the Ore Mountains grid, with samples about 20 × 31 m apart and contours every 25 m. Its original crop has samples about 97 m apart. Klínovec uses the 5 m Czech survey with the broader Ore Mountains grid around it. If the preferred grid is unavailable, the map tries the next complete grid. Trails and lifts can still appear in 2D without relief. Selection uses the published map files and needs no relay or third-party elevation requests.

## Klínovec and local detail

The [Klínovec review](klinovec.md) combines three connected Czech sectors. Its page uses the [resort’s directory](https://klinovec.cz/mapa/) for published specifications, separates mapped lengths from advertised full lengths, and uses a distinct map for Fichtelberg. A short trail can be a connector or part of another listing. The same number on disconnected parts never creates a connecting line.

[ČÚZK DMR 5G and Ortofoto](https://ags.cuzk.gov.cz/opendata/) give the Czech part of the map a 5 m height grid and a 2025 orthophoto. The survey grid spans 12.889°–13.009° E, 50.371°–50.423° N. It blends with a lower-resolution grid at gaps and the border. A regional Mapzen surround covers a wider view. The optional aerial view is a 3,200 × 2,928 pixel JPEG spanning 12.9195°–12.9995° E, 50.375°–50.422° N. The source year is visible on the map. Survey date and map date can differ.

Detailed local paths, facilities and woods are included for 896 ski areas in Czechia, Switzerland, Austria, Colorado, Montana and Utah. These layers reflect mapped coverage. Empty areas do not imply that facilities, trees or cliffs are absent. Trail ratings use the local grading system. The app cannot determine whether a route is passable.

## Add a pack

Choose **Guide → Offline maps** for a resort or create a region by drawing, selecting an existing route or using the map center. A drawn boundary is saved as a bounding rectangle. The app estimates storage before download. Optional [NASA GIBS](https://www.earthdata.nasa.gov/eosdis/science-system-description/eosdis-components/gibs) imagery is a dated MODIS Terra view. Its pixels can be large or cloudy. The local Klínovec survey can be used without downloading a pack.

The tracker automatically compares verified downloads that cover the entire resort with the bundled terrain. It keeps the finer elevations even when displaying dated imagery from a coarser pack. To view a smaller region directly, open it from **Offline maps**.

Each pack uses at most 36 terrain tiles. Its selected area must be under 130 km across, away from the poles and on one side of the date line. The combined local pack allowance is 128 MB. **Check now** verifies the saved data. Refresh replaces the old pack after validation. Removing one leaves the base atlas intact. Download requests expose approximate map bounds to the provider. Packs, third-party maps and cached conditions stay outside logbook exports.

## Estimates and time

The map uses a fixed tilted projection. Curvature, slope, aspect, forest shade, snow preservation and wind loading are estimates computed from the available cells. The sun view uses the time zone of a nearby resort within 40 km and otherwise falls back to UTC. The displayed UTC offset changes at daylight saving boundaries. A point close to a time-zone border can be on the other side. Change the time zone in the sunlight form when needed.

Check published forecasts, avalanche bulletins and on-site signs independently. Downloaded conditions carry their own expiry times. An expired or missing report never marks a slope as open or safe.

## Inspect the data

- The catalog is gzipped JSON, with source ID prefixes, names, locations, grading schemes, map centers and line counts. A ten-character area ID selects the matching record inside the piste file named for its first character.
- Each line contains a lift flag, name, reference, grade or lift type, and coordinates. `decode` in [atlas.js](../web/app/atlas.js) reverses the signed deltas into longitude and latitude in degrees and altitude in metres.
- [terrain.json](../web/maps/terrain.json) contains the detailed region bounds. Each corresponding `dem-<region>.gz` holds a little-endian 16-bit column and row count followed by two byte planes of signed 16-bit west-to-east differences in two-metre units for ordinary grids or quarter-metre units for `dem-klinovec.gz`. The first column is relative to zero. Rows start at the north edge.
- `local-index.gz` maps each area to a regional grid or to supplementary area bounds and offsets into `local-<prefix>.gz`. Byte ranges refer to the uncompressed block and use the same height encoding as the regional grids. Decoding uses bilinear interpolation.
- [The terrain selector](../tools/terrain-options.mjs) generates [terrain-options.json](../web/app/terrain-options.json) from the packed files. It lists overrides and alternatives in order of detail. A key beginning with `~` points to a local crop. All other areas use the single choice in `local-index.gz`.
- `features.gz` selects `vector-<region>-<prefix>.gz`. `guide.gz`, `search.gz` and `landmarks.gz` index lookup data. Extra Klínovec shapes and verified aliases live in [ore-geometry.json](../web/app/ore-geometry.json) and [ore.js](../web/app/ore.js). `ortho-klinovec.gz` is unwrapped as a JPEG when selected.
- [The renderer](../web/app/terrain.js) tilts both raster and vector layers using the same fixed-angle projection. Coverage is local to each ski area. Beyond it, a distance grid keeps GPS tracks visible.

## Rebuild from source

The packed data ships with the source. Normal builds use no map downloads. If updating the snapshot, allow several gigabytes of free space for temporary data. Use a single upstream snapshot. Feature IDs can change between builds. Review the aliases, home area, sample itinerary, credits, date and counts after an update.

```sh
mkdir -p .map-cache
for layer in ski_areas runs lifts
do
  curl -L --fail --compressed --retry 2 "https://tiles.openskimap.org/geojson/$layer.geojson" -o ".map-cache/$layer.geojson"
done
python3 tools/atlas.py .map-cache
python3 tools/terrain.py .map-cache --download
node tools/relief.mjs .map-cache --plan
node tools/relief.mjs .map-cache --download
```

Then follow the [regional source instructions](sources.md) to rebuild the local layers, search and time-zone files. Run `npm run build` to refresh the terrain choices, then `npm run test:maps` to verify coverage and ranking across the atlas. Preserve the Klínovec supplementary crop in the Terrarium stage. It supplies fallback cells for the national survey.

The first importer streams the upstream GeoJSON feature collection one feature per line. It keeps named operating downhill areas that have mapped runs and lifts. It skips non-line features, duplicate adjacent positions and paths shorter than two distinct points. This selection describes the source snapshot. It carries no guarantee a resort, trail or lift is currently open.

The regional tool uses [Skadi](https://github.com/tilezen/joerd/blob/master/docs/formats.md) elevations in selected Alpine, North American and Japanese regions. The supplementary tool reads numeric Terrarium elevation samples at zoom 10, interpolates them to a latitude–longitude grid, and packs only the area around the trails. It caches the public data and can resume after interruption. Omit `--download` to rebuild from an existing complete cache.
