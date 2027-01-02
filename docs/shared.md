# What the four apps have in common

The kitchen garden planner, the electrical planner, the timber frame designer and Buildplans are made the same way. This file is the same in
every app (`npm run common`); what only one app needs is in its `CLAUDE.md` and `docs/architecture.md`.

## Working agreements

- **Language**: code, comments, docs, tests and commits in English. In the interface the English text is the key, with Dutch and Swedish
  translations; a new text gets both at once. Swedish has the code `sv`; the button and `?lang=se` say SE.
- **Technology**: plain ES modules on GitHub Pages, no build step, no framework. What calculates runs without the DOM, in layers with one direction.
  The content security policy allows no inline scripts, and other hosts only by name.
- **Data of the user**: a plan is one JSON document. Nothing leaves the browser unless the user asks. Old files and links keep opening, what
  comes from outside is cleaned first, and an edit of the user is never overwritten or lost without a word.
- **The user decides**: a suggestion can be changed, a check warns and never repairs in silence, and what is not checked is said.
- **Code review of every change** before it is merged, by somebody who did not write it: the whole diff, looking for lost data, old files,
  wrong texts and broken safety rules. Green tests are not a review. `main` is the live site: only through a pull request with green checks.

## The same commands

| | |
|---|---|
| `npm run check` | layers and the domain: every example or design without errors |
| `npm run types` | types in JSDoc, without the interface in two of them |
| `npm run lint` | names that do not exist or are there twice, and what nobody uses, in every file (`eslint.config.mjs`); nothing about form |
| `npm run layers` | which module may import what, no cycles, no module that became too large |
| `npm run i18n` (Buildplans also: `translation`) | every text in Dutch and Swedish |
| `npm run ui` (Buildplans also: `uitest`; the timber frame designer: `ui:panel`) | the tasks of a person in a real browser |
| `npm run offline` | after every change of the site, as the last step: `sw.js`, and the preload links where `tools/preload.mjs` makes them |
| `npm run pages` | the pages for search engines |
| `npm run nextcloud` · `npm run ui:nextcloud` (Buildplans also: `nextcloudtest`) | packs the Nextcloud app in `dist/` · tries it in a real Nextcloud |
| `npm run common` | compares the shared files with `tools/common.json` |

Unit tests run with `npm test`; the timber frame designer has them in `npm run check`.

Before every commit git runs `.githooks/pre-commit`: lint of the files in it and `npm run offline -- --check`, a few seconds. `npm install` switches
it on.

## Shared files

`npm run common` lists them by name: the modules in `ui/common/` (Buildplans: `app/common/`), the Nextcloud parts in PHP, and the tools. They are equal
but for the names of the app, and know nothing of one app: what differs is in `tools/app.mjs` and `nextcloud/lib/AppInfo/Application.php`. To change one:
change it in moestuin_planner, run `npm run common -- --give` there with the four repositories beside each other, run `npm run offline`
in each, and test all four. A test fails in an app where such a file is different. Buildplans has its own icons, layers check and
preload links.

- `ar.js`, `align.js` (not in home_electrical_plans, which has no three.js): a model put down through the camera of a phone. `arstage.js` makes a model in mm
  ready for it; the garden has its own scene, so for that file run `--give` in timber_frame_construction.
- `install.js`: “Install as an app” in the menu of every app, with the way to do it where the browser does not offer it itself.
- `host.js` tells where the app runs, `i18n.js` translates, `share.js` packs a plan in a link, `shell.js` has menus, messages and downloads.
- `cloud.js` (requests), `cloudsync.js` (which plan is which file, and one save that never overwrites) and `cloudmenu.js` (the button and the
  questions) keep every plan as a file in Nextcloud. When two people changed the same plan, the user chooses, and both stay.
- `nextcloud/lib/Direct/` and `direct.js` open a plan in the Nextcloud app of a phone.

## The same on every screen

- **The menu ☰ at the top right** has what is not needed every time: open and save a file, install as an app, the language. The same thing has the same name in
  every app: *Open a file*, *Save as a file*, *Copy link*, *Install as an app*. In Buildplans a file holds all projects, so there the first two stand under *Projects*.
- **A phone shows one thing at a time.** The drawing or the model never stays over the settings or the lists: a bar at the bottom (the timber frame designer,
  Buildplans, the garden) or the arrows of the panel (the electrical planner) give those the whole screen. Only for something that is picked
  its settings are a sheet under the drawing. The check and the price stay in view.
- **Augmented reality is a button with words on the 3D view**, also on a device that cannot do it: there it says which can. Not in Nextcloud, where the page is in a frame.
- **Nothing important in a row that has to be pushed aside**, and no text for developers (names of files, kinds of files without a word about them).

## Without internet

After the first visit an app works without internet, and a phone can install it. `offline.js` registers `sw.js`, made from
`tools/worker.js` and the hash of every file. A new version is fetched as a whole and used at the next load, so a page never has files of two
versions. What is too much to fetch for everybody is kept when it is used (`offline.later` in `tools/app.mjs`). Not inside Nextcloud, and on localhost only
with `?offline=1`. Plans are not in this cache. Forgotten `npm run offline`: a check fails, and the worker sees it on the site by itself and lets go.
To switch it off for everybody: copy `tools/sw-off.js` over `sw.js` and deploy; deleting `sw.js` does not work.
