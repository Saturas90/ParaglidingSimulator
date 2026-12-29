# Validation and limitations

For local 0.9.0 terrain-wind evidence, see [terrain wind](terrain-wind.md). For 0.10.0 samples, see [thermals](thermals.md).

For local 0.7.0 and 0.8.0 ground-launch evidence and limitations, see [ground launch](ground-launch.md).

The following historical evidence is for version 0.1.0 from 2026-12-22 and is not a claim about later changes. The implementation and setup were tested with 33 Vitest tests including 18 protocol cases, `npm run areas`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `python tools/test_import.py`. A clean isolated source copy without Git, reference PNGs or start prompt passed `npm ci` and those checks on Node 24.24.0. Fresh Playwright Chromium exercised both `/ParaglidingSimulator/` and `/fly/fork/`. Following a small mount fix and notices update, the main browser and desktop paths passed again. These are local results, not a CI run.

`npm run dist:win` produced a real unsigned portable EXE, approximately 111 MB, and its SHA-256 file was checked. After `npm run test:browser`, `node tools/windows.mjs` exercised a copied EXE and isolated profile via CDP: initial load was online, then Chromium went offline and reloaded; both scenarios, manual inputs, contact, matching HUD samples and English after moving directories passed. This does **not** establish first launch with networking disconnected on a clean Windows x64 machine: Hyper-V access was unavailable. Repeat the requested first-start offline test on a suitable machine or VM, using only the EXE, a standard account and no developer tools; verify cameras, both scenarios, controls, landing, network attempts, missing content and persistent settings after moving the EXE. Compare timed input trajectories, flight time and touchdown across builds using documented tolerances. Public logged-out checks are also outstanding.

For reproduction use the README commands and `npm run test:browser`, `node tools/windows.mjs`, `npm run bench`, `python tools/test_import.py` and `python tools/test_import_buildings.py`. CONTRIBUTING lists importer dependencies and commands. The development dependency audit reports 5 high and 5 moderate findings in the electron-builder dependency tree even after compatible `npm audit fix`; resolution remains open.

## Version 0.45.3 names of the wings

The owner asked for the names "A-Schirm" to "D-Schirm" instead of "Lago A" to "Lago D". The English texts say "A wing" to "D wing". Earlier sections below keep the old names. The flight model keeps its internal name, because stored states are compared with it. Flight physics, stored results and the choice of the wing are unchanged. In browser windows 320, 360, 740 and 1360 pixels wide the four names stand in one line on their buttons, also with Arial as a wider font. No real phone was used.

On 2026-12-29 all 520 Vitest tests and `npm run test:browser` passed on the owner's Windows 11 computer. Afterwards only the font size of these buttons on narrow screens and one sentence of the README changed. Typecheck, lint and the web build passed with the final state. The EXE was built from a clean copy of it with its own `npm ci`, and `node tools/windows.mjs` exercised it offline in all four areas without network activity. `npm run areas` and `npm run bench` were not repeated, as neither area data nor the simulation changed.

## Version 0.45.2 leaving on a slow computer

On GitHub the browser exercise of 0.45.1 reached its limit of 30 minutes. The runner needed 24 minutes for a first part that had taken 19 minutes with 0.45.0. The exercise now has 45 minutes and prints when each part starts.

A repetition of the last parts without a graphics card and with four processor cores passed once. In two further runs a flight was missing after the back button. One heavy picture had held the page for 7.6 seconds, and the limit of eight seconds for leaving was then nearly used up before the database could answer. Leaving now draws no further picture, and only time in which the page runs counts. Three runs, still with the limit of eight seconds, then stored the flight 3.3, 3.4 and 7.3 seconds after the back button. Because of the third one the limit is now fifteen seconds. The runs without a graphics card were not repeated with it. `tests/local-store.test.ts` covers the counting.

On 2026-12-29 typecheck, lint, all 520 Vitest tests, `npm run areas`, `npm run bench`, the web build and `npm run test:browser` passed on the owner's Windows 11 computer. The EXE was built from a clean copy of the commit with its own `npm ci`. `node tools/windows.mjs` exercised it offline in all four areas and saw no network activity.

Limits: a database that takes more than about six seconds for each reading can still lose the flight when an area is left, and closing the window while it does not answer loses what waits. Turning a phone during the wait leaves the background empty until the area is left. No real phone was used.

## Version 0.45.1 reliable logbook

Until 0.45.0 a single answer of the browser's database that took longer than three seconds limited the logbook or a trainer level to the session. Every later result was then lost on reload, even when the database answered again. A second tab that held the database for six seconds reproduced this: of two flights, one flown during and one after the hold, none was left after a reload. This was the case both for a slow opening and for a blocked store.

With 0.45.1 both flights are kept in both cases. `tests/local-store.test.ts` covers a slow opening, a result of another tab stored meanwhile, aborted commits, leaving with a slow and with a missing database, and malformed data. The browser exercise repeats malformed data, an aborted commit and a store held by a second tab with the real database.

The independent review found that the back button during an active flight could store the flight twice when the database answered late. A real browser confirmed two entries with an answer after four seconds. Leaving now stops the flight first, and each flight is recorded only once. The browser exercise leaves an active flight with such a late answer and expects one entry.

