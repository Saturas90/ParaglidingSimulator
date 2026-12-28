# Contributing

Use Node >=24.14.0, `npm ci`, `npm run dev`, and the checks listed in the README. Fork PR checks must run without secrets and with read-only permissions. Do not include private tracks, personal metadata or private URLs. The project code license remains an owner decision; third-party sources and attribution are recorded separately.

## Add an area

Run from the repository root to copy and modify the synthetic area:

```sh
node -e "const fs=require('node:fs'); fs.cpSync('public/areas/test','public/areas/example',{recursive:true}); const p='public/areas/example/area.json'; const a=JSON.parse(fs.readFileSync(p,'utf8')); a.id='example'; a.name='Example valley'; a.scenarios.flight={at:[-500,-250],altitude:310,heading:70}; a.scenarios.approach={at:[20,-170],altitude:230,heading:0}; a.scenarios.landing={at:[280,220],altitude:360}; a.task.polygon=a.task.polygon.map(([x,y])=>[x+20,y]); a.grids[0].samples=a.grids[0].samples.map(h=>h+100); a.sources=[{title:'Modified synthetic plateau',license:'Project fixture',resolution:'1000 m'}]; fs.writeFileSync(p,JSON.stringify(a,null,2))"
npm run areas
npm run dev
```

Open `http://localhost:5173/ParaglidingSimulator/?area=example` (or Vite's printed address); `?area=test` exercises the unchanged fixture. Values are signed integer decimetres relative to the optional height offset. Decode metres above sea level with `sample / 10 + (heightOffset ?? 0)`. The example raises the 200 m plateau by 10 m. Samples are row-major, west to east within each south-to-north row; binary grids use little-endian signed 16-bit values. The loader validates dimensions and bounds. Packages contain data, not executable code. Record source, license and resolution; use redistributable data only. See `tools/garda.json` for the real-area manifest.

For the existing Monte Baldo data, place the following source files in `raw/`. The manifests contain the source URLs and verify the SHA-256 hashes of the extracted files.

- `garda.tif` from the Copernicus URL in `tools/garda.json`, SHA-256 `2A9FE89BCFDF22BB882CF70A5CABD562275FB4F01A05E6177CFC78E298A04A0A`.
- `w50560_s10.tif` extracted from the TINITALY archive at the URL in `tools/garda.json`, SHA-256 `E807DCAF7A846CE265B8EC9F1C30130486EE2BBA91643311E44185A2E08AE934`.
- `edifici-veneto-2022.geojson` from the WFS URL in `tools/buildings.json`, SHA-256 `6252b2c2c5486013486d44822a2813a34f250c0758c923ee7f02ba62cb5844ca`.

- `roads-overpass.json` from the Overpass URL in `tools/roads.json`. The original response SHA-256 and canonical `elements` SHA-256 are separate. Overpass response metadata can change.
- `profiles-bima.zip` from the BIMA URL in `tools/profiles.json`, SHA-256 `101463356f66ee6b0c10f83744497448c1c6f084f9027820697559794247adf7`.

- `trees-bima.zip` from the BIMA URL in `tools/profiles.json` with `type=punti`, SHA-256 `e7deb4dca30b152ae26269525ab7ff095a59c851d08b43c7b2546565074c4c5f`. `profiles-bima.txt` is the BIMA specification. Vegetation also uses `profiles-bima.zip`.

For the orthophotos, retrieve RGB tiles from the public AGEA GoogleMapsCompatible WMTS. Save the original responses as `raw/agea/{year}/{z}/{y}/{x}.tile`. Request the 2024 tiles for the inclusive x and y ranges below, deduplicating overlaps. For every 2024 tile whose minimum alpha is below 255, also request the corresponding 2023 tile. The input comprises 466 tiles from 2024 and 9 supplementary tiles from 2023.

| Layer | Zoom | x range | y range |
| --- | --- | --- | --- |
| Lake | 14 | 8679–8687 | 5839–5847 |
| Flight corridor | 16 | 34734–34746 | 23367–23379 |
| Town | 17 | 69469–69476 | 46746–46755 |
| Landing | 18 | 138946–138953 | 93484–93493 |
| Launch | 18 | 138978–138984 | 93489–93496 |

The tile URL follows `https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_{year}/ImageServer/WMTS/tile/1.0.0/AgEA_Ortofoto_AgEA_{year}/default/GoogleMapsCompatible/{z}/{y}/{x}`. For the aggregate SHA-256, sort paths relative to `raw/` in ASCII order and hash the UTF-8 lines `<sha256-lowercase-hex>  agea/{year}/{z}/{y}/{x}.tile\n` with LF endings. The expected digest is `2a4428eae556bf65242dff2e0c731389a60c0163761bd49755845a8be2e1be8c`. Use Pillow 12.2.0 with libwebp 1.6.0 and numpy 2.4.4 for byte-reproducible conversion.

```sh
uv run --python 3.12 --no-project --with Pillow==12.2.0 --with numpy==2.4.4 python tools/import_ortho.py tools/ortho.json raw public/areas/monte-baldo
```

With `uv` and Python 3.12, reproduce the package locally using rasterio, scipy, shapely 2.1.2, pyproj 3.7.2, pyshp 2.3.1 and py_straight_skeleton 0.1.0.

```sh
uv run --python 3.12 --with rasterio --with scipy python tools/import_area.py tools/garda.json raw public/areas/monte-baldo
uv run --python 3.12 --with shapely==2.1.2 --with pyproj==3.7.2 python tools/import_buildings.py tools/buildings.json raw public/areas/monte-baldo
uv run --python 3.12 --with shapely==2.1.2 --with pyproj==3.7.2 python tools/import_roads.py tools/roads.json raw public/areas/monte-baldo
uv run --python 3.12 --with shapely==2.1.2 --with pyproj==3.7.2 --with pyshp==2.3.1 python tools/import_profiles.py tools/profiles.json raw public/areas/monte-baldo
uv run --python 3.12 --with shapely==2.1.2 --with py_straight_skeleton==0.1.0 python tools/generate_roofs.py tools/roofs.json public/areas/monte-baldo/buildings.bin public/areas/monte-baldo
uv run --python 3.12 --with shapely==2.1.2 --with pyproj==3.7.2 --with pyshp==2.3.1 python tools/import_parts.py tools/parts.json raw public/areas/monte-baldo
uv run --python 3.12 --with shapely==2.1.2 --with py_straight_skeleton==0.1.0 python tools/generate_roofs.py tools/part-roofs.json public/areas/monte-baldo/parts.bin public/areas/monte-baldo
uv run --python 3.12 --with shapely==2.1.2 --with pyproj==3.7.2 --with pyshp==2.3.1 python tools/import_vegetation.py tools/vegetation.json raw public/areas/monte-baldo
npx tsx tools/triggers.ts
npm run areas
```

The parts use the same BIMA Verona UN_VOL input as the profiles. The separate Veneto parts and generated roofs retain their provenance, while the independent road database stays editable. See [area data](docs/area-data.md) for display adjustments and limitations.

The editable derived road database is UTF-8 JSON in `public/areas/monte-baldo/roads.bin` and selectable offline under Sources & licenses. When distributing the game, provide the complete editable derived layer as required by ODbL §4.6. See [credits](THIRD_PARTY_NOTICES.md).

Fassatal uses a height offset of 1,000 m to encode the highest peaks. Place the four TINITALY TIFFs named in [the terrain manifest](tools/fassa.json) and the OSM response specified in [the OSM manifest](tools/fassa-osm.json) under `raw/fassa/`. Save AGEA tiles under `raw/fassa/agea/{year}/{z}/{y}/{x}.tile` using the same URL and aggregate hash method as above. The [imagery manifest](tools/fassa-ortho.json) records 7,131 primary 2024 tiles, 5,060 supplementary 2023 tiles, the layers and checksums. For each layer, take the inclusive x and y ranges returned by `bounds(*axes(origin, layer))` in `tools/import_ortho.py`. Deduplicate the union by zoom, row and column. The `supplements` array lists the required 2023 tiles in that same order.

For the display layers, save the OSM response from the URL in `tools/fassa-osm.json` as `raw/fassa/full-osm.json`. Obtain the 1,206 original PAT ASC files from `https://siatservices.provincia.tn.it/stemdata/2014_lidar_{layer}_asc/{file}` into `raw/fassa/pat/`. Expand `raw.strips` in `tools/fassa-lidar.json` in its ascending order. Each `[X,Ystart,Yend]` uses units of 100 m and includes Yend in steps of 5. For each cell obtain DTM, DBM and DSMFirst in that order. Use `{file}` = `5h{X}{Y}_{model}.asc`, preserve the model name case in the filename and use lowercase for the URL directory, for example `2014_lidar_dsmfirst_asc/5h708051485_DSMFirst.asc`. The manifest records EPSG:25832 and the aggregate SHA-256 of original bytes in ascending X, ascending Y, then layer order.

Save the eight unmodified TIFFs named in `raw.rasters` in the same manifest under `raw/fassa/`, using their recorded URLs and checksums. The LiDAR import also needs `public/areas/fassatal/terrain-30.bin`, created by the terrain import, and `buildings.bin`, created by the OSM import. Run the OSM import before the LiDAR import. Repeating both imports with the same inputs produces byte-identical output.

```sh
uv run --python 3.12 --with rasterio==1.5.2 --with scipy==1.18.1 --with affine==3.0.1 python tools/import_area.py tools/fassa.json raw/fassa public/areas/fassatal
uv run --python 3.12 --with shapely==2.1.2 --with pyproj==3.7.2 python tools/import_fassa_osm.py tools/fassa-osm.json raw/fassa public/areas/fassatal
uv run --python 3.12 --no-project --with Pillow==12.2.0 --with numpy==2.4.4 python tools/import_ortho.py tools/fassa-ortho.json raw/fassa public/areas/fassatal
uv run --python 3.12 --with numpy==2.4.4 --with pyproj==3.7.2 --with rasterio==1.5.2 --with scipy==1.18.1 --with affine==3.0.1 --with shapely==2.1.2 --with py_straight_skeleton==0.1.0 python tools/import_fassa_lidar.py tools/fassa-lidar.json raw/fassa public/areas/fassatal public/areas/fassatal
npx tsx tools/triggers.ts
npm run areas
```

The complete editable derived OSM roads and buildings are UTF-8 JSON in `public/areas/fassatal/roads.bin` and `public/areas/fassatal/buildings.bin` and selectable offline under **Sources & licenses**. The OSM-derived profiles, roofs and parts with PAT and South Tyrol attribution are also selectable as editable JSON there. Provide the complete derived databases when distributing the game as required by ODbL §4.6. See [credits](THIRD_PARTY_NOTICES.md).

Bassano and the Nebelhorn share one importer. `tools/fetch_region.py` downloads the inputs named in the source list into `raw/<area>/`. Only the two TINITALY tiles of Bassano have to be unpacked by hand from the archives named under `terrain.tiles`. Then `tools/import_region.py` builds the package. The parts `terrain`, `map`, `trees` and `photos` can be built separately. Without `--update` the importer stops if a result differs from the manifest `tools/<area>.json`. Allow several GB of free disk space and up to half an hour for the trees of Bassano.

```sh
uv run --python 3.12 --with numpy==2.4.4 --with rasterio==1.5.2 --with affine==3.0.1 --with Pillow==12.2.0 --with requests python tools/fetch_region.py tools/nebelhorn-sources.json raw/nebelhorn
uv run --python 3.12 --with numpy==2.4.4 --with pyproj==3.7.2 --with rasterio==1.5.2 --with scipy==1.18.1 --with affine==3.0.1 --with shapely==2.1.2 --with Pillow==12.2.0 --with py_straight_skeleton==0.1.0 python tools/import_region.py tools/nebelhorn-sources.json raw/nebelhorn public/areas/nebelhorn
npx tsx tools/triggers.ts nebelhorn
npm run areas
```

A further area of this kind needs a source list, an entry in `src/areas.ts`, `src/view/regions.ts` and `tools/thermals.json`, a preview picture in `src/ui/previews/`, texts in both languages and its credits. Its thermals have to be written again after every import of the terrain, because that import replaces `area.json`. OpenStreetMap answers and web map tiles change over time, so a later download gives other checksums and needs a new review.

The importers use configured local files and extents. They do not establish rights, and resampling does not create measured resolution. Keep raw data out of Git. Check source rights, vertical datum and attribution before distributing an area. Validate seams, gaps, water and the agreement of visible terrain and contact. See [validation](docs/validation.md) for known terrain limitations.

## Pull requests

Describe the change and its test evidence; include sources and licenses for data, note assumptions and open checks, and confirm the area validator and relevant tests pass. Do not publish or add multiplayer infrastructure in a solo milestone.
