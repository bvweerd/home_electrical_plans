# Architecture

Plain ES modules, no build step, no framework. The app is served as static files (GitHub Pages) from `app/`;
libraries come in through an import map (`app/vendor/js-yaml.mjs` vendored; pdf.js and Tesseract.js lazy-loaded
from jsDelivr only when a PDF or OCR is needed).

## Layers

```
core  →  import ┐
      →  suggest ┴→  analysis  →  output  →  ui
```

| Layer | Folder | Does | May import |
|---|---|---|---|
| core | `app/js/core/` | geometry (`geom.js`), the project model and settings (`model.js`), cleaning of projects from outside (`sanitize.js`), bathroom zones (`zones.js`), JSDoc types (`types.js`) | – |
| import | `app/js/import/` | floor plan image → walls, openings, rooms, scale (`detect.js`); click-to-room (`rooms.js`); detection + labels → floor (`plan.js`); generated houses for tests and templates (`generate.js`) | core |
| suggest | `app/js/suggest/` | rooms → furniture guesses (`furnish.js`), room edges with walls and neighbours (`roomgeo.js`), points, switches, window outlets (`points.js`), panel position and the whole run (`index.js`) | core |
| analysis | `app/js/analysis/` | circuits and the consumer unit (`circuits.js`), conduit and data runs (`runs.js`), load and main fuse (`load.js`), rule checks (`checks.js`), cable capacity with grouping, loop impedance and short-circuit current, box entries (`protection.js`), material count and pricing (`bom.js`), labour hours (`labour.js`), penetrations and tight boxes for the other trades (`trades.js`), the rows of the test protocol with the measured values and their limits (`measure.js`); `index.js` drops points and panels marked *remove* and runs them in order | core, import, suggest |
| output | `app/js/output/` | SVG symbols and drawings (`symbols.js`, `drawing.js`), dimension lines (`dimensions.js`), the places of all texts on paper (`labels.js`), the A3 frame with title block (`sheet.js`) and the numbered drawing set (`sheets.js`), wall elevations of wet rooms and kitchens (`elevation.js`), group schedule and CSV, panel layout and single-line, shopping list with a wholesaler (E-number) CSV, test protocol, grid notification and revisions (`documents.js`), DXF R12 of a floor (`dxf.js`), printable report — all as strings | all lower layers |
| ui | `app/js/ui/` | the editor: store (undo, autosave, share links), canvas (modes plan/points/routes/site, rulers, grid; site mode ticks off progress per point), edit operations without DOM (`edit.js`: wall and corner moves with rooms following; `arrange.js`: several objects at once — copy, paste, move, line up; `position.js`: distances to the nearest corner, resizing, arrow keys, names), tools, side panels, dialogs, file import, i18n | everything |

`import` and `suggest` are siblings and must not import each other. Everything below `ui` runs without the DOM, so
Node can run the whole pipeline (`tools/check.mjs`). `npm run layers` enforces the table and rejects cycles.

## Data flow

```
project JSON ──suggestProject(project, rules)──▶ project with points and panels (pinned objects kept)
            ──analyse(project, rules)──▶ { plan, runs, load, checks, bom, labour, trades }
                                           │
                     output/*  ◀───────────┘  drawings, schedule, panel, BOM, report
```

- `rules = { rooms, placement, catalog, why, labour }`, loaded from `rules/*.yaml` and `catalog/*.yaml`.
- Every suggested object has `origin: 'rule:<id>'`; a user edit sets `pinned: true` and survives a new run.
- `suggestRoom(project, roomId, rules)` does the same for one room; nothing outside it changes.
- A suggestion the user deletes is remembered in `floor.removed` (`core/removed.js`) and not made again until the user asks for it.
- A room without a type gets no suggestions: the type is asked before a run, never guessed.
- Checks never change the project; they return messages with a rule id and a source.
- Outputs get a translation function `t` injected; they never touch the DOM.

## Data