A lost graphics context during a rated flight was tried once in a browser with the same late answer: the flight was stored once. The Windows version no longer offers to reload after such a loss, because its shell prevents a reload by the page. This was derived from the code and not tried on a Windows tablet.

On 2026-12-29 typecheck, lint, all 519 Vitest tests, `npm run areas`, `npm run bench`, the web build and `npm run test:browser` passed on the owner's Windows 11 computer. The EXE was built from a clean copy of the commit with its own `npm ci`. `node tools/windows.mjs` exercised it offline in all four areas and saw no network activity.

Limits: closing the window or reloading the page while the database does not answer still loses the results that wait. In 0.45.1 leaving an area gives up after eight seconds. The planner and result pages do not remove their note about missing storage by themselves. No real phone was used.

## Version 0.45.0 Bassano, Nebelhorn and the choice of area

The game opens with a start page for four areas. The browser exercise checks that neither the game nor any area file is requested before a card is chosen, that the back button returns to the choice and keeps the points of an interrupted flight, that a failed load is explained and can be repeated, and that all requests stay on the local address. The first load is about 0.1 to 0.2 MB. An area then loads between 9 MB (Monte Baldo) and 92 MB (Fassatal), Bassano 40 MB and the Nebelhorn 34 MB. Flight physics, wing classes and scoring are unchanged.

`tests/regions.test.ts` compares the catalogue with the packages, the heights of named summits with their mapped heights, and the start, landing field, thermals and planned routes of both new areas. In the two new areas a changed terrain, road or display layer is rejected by its checksum. The game does not check terrain and roads of Fassatal and Monte Baldo that way, nor `area.json` of any area. `tests/landing.test.ts` flies the landing exercise in all four areas with four wing classes and winds from 0 to 30 km/h. All 96 flights land softly within 35 m of the spot. In Oberstdorf the automatic pilot flies the circuit on the west side, because the slope behind the festival hall leaves too little room for its wide circuit on the right-hand side that is mandatory there in reality.

With ordinary straight flight at 1× the vario shows the first lift after about 13 to 16 seconds in Bassano and 19 to 20 seconds at the Nebelhorn.

An early build of the Bassano trees treated cells without a canopy estimate as trees of 255 m. The importer stopped at that value, the cause is fixed and covered by `tools/test_import_region.py`. The Nebelhorn has no such cells.

Limits: the far plain south of Bassano has no aerial imagery beyond about 6 km from the landing field and is drawn in plain colours. Colours high on the Nebelhorn come from a satellite mosaic with 10 m pixels. Building heights in Bassano are estimates. No real phone has loaded the new areas, and test flights by the owner are still open.

The striped landing field flickered against the ground from a few hundred metres on some graphics hardware. It is now drawn after the ground with a larger depth offset in all areas.

On 2026-12-28 typecheck, lint, all 511 Vitest tests, `npm run areas`, `npm run bench`, `python tools/test_import_region.py`, the web build and `npm run test:browser` passed on the owner's Windows 11 computer. The EXE was built from a clean copy of the commit with its own `npm ci`. `node tools/windows.mjs` exercised it offline in all four areas and saw no network activity. It does not replace a disconnected, clean Windows installation. The first EXE lacked the preview pictures, because the packaging list named only scripts and styles; this check found it. On that computer the start page appears after about 0.1 seconds and an area opens 7 to 13 seconds after the choice, from a local server.

One run of the EXE check failed while the computer was heavily loaded, because two flights were missing after the page was reopened. Version 0.45.1 fixes the cause.

## Version 0.44.0 wind in the landing exercise

The wind of the landing exercise is drawn from 0 to 30 km/h at every start, in steps of 1 km/h, or set by the pilot. It stays the same from start to touchdown and blows against the final. Flight physics and wing classes are unchanged.

At 30 km/h the wind carries the wing more than 1 km while it loses 160 m, and trim speed leaves about 5 km/h over the ground. The start therefore moves 50 m upwind for each metre per second of wind. It lies 300 to 440 m from the spot, with the nose within 10 degrees of it, so that the field is in view on a large screen and on a phone.

`tests/landing.test.ts` flies the exercise at Monte Baldo and in Fassatal with 0, 7, 14, 19, 25 and 30 km/h of wind and all four wing classes. The automatic pilot does nothing for the first ten seconds. Up to 19 km/h it then flies the landing pattern, above that it weaves against the wind. All 48 flights land softly on the field within 35 m of the spot. A straight glide aimed at the spot arrives more than 60 m too high at 0, 10 and 20 km/h, and 30 km/h blows it past the field. By calculation a pilot at 30 km/h has about 24 s to turn into the wind before the spot is out of reach.

A free flight no longer keeps its inputs in memory, about 166 MB for the four hours it may last. A lost graphics device now saves the points of a free flight from one kilometre on. Open from the review of the merged version: at 64× a slow phone may fall behind the clock, and the graphics load of the new clouds has not been measured on a phone. Test flights by the owner are still open.

## Version 0.43.0 landing exercise

