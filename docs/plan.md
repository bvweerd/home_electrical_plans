# Plan: Swedish home electrical planner

## 1. Goal

A browser app in which you plan the complete electrical installation of a house (and its outbuildings) according to
Swedish standards and practice, starting from a floor plan. The app suggests as much as possible itself; you adjust
everything; the outputs are ready to discuss with a registered electrician and to take to the store.

| Output | Format | Purpose |
|---|---|---|
| **Installation drawing** per floor | SVG/PDF, A3, 1:50 | Points with IEC 60617 symbols, switch connections, conduit runs, circuit numbers, legend with heights |
| **Data/media drawing** | SVG/PDF | Ethernet outlets, access points, media cabinet, data conduits |
| **Outdoor/site drawing** | SVG/PDF | Outbuildings, ground cables and trenches, EV charger, outdoor lights |
| **Single-line diagram** of each panel | SVG/PDF | Main switch, SPD, RCDs, MCBs/RCBOs, sub-panel feeds |
| **Group schedule** (*gruppförteckning*) | PDF (label for the panel door) + CSV | Circuit number → protection, cable, rooms/points |
| **Panel layout** | SVG | DIN rail positions, modules, spare space |
| **Cable and conduit list** | table + CSV | Length per run (+ waste), per type: förtrådat rör 3G1.5, VP 20 mm, Cat6, ground cable |
| **Shopping list (BOM)** | table + CSV, per store | Packs and rolls rounded up, price indication, store article names in Swedish |
| **Checks** | panel in the app | Rule violations with the rule and source (bathroom zones, RCD, load, voltage drop, distances) |
| **Work split** | checklist | DIY preparation vs. electrician work |

## 2. User flow

```
1. Project      → house type (villa / fritidshus / renovation), main fuse, phases, heating, stores to compare
2. Floor plan   → upload image/PDF  ─┐
                  or draw it         ├─► walls, openings (doors/windows), rooms with type and name
                  or use a template ─┘     + scale (two clicks on a known dimension, e.g. a door = 0.9 m)
3. Fixtures     → appliances and furniture that drive the electrics: hob, oven, dishwasher, fridge, washing machine,
                  dryer, water heater, heat pump, wood stove, bed, sofa/TV, desk (suggested from labels like "DM", "TM", "VVB")
4. Suggest      → one click: points, switches, window outlets, ceiling points, data, panel position, circuits, runs
5. Edit         → drag, add, delete, change type/height/circuit; a pinned edit survives a new suggestion run
6. Site         → outbuildings, EV charger, outdoor lighting, trenches, sub-panels
7. Check        → rule panel (errors/warnings/info), load and main fuse, voltage drop per circuit
8. Output       → drawings, group schedule, panel, cable list, BOM; save the project (JSON) or share by link
```

## 3. Floor plan import

The example plan (broker drawing, see [example-floorplan.md](example-floorplan.md)) is typical: thick black
walls, thin window symbols, room names in Swedish, appliance abbreviations, no dimensions. Import in three levels:

1. **Trace (MVP).** The image is the background; the user calibrates the scale with two clicks on a known
   dimension, then draws walls with snapping (orthogonal, wall thickness 120/150/300 mm), places doors and windows on
   walls, and clicks inside a room to create it (flood fill on the wall polygons). Always possible, also for bad
   scans.
2. **Automatic wall detection.** In the browser, on a canvas: threshold → thick dark strokes (morphological opening
   with a kernel the size of the wall thickness) → vectorise to orthogonal segments → gaps in outer walls with thin
   parallel lines = windows, gaps with an arc or a wide opening = doors. The result is the same editable model as in
   level 1; the user corrects it.