- `rules/room_types.yaml`: per room type what it needs (counts, lighting, data, special points).
- `rules/placement.yaml`: heights, distances, bathroom zones, circuit limits, voltage drop, simultaneity.
- `catalog/materials_se.yaml`: items with packs and prices per store, each with a source and a date; unverified
  values carry `verify: true`.

## Project format

Described in `core/model.js`. Every way in (file, link, autosave, undo) goes through `normalise`, which cleans the document
(`sanitize.js`) and fills missing fields. A plan from a link is saved only after the first edit, so it does not replace the
reader's own plan.

Personal data (`details`: address, property designation, client, who drew it, installer) is printed on the protocol, the notification, the title
blocks and the DXF. `forLink` in `core/model.js` leaves it and who measured (`measurements.by`) out of share links; a saved
file holds it.

Measured values (`measurements.list`): one record per group, RCD, the supply and the visual inspection, with the key of the
row and a fingerprint of what was measured: the places and types of the points, their switches, cable, breaker, kind of
RCD and the place of the panel (no ids, those change with every suggestion run). The row with the same fingerprint gets the values,
whatever its number or name. A row with only the same key has changed: its values show as *measure again* and never count.
Values without a row are kept apart until the user deletes them. The limits stand in `rules/placement.yaml` under `measurements`.

## The interface

- The bar has what is used all the time; the rest stands in the menu (`#menu`) or under *Print and export* (`#out`). Up to 900 px the buttons
  with `.wide` give way to their doubles in the menu (`data-for` presses the real one).
- On a phone the panel lies under the drawing in three sizes (`data-side` low, mid, high); a drawing that fitted fits again.
- Checks: errors and warnings stand open, what is only good to know is folded into one line.
- What removes something is done at once, with *Undo* in the message (`toast(…, true)`). Icons: `ui/common/icons.js`, one style.
- Placing: a tool can be clicked or dragged onto the plan, and a ghost shows where it would come. What is selected has a bar with duplicate (Ctrl/⌘ + D), rotate and delete;
  furniture and ceiling points line up with each other and with the room (Ctrl/⌘: free).
- The drawing follows what design programs do. In *Floor plan* and *Points* a drag beside objects draws a box to select; Space, the middle or right
  button and one finger move the view, two fingers zoom. Alt + drag copies, Shift keeps a drag straight, Esc puts a drag back (`Store.cancelGesture`,
  no undo step), a typed number is a length. A combination with Ctrl/⌘ that the app does not know is left to the browser.
- With a finger, what a tap places waits until the finger is lifted (`Canvas.tap`), so that a pinch never places anything.
- `picks()` in `canvas.js` says what can be picked: the kinds of the mode, minus hidden and locked layers. Every new way to select goes through it.
- Right mouse button, long press or the menu key: `selection.js` fills the menu, `popmenu.js` shows it. Ctrl/⌘ + K: `finder.js` searches
  `App.commands()`; a new tool or action gets a line there.
- In the route drawing of all groups the way to the consumer unit (the *home run*) is an arrow with the group number (`output/homeruns.js`), on
  screen and on paper. In full: a group on its own, a run that somebody drew, a short one, and everything in the DXF file. Lengths and lists do not change.
- Conduits between the same two places are one line with a stroke and their number (`output/bundles.js`); a group shown alone, a line that
  somebody drew and the home runs are left out of it. The lists and lengths still count every conduit.
- A curved wall is a chain of short straight walls with one `arc` id (`ui/curve.js`), so wiring, elevations and exports need not know about
  curves. Bending, bending again and making straight work on the whole chain; openings, rooms, points and joining walls follow.
- `output/solid.js` holds the house in three dimensions (walls around their openings, boxes of points and furniture, conduits as lines). The 3D
  view (`output/scene.js` makes the triangles, `ui/view3d.js` draws them with WebGL) and the IFC4 file (`output/ifc.js`) both use it. Heights of
  furniture and of conduits in the ceiling are an indication. There is no DWG export: the format is closed; CAD programs open the DXF file.