The owner reported that the landing exercise was pointless because the start was exactly one glide away from the spot. It now starts beside the field instead: 160 m above the landing field in both areas, 128 m above the ground at Monte Baldo and 155 m in Fassatal, 328 m and 386 m from the spot. A steady wind of 2 m/s blows against the final. Flight physics are unchanged.

In headless 120 Hz runs with class B, a hands-off glide passes the spot 118 m up at Monte Baldo and ends in the lake 923 m away. In Fassatal it passes 111 m up and ends 558 m away. A straight glide aimed at the spot with both brakes at 60% still arrives more than 80 m too high.

A simple automatic pilot with ordinary control input circles down to the right of the field and flies downwind leg, base leg and final. It lands softly on the field with every wing class in both areas, 1 to 22 m from the spot after 97 to 135 s. It leaves the circle at 53 to 72 m above the field, turns onto base at 46 to 61 m and onto final at 28 to 44 m. `tests/landing.test.ts` repeats these flights. The heights in the help text are rounded from them and apply to this game only. At Monte Baldo the ground rises east of the field, so a circuit on that side can touch the slope.

The former short approach remains as a test scenario and keeps the scenery clear of the final. Test flights by the owner are still open.

## Version 0.42.0 thermals, wing reaction and cross-country points

The `lago/13` model with profile version 9 adds sustained thermals and a wing reaction to the change of lift. Spiral, wingover, pitch and stall behaviour in still air is unchanged. The values are game assumptions and no test flight by the owner is claimed.

Headless 120 Hz runs cross one round thermal of 100 m radius in still air, hands off. The climb is the one in the core at that moment. The angle is that of the line from pilot to wing, first back on flying in, then ahead on flying out.

| Climb in the core | Class A | Class B | Class D |
| --- | ---: | ---: | ---: |
| 1 m/s | −2° / +3° | −3° / +4° | −4° / +5° |
| 3 m/s | −5° / +7° | −6° / +11° | −7° / +13° |
| 4.5 m/s | −7° / +12° | −9° / +18° | −11° / +23° |
| 6 m/s | −8° / +17° | −11° / +25° | −13° / +32° |

Met with one half of the wing only, a thermal of 1 m/s leans the wing by 6 to 8 degrees to the side and one of 6 m/s by 25 to 32 degrees, with a turn of about 65 to 73 degrees if the pilot does not react. No case collapsed.

A simple automatic pilot with ordinary control input climbed from the Col Rodella start to about 3,090 m at 11:00, 3,380 m at 13:00, 3,600 m at 15:00 and 3,680 m at 17:00, and from the Monte Baldo start to about 2,200 m at 13:00 and 2,480 m at 15:00, with classes A and C. With class A it flew the preset Fassatal triangle at 13:00 in 36 minutes for 15.7 km and 31.4 points. The preset Monte Baldo triangle at 15:00 took 36 minutes for 9.9 km and 19.9 points.

The rating follows the DHV-XC rules 2026/27, sections 6.2 and 6.3: 1.5 points per kilometre for free distance over up to three turnpoints, 1.75 for a flat triangle and 2.0 for an FAI triangle with a shortest leg of at least 28%. A triangle counts if start and end are less than 20% of its length apart, and the gap is deducted. The game uses flat map distances and has no airspace, landing or recording rules. `tests/xc-score.test.ts` compares it with an exhaustive search on short tracks. It is not an official evaluation.

## Flying on a phone

Version 0.41.0 with the phone controls was exercised in Chromium with emulated touch input and phone screens from 640 x 300 to 412 x 915 CSS pixels, and with a layout test up to tablet sizes. A thumb pulls and releases each brake, both brakes work at once, a sideways thumb shifts the weight, and one thumb raises the wing and slides on to the run until takeoff. Headless launches at both areas with classes A, B and D lift off within 0.1 s of the launch with both keys held.

With drawing switched off, the phone profile of Fassatal holds about 270 MB of textures instead of about 560 MB, and Monte Baldo about 190 MB. Together with buffers and scripts that is roughly 1 GB for Fassatal and 0.7 GB for Monte Baldo. These figures count allocations in Chromium and are not measurements on a phone. The largest aerial sheets are decoded at half their resolution there, finer ones stay complete.

No real phone has been tested. Frame rate, heat, memory limits, sound after a call and the full screen on Apple devices remain open.

## Version 0.37.2 staying in and leaving a steep spiral

The `lago/12` model with profile version 8 follows the owner's feedback on the spiral. The owner reported that any outside brake ended it almost at once in every class, that the higher classes should sometimes need the outside brake to come out, that an exit takes one to two turns, that leaving too quickly should make the wing climb and then surge, and that the wing should lie on its nose.

Headless 120 Hz runs with the ordinary keys enter for 14 s with E and D, then change the brakes. Percentages are those of the display, sink rates are those of the pilot 20 s later. On class B, D at 60% sinks at about 14 m/s and at 75% at about 18 m/s. With 30% outside brake classes B and C stay in the spiral from 60% and 75% and class D from 60%, at about 8 to 13 m/s with E held and 7 to 10 m/s without (0.37.1: out after a few seconds). Class D stalls its inside half at 75% instead of spiralling. From 60% a spiral in classes B to D runs out with 60% outside brake after one to two turns, and with 45% after two to five. From 75% classes B and C need 60% outside brake and two to four turns. These exits assume E released and the inside brake kept. With E held they take longer or do not happen.

