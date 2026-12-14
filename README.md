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
- a checklist for the registered electrician (*elinstallationsföretag*).

> **Status:** planning phase. Nothing is implemented yet; this repository holds the plan, the research on Swedish
> standards and the starting catalogue.

> **Legal note:** in Sweden, fixed electrical installation work must be done by a registered electrical
> installation company (Elsäkerhetslagen 2016:732). This app is a *planning* tool: it helps you prepare a plan, a
> material list and your own preparatory work (empty conduit, boxes) to discuss with your electrician. It does not
> replace their design or their inspection. See [docs/swedish-standards.md](docs/swedish-standards.md#1-who-may-do-what).

## Documentation

- [CLAUDE.md](CLAUDE.md): working agreements for this repo
- [docs/plan.md](docs/plan.md): what the app does, architecture, data model, phases
- [docs/swedish-standards.md](docs/swedish-standards.md): summary of the Swedish rules and standards, with sources
- [docs/suggestion-rules.md](docs/suggestion-rules.md): the default rules the suggestion engine uses
- [docs/example-floorplan.md](docs/example-floorplan.md): a worked example on a real floor plan
- [docs/glossary.md](docs/glossary.md): English, Swedish and Dutch terms
- [catalog/](catalog/): starting catalogue of materials with Swedish store prices (indicative)
- [rules/](rules/): room types, placement heights and circuit defaults used by the suggestion engine

## Running locally (once the app exists)

```bash
python3 -m http.server 8000     # in the repo root, then open http://localhost:8000/app/
```
