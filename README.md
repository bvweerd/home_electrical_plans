# Home Electrical Plans

A browser app for planning the electrical installation of a house **the Swedish way**. You upload a floor plan
(an image or PDF, with or without dimensions) or draw one yourself. The app then suggests where everything goes:
outlets, switches, ceiling points, window outlets (*fönsteruttag*), the consumer unit (*elcentral*), conduit runs
(*VP-rör* or *förtrådat rör*), Ethernet, outbuildings, EV chargers and sub-panels. You can change every suggestion.
From the result it produces:

- a set of numbered A3 drawings at a true scale (installation drawing with dimensions and mounting heights, conduit routes,
  wall elevations, single-line diagram with the consumer unit), with a title block, a scale bar and symbols based on
  IEC/SS-EN 60617,
- a group schedule (*gruppförteckning*) and a single-line diagram of the consumer unit,
- cable and conduit lengths per run,
- a shopping list (BOM) priced at Swedish DIY stores (Bauhaus, Byggmax, Hornbach, Jula, Kjell),
- a checklist for the registered electrician (*elinstallationsföretag*): cable capacity with grouping, loop
  impedance (Zs) and short-circuit current per group, box entries, main protective bonding, TT earth electrode,
- an inspection and test protocol (*egenkontroll*) to print or to fill in (measured values are checked against
  limits), the data for the grid notification (*föranmälan*), revisions and an as-built status on the drawings,
- an order list with E-numbers for an electrical wholesaler and a labour estimate (with ROT), and per consumer unit
  a device list in rail order to enter in a manufacturer's configurator (Hager Ready, Schneider eDesign, ABB),
- for the site: wall elevations of wet rooms and kitchens, notes on penetrations and airtight boxes for the other
  trades, a site mode to tick off progress per point (also on a phone), DXF export of a floor, IFC export of the house, a 3D view, notes with photos and remarks of others,
- renovation: points and panels marked existing (kept) or to be removed.

The editor works the way a drafter does, in three modes (keys 1, 2, 3): **Floor plan** (draw and drag walls,
corners, doors and windows; rooms and wall points follow), **Points** (place and move outlets, lights, switches and
panels; link switches to lights) and **Routes** (click a point or a route to see its group, lengths and cables).
Rulers, a grid and a scale bar show the size; a selected wall or door shows its dimensions.

**Open the app:** <https://bvweerd.github.io/home_electrical_plans/app/> (runs in your browser; your project stays
in your browser unless you save or share it; a share link leaves out the address and the names).

> **Legal note:** in Sweden, fixed electrical installation work must be done by a registered electrical installation
> company (Elsäkerhetslagen 2016:732). This is a *planning* tool: a basis to discuss with your electrician, not a
> replacement for their design or inspection. The app lists what it does not check. Values marked `verify: true` have not
> been checked against the paid standards, and prices are indicative.

## Documentation

- [docs/architecture.md](docs/architecture.md): layers, data flow, project format and test tools
- [docs/swedish-standards.md](docs/swedish-standards.md): the Swedish rules and standards, with sources and confidence
- [docs/suggestion-rules.md](docs/suggestion-rules.md): the defaults of the suggestion engine
- [docs/glossary.md](docs/glossary.md): English, Swedish and Dutch terms
- [docs/nextcloud.md](docs/nextcloud.md): the app in your own Nextcloud, with every plan as a file
- [CLAUDE.md](CLAUDE.md): working agreements

## Development

No build step. Serve the repo root and open <http://localhost:8000/app/>:

```bash
python3 -m http.server 8000
```

Checks (Node 22 or later; the UI test also needs `npx playwright install chromium`):

```bash
npm ci
npm test && npm run check && npm run types && npm run snapshot && npm run i18n && npm run detect && npm run ui
npm run pages           # the pages for search engines in three languages (index.html, en/, nl/, sv/, sitemap.xml)
npm run nextcloud       # packs the Nextcloud app; npm run ui:nextcloud tests it in a real Nextcloud (needs PHP 8.3)
```

## License

All rights reserved; see [LICENSE](LICENSE).