Class A opens its brakes by itself, so the pull has to be kept up. It spirals from about 70% and sinks at about 9 m/s at 80% and 12 m/s at 100%. With 30% outside brake it stays in for at least two minutes at about 5 to 8 m/s from 80 to 100% inside brake.

On class B, easing D off with Shift+3 from 75% takes about one turn until the bank falls below 20 degrees, from 60% about 0.7 turns, without a climb. Letting go at once from 75% takes 0.6 turns and climbs 3 to 4 m, but surges by only a few degrees. With 30% outside brake it climbs about 4 m and surges to about 20 degrees, class D 5 m and 40 degrees. From 60% without outside brake classes A and B do not climb. Letting go at once from 75% or more can fold part of a class B wing at the top of the climb, which reopens within about 1.5 s. After a release alone classes A and B level out, C goes on at about 8 m/s and D at about 12 m/s until the outside brake is used, both unchanged after two minutes. A tenth of outside brake for a moment does not end it.

The drawn wing pitches its leading edge down with the depth of the spiral. Alternating full pulls of 0.4 to 1 s in a fixed rhythm of 1.7 s give the same wingovers as in 0.37.1 in all classes. Changing sides at the peak of the swing, later swings can differ. The energy exchange, the thresholds and the class differences are game assumptions. Repeated flight feedback is still open.

## Version 0.37.1 settling and stopping a pitch swing

The `lago/11` model with profile version 7 follows the owner's first test flight of 0.37.0, on class B and pitch only. The owner reported that swings to one side settled too slowly with the brakes open and that a firm pull in the forward surge did not stop pitching.

Headless 120 Hz runs on class B: with open brakes a 40 degree swing to one side falls below 5 degrees after about 3 s (0.37.0: 8 s), with 20 to 30% brake held after about 4.5 to 6 s, and one fore and aft after about 3 s (5 s). After five well timed pulls to about 31 degrees, a 0.3 s pull on both brakes as the wing passes overhead stops the surge near 8 degrees; started 0.15 s later it stops between 13 and 17 degrees. A 0.5 s pull stops it as well, but a swing of about 9 to 12 degrees follows. Brakes held for a second pull the wing back and start a new swing. Well timed pulls build up from about 22 to 31 degrees. A half folded by the disturbance keys reopens about a quarter of a second later against opposite weight than in 0.37.0. Repeated flight feedback is still open.

## Version 0.37.0 pitch, wingover, spiral and wing classes

The `lago/10` model with profile version 6 uses assumed game values, chosen from the owner's description of real behaviour. They are not measurements and no test flight is claimed.

Values from headless 120 Hz runs: on the Lago B, pitch pulls of 0.7 with correct timing grow through about 25, 29 and 32 to 33 degrees and stay there, pulls every 4 s regardless of the swing stay below 20 degrees. Pulls that start already at the front turning point reach about 78 degrees. One brake at 0.8 with weight shift reaches 16 m/s sink after about one turn and settles near 19 m/s. One brake at 0.7 with 0.15 on the outside settles near 11 m/s. A pull straight to full brake spins at about 6 m/s sink. With the brakes open, large roll disturbances die out in all four classes; the slowest, class D, stays below 5 degrees after 16 s. These cases are covered in `tests/manoeuvres.test.ts`, `tests/rotation.test.ts` and `tests/wings.test.ts`.

## Version 0.2.0 local evidence

Evidence collected on 2026-12-22 covers two additional runs using the unchanged unsigned v0.2.0 portable EXE on a network-connected Windows 11 Pro x64 developer machine with a non-elevated process. Its SHA-256 was `A30BABB6AD99DB76211CF58B763E3021711A1F100467D2281187084C7CB10BE7`. Each run started with an empty separate profile, a rejecting loopback proxy and Chromium NetLog from process start. The CDP run applied offline emulation after connecting and before the exercise. Eight HUD and six collapse samples matched between web and desktop at the display precision documented below, including the 23.94 s landing at −1.41 m east and −3.53 m north. A second run used the visible game interface without a debugger. Its unbraked flight ended in a Hard landing after 24.07 s at −5.91 m east and −14.79 m north. It changed cameras and language, then retained English after moving the EXE. This visual exercise used launch flags and did not use an Explorer double-click.

