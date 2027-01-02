# Working agreements

A browser app that plans Swedish home electrical installations: floor plan → suggested points, groups, conduit runs and
consumer unit → drawings, group schedule and priced shopping list. Structure and tools: `docs/architecture.md`;
what holds for all four apps: `docs/shared.md`.

## Language

- Code, comments, docs, tests and commits: **English**. UI: English is the key, with Swedish and Dutch translations.
- Swedish trade terms stay Swedish where a buyer or electrician needs them (*förtrådat rör*, *gruppförteckning*), with the
  English term next to them once (`docs/glossary.md`).

## Technology

- Plain ES modules, **no build step, no framework**, on GitHub Pages: every merge to `main` goes live.
- The pipeline (model → suggestions → checks → lists) runs **without the DOM**; only `ui/` touches it.
- Every price and rule in `catalog/` and `rules/` has a **source and a date**; unverified values say `verify: true`.
- A project is one JSON document in the browser, a file or a share link. Never lose user edits; old files and links must
  keep opening. A new project field with a number, id or free text goes into the lists of `core/sanitize.js`.
- The content security policy in `app/index.html` allows no inline scripts and only pinned CDN paths.
- After a js-yaml update: `npm run vendor` (the app serves its own copy).

## Rules for the domain

1. **Swedish practice first.** Defaults follow SS 436 40 00, SS 437 01 02 and common Swedish practice. A rule from practice
   says so.
2. **Every suggestion can be changed.** A user edit is *pinned* and never overwritten by a new suggestion run.
3. **Never silently "fix" the user's choice.** If an edit breaks a rule, show a warning with the rule and source.
4. **Only materials that can be bought.** A bill-of-materials item missing from the catalogue is an error, not a guess.
5. **The electrician decides.** Outputs are a planning basis. Never claim compliance; say "checked against rule X".
6. **Take the safe side.** Never relax a value that cannot be verified. What the app does not check, it says
   (`NOT_CHECKED` in `analysis/checks.js`).

## Before every commit

`npm test && npm run check && npm run types && npm run lint && npm run snapshot && npm run i18n`; after import changes also `npm run detect` and
`npm run example`; after any change in `app/`, `rules/` or `catalog/` `npm run offline`, as the last step; after a change of
the suggestions, `rules/`, a drawing or its texts `npm run pages` (`check` fails without it); after UI changes `npm run ui`. A deliberate change of output: `npm run snapshot -- --update`, in its own
commit.