- Light per room (`analysis/light.js`): an average by the lumen method from the `lumens` of the lamps, as guidance only.
- Notes and photos belong to an object (`note`, `photos`), remarks to the project (`comments`, `core/comments.js`). Remarks have an id and the
  time of their last change, so those from another copy (a link or a file) come back once and the newest wins. Photos are scaled down
  in the browser and stay out of share links; notes and remarks travel with them. When the browser's storage is full, pictures and photos
  are left out of it and the app says so.
- How somebody works (layers and locks per mode, snap, scrolling, width of the panel, what was placed last) is kept in the browser by `prefs.js`,
  never in the project.

## Shared with the other two apps

The kitchen garden planner, the electrical planner and the building app look and work the same. `app/js/ui/common/` is byte for byte the
same in all three: `icons.js` (one set of line icons), `shell.js` (menus, the message with *Undo*, a file to download) and `onplan.js`
(guides, free space, the bar at what is selected, a tool dragged onto the plan). They know nothing of one app. To change one: change it
here, run `npm run common -- --give` with the three repositories beside each other, and test all three. `npm run common` compares the files
with `tools/common.json`; a test does the same, so that a change in one app only does not go unseen.
Of the Nextcloud apps `nextcloud/lib/Direct/`, `DirectController.php` (opening from the phone app) and `nextcloud/js/files.js` are shared too; there
only the PHP namespace differs. What an app calls itself, its files and its folder stand in `nextcloud/lib/AppInfo/Application.php`.

## Nextcloud

The same app runs inside Nextcloud ([nextcloud.md](nextcloud.md)): there every plan is a file. `ui/host.js` tells where it runs; names in
the browser's storage go through its `key` and addresses of data files through its `dataUrl`. `Store` then has a `Shelf` (`ui/shelf.js`), a
place for every plan, instead of the one plan of the public site.

## Tools

| Script | What it checks |
|---|---|
| `npm test` | worked examples of the electrical rules, cleaning of untrusted projects, storage and share links, the report |
| `npm run check` | 300 generated houses with random settings plus the example: no exceptions, no rule errors with default settings, every point in a group, only catalogue items, pinned edits kept, stable re-runs; then the layers |
| `npm run prices` | the catalogue against today's prices at Bauhaus and Byggmax ([prices.md](prices.md)); by hand, not in CI |
| `npm run snapshot` | summaries of the example and six houses against `tools/snapshots/` (`-- --update` to accept a change) |
| `npm run detect` | generated houses drawn as images in varied styles; the detection must find the rooms back |
| `npm run example` | re-imports `docs/img/example-floorplan.png`, a broker plan without dimensions; the scale follows from the doors, 0.9 m wide (`-- --write` updates `app/examples/example.json`) |
| `npm run i18n` | every UI text has a Swedish and a Dutch translation (`-- -v` lists unused ones) |
| `npm run ui` | Playwright (`test/ui/`): the core tasks on a desktop and a phone, every screen in three languages and dark mode; fails on console errors, calls to other sites, serious axe findings and sideways overflow. The report with a trace goes to `tools/out/` |
| `npm run preload` | the `modulepreload` links in `app/index.html`, one for every module `main.js` needs, so the browser fetches them at once; run it after adding, removing or renaming a module (`npm run check` fails when they are out of date) |
| `npm run pages` | the landing page, a page per room and per subject of `tools/pages-texts.mjs` in English, Dutch and Swedish, and `sitemap.xml`: plain HTML, because the app shows search engines nothing. The drawings, points and groups are the app's own suggestions for the home in `tools/pages-home.mjs`; never edited by hand. A slug that is live stays. `google*.html` proves to Google Search Console who owns the site |
| `npm run nextcloud`, `npm run ui:nextcloud` | packs the Nextcloud app; tries it in a real Nextcloud |
| `npm run vendor` | copies js-yaml to `app/vendor/` |

## Not built

Direct PDF export (the browser prints to PDF), KNX, and type checking of the JSDoc comments.
