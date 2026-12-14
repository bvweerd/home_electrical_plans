# Working agreements

A browser app that plans Swedish home electrical installations: floor plan in → suggested points, circuits,
conduit runs, consumer unit and Ethernet out → drawings, group schedule and a priced shopping list. See README.md
and `docs/`: `plan.md` (architecture, phases), `swedish-standards.md` (rules and sources),
`suggestion-rules.md` (defaults of the engine).

## Language

- Code, identifiers, comments, docs and commit messages: **English**.
- UI: English by default, Swedish and Dutch as translations (the English text is the key).
- Swedish trade terms stay Swedish where a buyer needs them to find the product in a store or to talk to an
  electrician (*förtrådat rör*, *apparatdosa*, *gruppförteckning*). Put the English term next to them once;
  see `docs/glossary.md`.

## Technology (same approach as bvweerd/Buildplans)

- Plain ES modules, **no build step, no framework**, hosted on GitHub Pages. Libraries via an import map.
- The whole pipeline (model → suggestions → checks → lists) runs **without the DOM**, so Node can check hundreds
  of generated plans in CI.
- Data lives in YAML in `catalog/` (materials, prices, sources) and `rules/` (placement and sizing defaults).
  Every price and every rule has a **source and a date**; unverified values are marked `verify: true`.
- A project is a JSON document: save, load and share it (URL or file). Never lose user edits.

## Rules for the domain

1. **Swedish practice first.** Defaults follow SS 436 40 00 (wiring rules), SS 437 01 02 (number and placement of
   outlets) and common Swedish practice. A rule that comes from practice rather than a standard says so.
2. **Every suggestion can be changed.** The engine proposes, the user decides. A user edit is *pinned* and is never
   overwritten by a new suggestion run.
3. **Never silently "fix" the user's choice.** If an edit breaks a rule (outlet in bathroom zone 1, missing RCD,
   overloaded circuit), show a warning with the rule and source; do not move things back.
4. **Only materials that can be bought.** The BOM uses catalogue items only; a missing item is an error, not a guess.
5. **The electrician decides.** Outputs are labelled as a planning basis. Do not claim compliance; say "checked
   against rule X" instead.

## Before every commit

`npm run check` (generated plans × random settings: no exceptions, no rule errors on the defaults; then the
layers), `npm run snapshot` (outputs unchanged unless intended). After changes to the import: `npm run detect` and
`npm run example`. After UI changes: `npm run i18n` and `npm run ui`. `npm run types` (JSDoc + `tsc`) is planned
but not set up yet. A deliberate change of output gets its own snapshot commit. Layers and tools:
`docs/architecture.md`.
