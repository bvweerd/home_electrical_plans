# Nextcloud

The app inside your own Nextcloud. Every plan is a file `<name>.elplan.json` in the folder *Electrical plans*, saved a few seconds after
each change. The example one starts with is no file until it is changed.

## Install

For Nextcloud 35 with PHP 8.3 or later, on a server where you may add apps.

On the server itself (over SSH):

```sh
curl -fsSL https://bvweerd.github.io/home_electrical_plans/site/nextcloud.sh | sudo bash
```

That is all: the script finds Nextcloud, also in Docker or Podman, puts the app in the folder for apps and switches it on. After that it is in
the menu of apps. For some people only: *Apps* → the app → *Limit to groups*; an update keeps that.

- **Update**: the same line again. The plans are in Files, not in the folder of the app. When something goes wrong the version you had comes back.
- **Not found**: give the folder with `occ`, `… | sudo bash -s -- /path/to/nextcloud`, or the container, `… | sudo bash -s -- --container <name>`.
- **Remove**: `occ app:remove home_electrical_plans`; the plans stay in Files.
- **By hand**: unpack [home_electrical_plans.tar.gz](https://github.com/bvweerd/home_electrical_plans/releases/download/nextcloud/home_electrical_plans.tar.gz) in the folder for apps as the
  user of the web server, and `occ app:enable home_electrical_plans`.
- Where you cannot run commands on the server (hosted Nextcloud, the snap) this does not work.

CI puts the package there after every change on main, once all tests are green (the release *nextcloud*). `npm run nextcloud` makes the same one in
`dist/`; `site/nextcloud.sh --package <file>` installs that. The app store is no option: it asks for an open licence.

An existing plan comes along with *Open a file* and a file saved on the public site.

## How it works

- **Files**: the app finds every `*.elplan.json`, wherever it is moved, also what others share. It follows a file by its number. The
  file takes the name of the plan, until it is renamed in Files.
- **Nothing is overwritten.** A write names the version it replaces (`If-Match`); the server refuses it when the file has changed.
  Then the user chooses: open the other one and keep mine beside it, or go on with mine as a new file.
- Every half minute it looks for a newer version, and takes it over when nothing was changed here.
- **Without a network** work goes on in the browser and is saved later. Logging out of Nextcloud empties the browser's storage, so
  wait for *Saved* first.
- **Pictures.** A floor plan as a picture is part of the plan and of the file. The browser has little room (about 5 MB for all of
  Nextcloud together); when it is full, the picture stays in the file only and comes back from there.
- **Older versions, trash and sharing** are those of Files.
- **Copy link** makes a link that holds the whole plan and opens on the public site, so the other needs no account.
- **Other sites**: only the import of a drawing fetches something, pdf.js and the text recognition from cdn.jsdelivr.net, as on the public
  site. The drawing itself does not leave the browser. A server without internet access is no problem; a browser without it imports
  no PDF and reads no room names.

## On a phone

In the Nextcloud app for Android (and iOS, where it offers this), under Files: **tap a plan** and it opens in this app, without logging in
again; the **+** button makes a new one. In Files on the web a click does the same.

- It uses *direct editing* of Nextcloud. The phone app reads once in a while what the server can open, so after installing it may take a new
  start of the phone app before it knows.
- Inside the phone app there is no saving of a file, no opening of one and no printing: the app says so. The browser of the phone does it all.
- The page works with a key instead of a login: for one person, only for these plans in the folder of the opened file, until twelve hours after
  the last use. The server keeps only a hash of it.
- The server knows the files by a type of their own. `occ files:scan` or an upload by another way can give a file the plain type of its
  ending; it is right again after the next save, and after an update of the app.
- Tested through the interface that the phone app uses, with a browser of the size of a phone; not in the phone app itself.

## Inside

`tools/nextcloud.mjs` puts `nextcloud/` (a page, a frame, the translations; no database), `app/`, `rules/` and `catalog/` together.
The app runs in a frame, for its styles; it talks to WebDAV with the session of the page around it: `ui/common/cloud.js` (the requests),
`ui/common/cloudsync.js` (what belongs to which file, and one safe save), `ui/common/cloudmenu.js` (the button, the questions). `ui/common/host.js` tells where the app
runs and gives the address of a data file: not every web server hands out the `.yaml` and `.json` files of an app, so there they come
through the controller. The folder `web/` has the version in its name, because browsers keep the files of apps for months. These
modules are the same in every app ([shared.md](shared.md)); `test/cloudsync.test.mjs` of home_electrical_plans tests the safe save.

For a new Nextcloud: raise `max-version` in `nextcloud/appinfo/info.xml` and `VERSION` in `tools/nextcloud-server.sh`, and run
`npm run ui:nextcloud`. That installs a real Nextcloud in `.cache/nextcloud` and tries saving, two devices, sharing, moving, deleting and
working without a network. A new version of pdf.js or Tesseract also goes into `LIBRARIES` of `nextcloud/lib/AppInfo/Application.php`.
CI runs it in two halves and keeps the installed Nextcloud (before the app is in it) until `tools/nextcloud-server.sh` changes.
