# Home Electrical Plans

A browser app for planning the electrical installation of a house **the Swedish way**. You upload a floor plan
(an image or PDF, with or without dimensions) or draw one yourself. The app then suggests where everything goes:
outlets, switches, ceiling points, window outlets (*fönsteruttag*), the consumer unit (*elcentral*), conduit runs
(*VP-rör* or *förtrådat rör*), Ethernet, outbuildings, EV chargers and sub-panels. You can change every suggestion.
From the result it produces:

- an installation drawing with standard symbols (IEC/SS-EN 60617),
- a group schedule (*gruppförteckning*) and a single-line diagram of the consumer unit,
- cable and conduit lengths per run,
- a shopping list (BOM) priced at Swedish DIY stores (Bauhaus, Byggmax, Hornbach, Jula, Kjell),
- a checklist for the registered electrician (*elinstallationsföretag*): cable capacity with grouping, loop
  impedance (Zs) and short-circuit current per group, box entries, main protective bonding, TT earth electrode,
- an inspection and test protocol (*egenkontroll*), the data for the grid notification (*föranmälan*), revisions and
  an as-built status on the drawings,
- an order list with E-numbers for an electrical wholesaler and a labour estimate (with ROT), and per consumer unit
  a device list in rail order to enter in a manufacturer's configurator (Hager Ready, Schneider eDesign, ABB),
- for the site: wall elevations of wet rooms and kitchens, notes on penetrations and airtight boxes for the other
  trades, a site mode to tick off progress per point (also on a phone), and DXF export of a floor,
- renovation: points and panels marked existing (kept) or to be removed.

The editor works the way a drafter does, in three modes (keys 1, 2, 3): **Floor plan** (draw and drag walls,
corners, doors and windows; rooms and wall points follow), **Points** (place and move outlets, lights, switches and
panels; link switches to lights) and **Routes** (click a point or a route to see its group, lengths and cables).
Rulers, a grid and a scale bar show the size; a selected wall or door shows its dimensions.

**Open the app:** <https://bvweerd.github.io/home_electrical_plans/app/> (runs in your browser; your project stays
in your browser unless you save or share it).

> **Status:** all phases of [the plan](docs/plan.md#9-phases) are built. Prices are indicative and values marked
> `verify: true` still need checking against the paid standards.

> **Legal note:** in Sweden, fixed electrical installation work must be done by a registered electrical
> installation company (Elsäkerhetslagen 2016:732). This app is a *planning* tool: it helps you prepare a plan, a
> material list and your own preparatory work (empty conduit, boxes) to discuss with your electrician. It does not
> replace their design or their inspection. See [docs/swedish-standards.md](docs/swedish-standards.md#1-who-may-do-what).

## Documentation

- [CLAUDE.md](CLAUDE.md): working agreements for this repo
- [docs/plan.md](docs/plan.md): what the app does, data model, phases
- [docs/architecture.md](docs/architecture.md): layers, data flow and the test tools
- [docs/swedish-standards.md](docs/swedish-standards.md): summary of the Swedish rules and standards, with sources
- [docs/suggestion-rules.md](docs/suggestion-rules.md): the default rules the suggestion engine uses
- [docs/example-floorplan.md](docs/example-floorplan.md): a worked example on a real floor plan
- [docs/glossary.md](docs/glossary.md): English, Swedish and Dutch terms
- [catalog/](catalog/): starting catalogue of materials with Swedish store prices (indicative)
- [rules/](rules/): room types, placement heights and circuit defaults used by the suggestion engine

## Running locally

```bash
python3 -m http.server 8000
```

Run it in the repo root, then open <http://localhost:8000/app/>.

## Checks

```bash
npm install
```

```bash
npm run check && npm run snapshot && npm run detect && npm run i18n && npm run ui
```

See [docs/architecture.md](docs/architecture.md#tools) for what each one checks.

## License

All rights reserved; see [LICENSE](LICENSE).