3. **Text recognition.** OCR (Tesseract.js, Swedish) for room names and abbreviations: *Kök, Matsal, Vardagsrum,
   Sovrum/Rum, Hall, Entré, WC, Dusch/Tvätt, Bad, Tvättstuga, Förråd, Groventré, Kontor*, and *K, F, KF, DM, TM, TT,
   VVB, Spis, Ugn, Mikro*. A dictionary in `rules/room_types.yaml` maps them to room types and fixtures.
   Optional later: send the image to a vision model (Claude API, with the user's own key, opt-in) for difficult
   plans; the answer goes into the same model and is shown for review.

PDF input via pdf.js (first page rendered to an image; vector PDFs could later give walls directly).

## 4. Data model (project JSON)

```
Project
├── settings      house type, main fuse (16/20/25 A), phases, earthing system (TN-C-S), stores, rule set version
├── sites[]       plot with buildings, trenches, outdoor points
└── buildings[]   main house, garage, friggebod, sauna, …
    ├── panels[]          consumer unit / sub-panel / media cabinet: position, modules, feed (from panel X, cable)
    └── floors[]
        ├── background    image, scale (px/m), rotation
        ├── walls[]       polyline, thickness, type (outer/inner/wet-room)
        ├── openings[]    door/window: wall, offset, width, sill height
        ├── rooms[]       polygon, type, name, ceiling height
        ├── fixtures[]    appliance or furniture: type, position, rotation, power, phases
        ├── points[]      outlet/switch/ceiling/window/data/AP/smoke detector/…: position, height, wall, circuit, pinned, source rule
        ├── controls[]    switch → controlled points (one-way, two-way, dimmer, timer, smart relay)
        └── runs[]        conduit route: polyline through boxes, conduit type, contents (circuits / cables)
circuits[]   number, panel, protection (MCB/RCBO, A, curve, poles), RCD, cable type, points, load
```

Every suggested object has `origin: "rule:<id>"`; a user edit sets `pinned: true`. A new suggestion run only
replaces unpinned objects.

## 5. Suggestion engine

Input: the model of steps 2–3. Output: points, controls, panel position, circuits and runs. All rules are data
(`rules/*.yaml`, see [suggestion-rules.md](suggestion-rules.md)), each with a source and a confidence level from
[swedish-standards.md](swedish-standards.md).

1. **Rooms → requirements.** Per room type: number of outlets, ceiling points, data points, special points.
2. **Place points on walls.** Candidate positions along usable wall (not behind doors swinging open, not in
   openings, ≥ 0.1 m from corners); score them on distance to fixtures (bed sides, TV wall, desk, worktop), even
   spread over walls, and preference for inner walls (fewer penetrations of the vapour barrier). Greedy with a
   minimum spacing.
3. **Window outlets.** One switched outlet beside each window in living spaces, on the side away from the
   door swing; all window outlets on one control (switch at the entrance, timer or smart relay).
4. **Switches.** At each room door on the latch side, 1.0 m; two-way switches in rooms with two entrances and
   in halls/stairs; outdoor light switch inside each exterior door.
5. **Wet rooms.** Zones from the shower/bath fixtures; outlets only outside zones 0–2 (mirror outlet beside the
   mirror), washing machine outlet outside zone 2, IP classes on the fittings.
6. **Kitchen.** Worktop outlets at 1.1 m every ~1 m of worktop (not above the hob or sink), dedicated points
   behind dishwasher/fridge/oven/microwave/hood, hob connection 5G2.5 on 3×16 A, island outlet.
7. **Panel position.** Candidates on inner walls of hall/entrance/laundry/technical room, not in wet zones or
   bedrooms; minimise the sum of run lengths (weighted by cable size), preference near the meter and the water
   heater. The media cabinet goes next to it or near the fibre entry.
8. **Circuits.** Group points per room/zone (10 A, 1.5 mm², limit on points and estimated load per circuit),
   own circuits for appliances, spread over RCDs and phases (balance), spares. EV charger, outbuildings and heat
   pump get their own RCBO/RCD.
9. **Runs.** Route from the panel through the ceiling/attic to a ceiling box per room, then down in walls to the
   points (Swedish timber frame practice): shortest paths on a graph of wall centre lines and ceiling, with limits
   per run (bends between draw boxes, conduit length). Data runs separately, star topology to the media cabinet.
10. **Lengths.** Run length + vertical drops (ceiling height − point height) + reserve in boxes (0.3 m per box) +
    waste (5–10 %).

## 6. Checks (`analysis/`)

| Check | Rule |
|---|---|
| Wet zones | No outlet/switch in zone 0/1; IP class per zone |
| RCD | Every outlet ≤ 32 A behind a ≤ 30 mA RCD; EV with type B or A + 6 mA DC |
| Circuit load | Sum of estimated load ≤ protection; points per circuit within the set limit |
| Cable vs protection | 1.5 mm² ≤ 10 A (16 A per installation method), 2.5 mm² ≤ 16 A, … per table |
| Voltage drop | ≤ 4 % per circuit including feeders to sub-panels |
| Main fuse | Load calculation with diversity (SS 437 01 02 § 8) vs. main fuse; EV load balancing |
| Phase balance | Difference between phases within a margin |
| Panel | Enough modules + 30 % spare |
| Placement | Counts per room vs. rule set; switch at every door; outlet on every furnishable wall |
| Data | Run length ≤ 90 m; data conduit separate from power |
| Catalogue | Every BOM line exists in the catalogue |

Each message has a code, the rule and its source, and points to the object in the drawing.

## 7. Technology

Same approach as [Buildplans](https://github.com/bvweerd/Buildplans): **plain JavaScript ES modules, no build step,
no framework**, static hosting on **GitHub Pages** (deployed from the `main` branch root; `.nojekyll` serves the files as they are).

- Drawing and editing: **SVG** (crisp at every zoom, directly exportable); pan/zoom/snap ourselves.
- Image import: canvas + own wall detection; **pdf.js** for PDFs; **Tesseract.js** for OCR (lazy-loaded).
- Data: **js-yaml** for the catalogue and rules (import map, CDN).
- PDF export: print stylesheet (A3) first, later **jsPDF/svg2pdf**.
- Storage: `localStorage` + export/import of the project JSON; sharing by compressed URL for small projects.
- Tests: Node (no DOM) runs generated houses through suggestion + checks + lists (`npm run check`, snapshot),
  Playwright for UI smoke tests, JSDoc + `tsc` for types. CI on GitHub Actions.

## 8. Folder structure

```
home_electrical_plans/
├── index.html               ← landing page (GitHub Pages), links to the app
├── app/                     ← the web app
│   ├── index.html · css/
│   └── js/
│       ├── core/            ← geometry, units, model (project JSON, ids, pinning), catalogue + rules loader
│       ├── import/          ← image/PDF background, calibration, wall detection, OCR
│       ├── suggest/         ← rooms → requirements → points, switches, window outlets, panel position
│       ├── analysis/        ← circuits, runs, checks, load calculation, voltage drop, lengths, BOM
│       ├── output/          ← symbols (IEC 60617), installation drawing, single-line, group schedule, panel, BOM
│       └── ui/              ← editor, tools, panels, i18n
├── catalog/                 ← materials_se.yaml (items, packs, prices, sources per store)
├── rules/                   ← room_types.yaml, placement.yaml, circuits.yaml (defaults with source + confidence)
├── docs/                    ← plan, standards, suggestion rules, example, glossary
└── tools/                   ← check, layers, snapshot, detect, i18n, ui (Node); see architecture.md
```

## 9. Phases

| Phase | Content | Done when |
|---|---|---|
| **0 Research and plan** | This document, standards summary, rules, example, starting catalogue, Pages | ✅ |
| **1 Editor + model** | Project JSON, background image + calibration, draw walls/openings/rooms, place points by hand, save/load | ✅ undo/redo, autosave, share link, templates |
| **2 Suggestions** | Room requirements, point placement, window outlets, switches, wet zones, kitchen, panel position | ✅ checked on 300 generated houses (`npm run check`) |
| **3 Circuits and runs** | Circuits, RCD/phase split, routing, lengths, checks | ✅ group schedule, cable list, voltage drop, load and main fuse |
| **4 Outputs** | Installation drawing with symbols, single-line, panel layout, BOM per store, PDF | ✅ A3 sheets and a report via the browser's print to PDF; CSV exports |
| **5 Import automation** | Wall detection, door/window detection, OCR of room names and appliances | ✅ the example imports with 13 walls, 7 rooms, 6 of 7 named; 39 of 40 synthetic plans (`npm run detect`) |
| **6 Site** | Outbuildings, sub-panels, ground cables, EV charger, outdoor lighting, load calculation and main fuse | ✅ |
| **7 Ethernet and smart home** | Data outlets, APs, media cabinet, patch panel; optional KNX/smart relays for window outlets | ✅ data runs and BOM; window outlets by switch, timer or smart relay (no KNX) |
| **8 Translations** | Swedish and Dutch UI | ✅ `?lang=sv`, `?lang=nl` (`npm run i18n`) |

Still open: JSDoc type checking with `tsc` (`npm run types`), CI on GitHub Actions, direct PDF export (jsPDF), and
verifying the values marked `verify: true` against the paid standards.

## 10. Risks

| Risk | Approach |
|---|---|
| Standards are paid; counts per room unverified | Rules as data with `verify: true`; buy SS 437 01 02 ed. 2 and fill them in |
| Users might treat the output as approved design | Every output marked "planning basis"; the DIY/electrician split in the app |
| Wall detection fails on some drawings | Tracing always works; detection is a helper, not a requirement |
| Prices and assortment change | Catalogue with source and date per price; "indicative" everywhere; easy YAML updates |
| Plans without dimensions | Calibration from a door (0.9 m) or a known outer dimension; show the assumed scale |