For each start the selected NetLog network-event count and proxy connection count were zero, with 13 NetLog events recorded. A separate Electron positive control produced one rejected proxy connection and 19 matching NetLog events. These observations do not cover all operating-system network activity. The proxy and logging flags are described in the [Electron command-line switches documentation](https://www.electronjs.org/docs/latest/api/command-line-switches). Hyper-V access was denied and Windows Sandbox unavailable.

To reproduce the automated comparison, build the web version with `npm run build` and the portable EXE with `npm run dist:win`. On Windows run `npm run test:browser` and then `node tools/windows.mjs` with the built EXE. The [Windows workflow](../.github/workflows/windows.yml) builds the EXE on pull requests and on pushes to `main`, and by hand. It does not start the EXE. For the remaining independent acceptance, copy only that EXE to a clean graphics-capable Windows x64 machine or VM, ensure no prior application cache is available, disconnect networking before its first double-click, and use a standard account without developer tools. Check both scenarios, cameras, controls, landing, local content and network attempts. Change language or settings, move the EXE and reopen it offline. Compare the flight trajectory using HUD samples, flight time and touchdown with the web build under identical timestamped inputs at the documented display precision and record actual results. ISSUE-0002 stays open until this acceptance is performed.

An earlier v0.2.0 local run passed 39 Vitest tests, lint, typecheck, areas, the benchmark on Node 24, the synthetic importer test on Python 3.12, the build and the Chromium standard path. The portable Windows EXE was exercised via CDP. Browser and EXE telemetry matched at displayed precision. The window went offline after initial loading. This is not an offline first launch. ISSUE-0002 remains open.

The following synthetic game measurements start from the test area in trim. A signed disturbance of 0.4 or 0.9 is applied for one second, then each follow-up is held for five seconds. The table gives the disturbed half filling, signed heading change in degrees toward the disturbed side, and height loss in metres at six seconds. Left-side tests mirror right-side results for filling, turn, roll, lateral displacement and height loss. These values are game assumptions, not flight advice or measurements of a real wing.

| Side | Strength | Follow-up | Filling | Turn ° | Loss m |
| --- | ---: | --- | ---: | ---: | ---: |
| Right | 0.4 | free | 1.000 | 39.510 | 7.943 |
| Right | 0.9 | free | 0.995 | 109.546 | 11.069 |
| Right | 0.4 | opposite weight 0.75 | 1.000 | -14.718 | 8.112 |
| Right | 0.9 | opposite weight 0.75 | 0.999 | 49.223 | 10.531 |
| Right | 0.4 | opposite brake 0.7 | 0.999 | -35.521 | 8.059 |
| Right | 0.9 | opposite brake 0.7 | 0.995 | 42.175 | 10.627 |
| Right | 0.4 | both brakes 1 | 0.614 | 122.237 | 11.295 |
| Right | 0.9 | both brakes 1 | 0.243 | 202.171 | 15.622 |
| Right | 0.4 | hold disturbance | 0.018 | 208.665 | 15.994 |
| Right | 0.9 | hold disturbance | 0.000 | 316.444 | 22.435 |
| Left | 0.4 | free | 1.000 | 39.510 | 7.943 |
| Left | 0.9 | free | 0.995 | 109.546 | 11.069 |
| Left | 0.4 | opposite weight 0.75 | 1.000 | -14.718 | 8.112 |
| Left | 0.9 | opposite weight 0.75 | 0.999 | 49.223 | 10.531 |
| Left | 0.4 | opposite brake 0.7 | 0.999 | -35.521 | 8.059 |
| Left | 0.9 | opposite brake 0.7 | 0.995 | 42.175 | 10.627 |
| Left | 0.4 | both brakes 1 | 0.614 | 122.237 | 11.295 |
| Left | 0.9 | both brakes 1 | 0.243 | 202.171 | 15.622 |
| Left | 0.4 | hold disturbance | 0.018 | 208.665 | 15.994 |
| Left | 0.9 | hold disturbance | 0.000 | 316.444 | 22.435 |

At one second, right-side filling is 0.510 at strength 0.4 and 0.045 at 0.9, with height losses of 1.365 m and 1.779 m. A neutral run loses 1.080 m. The tests check mirrored response, increased loss and turn, control effects and the resulting wing outline. Free release in these cases reopens above 0.99 filling, but deep symmetric braking or continued disturbance leaves it below 0.7 and increases loss. A separate long-pull test remains below 0.01 after release while a branch with opposite weight exceeds 0.95. Slack lines or absent forward flow prevent immediate reinflation in the tested step. These counterexamples rule out guaranteed recovery, not every possible outcome.

## Flight evidence

`tools/reference.py` runs GliderSim 2022.3.0a0 calculations for trim, symmetric braking and a moderate turn. Reproduce the reference using the command in `tools/reference.py`. The [DHV Skywalk Mescal 4 M report](https://service.dhv.de/db1/technictestreport2.php?item=-2263&lang=de) reports damped roll oscillations and self-recovery. The model is qualitatively oriented to these observations, not a reproduction of that wing. No test-pilot feedback is claimed.

On Windows x64, Node 24.24.0 and i9-11900KF, `npm run bench` reported 1.1 µs median and 1.6 µs p95 per physics step in its airborne benchmark scenario without ground contact. This is a baseline, not a Rust/WASM comparison or a guarantee on other hardware.

## Version 0.6.0 local parachutal stall evidence

The `lago/5` model and profile version 5 use game assumptions for thresholds, forces and progression. The [Ozone Alpina 4 manual, page 16](https://cdn1.flyozone.com/wp-content/uploads/sites/1/2018/07/Alpina-4-manual-EN-v1.0.pdf#page=18) provides qualitative context for vertical descent, an open wing and little forward motion only. This is not flight instruction. The local targeted run passed 29 tests. The tests cover entry, holding and possible recovery as well as comparison cases including fullstall.

The local web exercise passed and captured external, cockpit and lookup views at tick 18000 in `test-results/web-parachutal-{external,cockpit,lookup}.png`. At that tick the recorded air-relative horizontal speed was 0.31 m/s and sink was 5.40 m/s, both wing halves had filling 1 and normalized tension was 1.00. Pilot altitude minus wing altitude was −6.50 m. As in reference 01, the full orange canopy and taut lines are visible above the pilot. The pilot appears smaller and the fabric has less detail. Compared with reference 02 the forward view shows simpler risers and the hands are out of frame at this brake setting. Looking up shows an open span and a scalloped trailing edge. The target marker partly overlaps the altitude display in the cockpit, while vario and HUD remain legible. These images show the simplified game model and are not validation against a real manoeuvre.

## Version 0.5.0 local rotation evidence

The `lago/4` model with profile version 4 uses assumed forces and thresholds for this game, not measurements of real manoeuvres or flight instructions. The local targeted run reported 33 tests passed. In `tests/rotation.test.ts`, both sides and a steady wind exercise a loaded descending spiral, SAT and spin. The spiral and SAT use the same final controls with different weight-shift timing. Over more than a revolution the spiral has bank above 60°, tension above 2 and sink faster than 9 m/s. In the SAT the air-relative horizontal velocities oppose each other and interpolate to a near-zero velocity between pilot and wing. The spin has a slow inside half and forward flow on the other. The tested releases return to near-trim motion, not a guarantee of recovery in every state. The [SAT description](https://voler.info/en/media/Looping-E.pdf#page=11) and [one-sided stall description](https://service.dhv.de/dbfiles/tmo/betriebsanweisungen/B_GS-01-2957-25.pdf#page=24) provide qualitative context only.

The local 0.5.0 browser exercise passed the standard path and recorded a short approach at 24.10 s, E −1.68 m, N −4.21 m, normal 0.92 m/s and tangential 8.06 m/s. The additional captured flight starts each manoeuvre after 140 s of neutral flight and captures each input sequence at about 10 s. The external, cockpit and lookup captures show a steep bank in the spiral, a distinct SAT attitude and asymmetric wing deformation in the spin. The mesh and pilot remain simplified and cannot show real fabric or individual line dynamics. These images are game observations, not visual validation against measured real manoeuvres.

On Windows x64, Node 24.24.0 and i9-11900KF, the 0.5.0 headless benchmark reported 2.4 µs median and 4.5 µs p95 per airborne step. Its timed keyboard flight contacted at 533.95 s, E −0.32 m, N −0.88 m, normal 1.21 m/s and tangential 7.13 m/s. Replay of 64554 recorded control ticks matched contacts and final state. The browser approach and keyboard flight use different control histories. No Windows 0.5.0 exercise or offline first-start acceptance is claimed.

## Version 0.4.0 local manoeuvre and flight evidence

The simplified `lago/3` model uses profile version 3. These synthetic game cases are not real flight instructions or measurements. At 120 Hz, `tests/manoeuvres.test.ts` uses recorded key transitions from the test area, without state feedback. With 98-tick alternating brake pulses at ticks 0, 192, 384, 576, 768, 960, 1152 and 1344, successive lateral peaks in the comparison run reach about 19°, −24°, 61°, −88°, 112°, −129° and 136°; the pilot rises above the wing. A phase-shifted run with equal total left and right brake travel peaks at 52° absolute. With symmetric 80-tick pulses starting at 0, 399, 776 and 1149, forward pitch peaks reach 47°, 64°, 72° and 74°; equal-duration pulses at 0, 480, 960 and 1440 peak at 47°. Angles are relative pilot–wing pendulum angles, not wing attitude.

A 105-tick symmetric pull held thereafter produces separation near 1. At tick 600 the centre-of-mass vertical speed is −8.99 m/s and forward speed is 0.17 m/s, while pilot vertical speed is −9.20 m/s. The 48-tick moderate pull has no separation and centre-of-mass vertical speed of −1.00 m/s at that tick. A tested release can reattach, whereas continued deep pull keeps separation high. In a separate pitch run with 96-tick pulses at 0 and 396, the frontal value exceeds 0.20 at tick 718 with 101° pitch, pilot 1.2 m above the wing, normalized tension 0.14, filling 0.99 and airflow along the line of 10.83 m/s. At tick 750 filling is 0.67 and tension 0.38. Later filling falls below 0.3. A pulse at tick 480 instead does not collapse in that case. The tests also compare support with an otherwise identical filled wing. The rigid-line re-tensioning impulse makes normalized tension unsuitable as a reliable real g load. These cases do not guarantee recovery.

The local web exercise captured the short approach at ticks 950, 334, 360 and 750 for wingover, pitch, stall and frontal collapse respectively in `test-results/web-{wingover,pitch,stall,front}-{external,cockpit,lookup}.png`. Lookup is the cockpit view turned upward. At tick 950 the wingover angle is 111°, the pilot is 2.31 m above the wing and tension is 0. At tick 334 pitch is 66° and tension is 0.63. Filling is 1 in both samples. The supplied reference shows more detailed external shape and fabric. The current wing, pilot and lines remain simplified. Cockpit inspection uses the mouse to look up, and replay UI remains open.

On Windows x64, Node 24.24.0 and i9-11900KF, the 0.4.0 headless benchmark measured 2.5 µs median and 4.3 µs p95 per airborne step. Its short approach with direct symmetric input of 0.771 from 20 s contacted at E −0.60 m, N −1.49 m, normal 0.85 m/s and tangential 8.31 m/s; full pull from 20 s produced 7.85 m/s normal speed. The browser short approach reported 24.10 s, E −1.68 m, N −4.21 m, normal 0.92 m/s and tangential 8.06 m/s. The headless timed keyboard flight contacted at 654.20 s, E 8.55 m, N 10.49 m, normal 1.22 m/s and tangential 7.14 m/s; its 78984 recorded control ticks replayed to matching contacts and final state. These are separate control histories, not cross-build tolerances. No Windows 0.4.0 exercise or offline first-start acceptance is claimed.

## Version 0.3.0 keyboard flight measurement

The local `npm run bench` headless run uses `KeyboardFlight` with timed key-code events, without a physical keyboard or browser input. It starts the `flight` scenario in `monte-baldo@1` with model `lago/2`, position E 3440 m, N −425 m, height 1745 m and heading 4.834562028 rad. At 380 s it presses D and E, releases both at 622.092 s and presses 3, releases 3 at 623.092 s and presses Space at 647.092 s. The script in `tools/bench.ts` defines the events and advances the flight at 120 Hz.

Pilot contact occurred at 653.201832 s at E −1.389782 m, N 11.846964 m and height 66 m, with normal speed 1.725752 m/s, tangential speed 5.366935 m/s, bank approximately 0 rad and pitch −0.007482 rad. The result was landed, 11.928204 m from the target centre. Wing contact occurred at tick 78609.860243 and the run ended at tick 78865. Replaying all 78865 recorded control ticks in the same run matched events and final state exactly. These rounded values describe this run and are not cross-device tolerances.

The existing direct normalized-input flight reaches about 0.17 m from the centre with step changes in brake input and weight shift of 0.7. The keyboard flight uses ramped brake input and weight shift up to 1, so the flights have different control histories. The browser and EXE evidence below covers a short approach. The duration comparison below shows different modeled responses to one and six seconds of input. The existing GliderSim reference values below remain unchanged and have the stated mass and density limitations. Pilot feedback is still outstanding.

## Terrain and visual comparison

The v0.3.0 terrain used modified Copernicus GLO-30, AWS 2021 release, EGM2008; see [notices](../THIRD_PARTY_NOTICES.md). The reference point is about 1744.8 m, just east of the slope; the selected start is about 89 m west, terrain 1738.52 m and initial height 1745 m. The narrow shoreline and meadow are estimates; 30 m source data are not measured 5 m terrain. Veneto WFS `rv:c0101071_lidar5m` returned four candidate tiles 12_2K_1594, 1595, 1671 and 1672 in Fuso 12 for the corridor. The [index metadata](https://geodati.gov.it/geoportale/visualizzazione-metadati/scheda-metadati?metadataid=r_veneto%3Ac0101071_Lidar5m) lists 25 June 2024 and IODL2 for the index only; each raster's currency, vertical datum and redistribution remain unverified. No Veneto raster is included. A [tandem side-view flight video](https://www.youtube.com/watch?v=TXfTfUIDnOg) informed qualitative terrain and movement comparison, not measurements.

For local 0.14.0 terrain and building data, see [area data](area-data.md).

### Local terrain evidence for version 0.3.0

The local reimport of the existing `garda.tif` reproduced the Monte Baldo area JSON and three terrain binaries byte for byte. Source area files also matched the local web build, desktop build and `app.asar` area files. The test area JSON matched those three copies. The local v0.3.0 portable EXE has SHA-256 `87a69ac706d0380131550120c06e4b62af0216035edee376a8055f5c4054b21d`. Its embedded 7z contains a `resources/app.asar` with the same SHA-256 as the checked unpacked build. A genuine offline first launch remains unverified. At six fixed points, (3440, −425), (81.706, 204.265), (0, 0), (−40, 0), (−33.81, −15.59) and (−1.389782, 11.846964) in metres east and north, and 16 boundary points at ±360 m and ±6000 m on each axis with offsets of ±0.05 m and the other coordinate at 17.13 m, vertical contact and a ray cast against the base terrain meshes without decorations differed by at most 0.000045 m. This does not test a dynamic LOD switch.

The [Veneto DTM page](https://idt2.regione.veneto.it/nuovo-dtm-derivato-da-dati-lidar/) points to `c0101071_Lidar5m` for coverage. Four individual candidate rasters from the [regional downloader](https://idt2.regione.veneto.it/idt/downloader/download) were inspected locally, without adoption or distribution. Each ASC has 400 × 400 cells at 5 m spacing. Archive timestamps from June 2024 are not acquisition dates.

| Tile | Download ID | Valid cells | Sampled role |
| --- | ---: | ---: | --- |
| 12_2K_1594 | 1551 | 131069 | Centre, approach and task corners |
| 12_2K_1595 | 1552 | 160000 | Launch |
| 12_2K_1671 | 1626 | 160000 | Candidate south-west tile |
| 12_2K_1672 | 1627 | 159785 | Candidate south-east tile |

The ASC files have no `.prj`. The local calculation assumed zone 12 [EPSG:7795](https://epsg.io/7795) with east and north axes. It projected game coordinates to that CRS and compared valid raster cells with WFS index polygons. Launch, approach, centre and four task corners agreed. On the straight line from flight start to target centre, six of 1001 evenly spaced points including both endpoints had different raster and index assignments. Eleven parallel lines at 10 m intervals from −50 m to +50 m, each with 1001 points, had 331 differences including the centreline, of which 271 had index tile 1672 and a different ASC-based assignment. The lower bounding-box corners of the WFS polygons were about 18.81–18.84 m west and 74.71–74.74 m north of the raster corners. These comparisons do not establish a correction. Raster location, vertical datum, actual acquisition year and rights remain open. The [geoportal terms](https://idt2.regione.veneto.it/condizioni_utilizzo_geoportale/) refer to the metadata for each dataset.

The implemented views were compared with the supplied PNGs using `test-results/web-flight.png`, `web-cockpit.png`, `web-lookup.png`, `web-approach.png` and `web-bank.png`. Against reference 1 the full orange wing, lines, pilot and map are present, but detail is lower, pilot smaller, HUD box larger and terrain less rocky. Against reference 2 the centre is open, hands and risers are block-like, and a three-line vario remains without HUD; there are no photographic textures. Replay UI does not exist, so the third comparison remains open.

### Comparison details

The reference averages seconds 25–30 after ramped inputs. Differences are absolute; percentages use the reference as denominator. Tolerances are 15% for horizontal airspeed, sink and glide ratio and 1°/s absolute for turn rate. Sources: [GliderSim](https://github.com/pfheatwole/glidersim), [Parametric Paraglider Modeling](https://digitalcommons.calpoly.edu/theses/2441/), [DHV classification](https://www.dhv.de/dhv-musterpruefstelle/klassifizierung/) and [Rapier documentation](https://rapier.rs/docs/user_guides/javascript/getting_started_js/); no practical Rapier comparison was made.

GliderSim uses an 85 kg payload plus the Hook 3 size 25 wing and air density 1.225 kg/m³. The game uses 75 kg pilot plus 10 kg equipment as the 85 kg load for its polar, without a separate air density parameter. The different mass basis and implicit density limit comparability.

| Controls | Metric | Reference | Game | Absolute difference |
| --- | --- | ---: | ---: | ---: |
| Trim | Horizontal speed m/s | 9.638 | 9.800 | 0.162 (1.7%) |
| Trim | Sink m/s | 0.985 | 1.080 | 0.095 (9.6%) |
| Trim | Glide ratio | 9.783 | 9.074 | 0.709 (7.2%) |
| Trim | Turn °/s | 0 | 0 | 0 |
| Both 0.4 | Horizontal speed m/s | 8.594 | 8.599 | 0.005 (0.1%) |
| Both 0.4 | Sink m/s | 1.005 | 0.982 | 0.023 (2.3%) |
| Both 0.4 | Glide ratio | 8.553 | 8.758 | 0.205 (2.4%) |
| Both 0.4 | Turn °/s | 0 | 0 | 0 |
| Left 0, right 0.35 | Horizontal speed m/s | 9.200 | 9.309 | 0.109 (1.2%) |
| Left 0, right 0.35 | Sink m/s | 0.997 | 1.024 | 0.027 (2.7%) |
| Left 0, right 0.35 | Glide ratio | 9.227 | 9.091 | 0.136 (1.5%) |
| Left 0, right 0.35 | Turn °/s | 3.791 | 4.127 | 0.336 |

After 200 seconds of trim, a right brake and weight input held for 1 versus 6 seconds yields at 7 seconds respectively 0.00° versus 20.32° bank, 1.08 versus 3.22 m/s sink and 8.44 versus 27.49 m altitude loss; at 12 seconds loss is 13.84 versus 33.97 m. The longer input leaves bank and motion after release, followed by recovery; this is modeled delay, not pilot testimony. The step benchmark uses repeated alternating right-brake inputs after setup, 60,000 steps with the first 5,000 excluded.

The automated flight test crosses the meadow without contact after 354 s at 1296.68 m above its 66 m reference, and a separate full input-only flight lands about 0.17 m from the target centre. The browser/EXE exercise instead flies the short approach and checks visible touchdown; it is not the full-flight test. Browser and EXE automation checks language, notices, both cameras, lookup, simultaneous A+D+Q inputs before focus loss and their clearing after resuming using visible HUD values, identical controls across both perspectives with a camera switch, eight HUD samples including after braking, restart, time scale, approach and result. Replay continuation tests compare identical state exactly at matching ticks; a changed input diverges only after its tick. The desktop comparison matches visible HUD samples and result at display resolution: 1 m, 0.1 m/s, 1 km/h, 0.01 s and 0.01 m as applicable; this does not establish a finer numeric trajectory tolerance.

The matching visible short-approach result was 23.94 s, E −1.41 m and N −3.53 m, with 3.80 m offset, 1.72 m/s normal speed and 5.63 m/s tangential speed.
