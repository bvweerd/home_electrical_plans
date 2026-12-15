# Task-based UX test (2026-12-15)

A scripted test with personas. Each persona gets tasks that fit its goal. The script only uses what a user
can see: button texts, labels, tabs and clicks in the drawing. It never calls the app's internals. Every step is
screenshotted, and the screenshots were judged with that persona's question in mind. These are not real users, so
the test does not measure understanding or how long people hesitate. It does find steps that fail or that are hard
to find.

## Personas

| | Who | Device, language | Goal |
|---|---|---|---|
| **P1 Karin** | Homeowner renovating a 1970s villa, not technical | Laptop 1366×768, Swedish | From the broker's floor plan to a cost estimate and a plan to show the electrician |
| **P2 Johan** | Registered installer (*behörig elinstallatör*) | Desktop 1920×1080, Swedish | Check the suggestion fast, adjust groups and the consumer unit, get documents (gruppförteckning, egenkontroll, DXF) |
| **P3 Sanne** | Dutch expat doing the preparation (*tomrör*, boxes) herself | iPad portrait, touch, Dutch | Open the link from her partner, tick off progress on site, see what goes on a wall |

## Tasks

- **P1:** import the image → Suggest → add an outlet in the dining room → remove a point → find out what it costs → report and share link.
- **P2:** start from a template with 2 floors → Suggest → read the checks → open group 2 and change it → the consumer unit → CSV, report, DXF.
- **P3:** open the shared link → Site mode → tick off a box → the Dutch shopping list → the wall view of one room → zoom.

## Findings and what was done

| # | Severity | Persona | Finding | Status |
|---|---|---|---|---|
| 1 | Critical | P2 | **"Start from a template" did nothing.** The start dialog closes, and its close event arrived after the template dialog opened, which cancelled the template dialog. The template could never be created from the start dialog. | Fixed: only a close that leaves the dialog closed ends it |
| 2 | High | P1 | Clicking an outlet into the middle of a room (more than 0.6 m from a wall) failed with "Wall points go on a wall face inside a room". | Fixed: inside a room the nearest wall face of that room is used at any distance |
| 3 | High | P1 | After an import the view fitted the whole image, margins included. The house took half the drawing and the symbols were tiny. | Fixed: fit to the drawn plan; the image only when there are no walls yet |
| 4 | High | P1 | "What does it cost?" The total sat at about 70 % of a long table; the labour estimate was at the very bottom. | Fixed: two cost cards on top (material at the cheapest store per item; electrician after ROT, and with the preparation done yourself) |
| 5 | Medium | P1 | In Swedish the shopping list showed the English item name next to the Swedish one. | Fixed: in Swedish only the Swedish name. Dutch and English keep both columns |
| 6 | Medium | P2 | Labels in dialogs were not linked to their fields: a click on a label does nothing, and screen readers do not read the label. | Fixed for all dialogs |
| 7 | Medium | P3 | On site the wall views are what you need, but in Site mode rooms could not be selected (only through Plan mode). | Fixed: tap a room in Site mode; the hint says so |
| 8 | Low | P1 | The first Suggest says "your own and changed objects were kept" when there are none yet. | Fixed: a first run says how many points and groups were suggested |
| 9 | Low | P2, P3 | File names and the wall-view title use the stored names ("House", "Ground floor") in English, while the screen shows the translated names. | Fixed: file names, report and wall-view titles use the translated default names |
| 10 | Low | P1 | Labels of checks in the report ("info") are not translated. | No change: *info* is the word in Swedish and Dutch as well |
| 11 | Low | P3 | On an iPad the drawing is fitted with a lot of empty space above and below; symbols are small to tap (the tap radius is already 26 px). | Fixed: in portrait the drawing is 55–60 % of the height, so the side panel shows below it |
| 12 | Low | P1 | The *Copy link* gives no feedback when the browser refuses the clipboard (only a prompt with the link). | Fixed: a dialog with the link selected, ready to copy |

## What went well

- Import of the broker's image worked in one go: walls, doors, windows, 7 rooms, 6 names read.
- Johan finds everything he needs in the report: gruppförteckning, panel layout, single-line diagram, cable list,
  föranmälan, egenkontroll, notes for other trades.
- Sanne's shared link opened in Dutch without the background image (as announced), and Site mode explains
  the three steps.
- No console errors in any of the three sessions.

## Retest

After the fixes the failing steps were run again: template with 2 floors (ground and upper floor created), outlet
in the middle of the dining room (66 → 67 points), cost cards and Swedish-only names, room tap in Site mode
opens the wall elevations on an iPad.

After the second round the five small items were retested the same way: the first-run message, the file names
and report headings in Swedish, the link dialog with the clipboard refused, and the portrait layout on an iPad.
Note: headless Chromium reports a download whose name has å/ä/ö as "download"; desktop browsers keep the name.
