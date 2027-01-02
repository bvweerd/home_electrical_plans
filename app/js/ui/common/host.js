// Where the app runs. On its own site host is null; in Nextcloud the page brings a <meta name="nextcloud"> with
// { uid, dav, data, web, files, show, share, lang } (nextcloud/lib/Service/Frame.php, docs/nextcloud.md) and what the app itself adds
// there; file: the one to open; direct: inside the app of a phone (direct.js).
// This file is the same in every app (npm run common).
const meta = /** @type {HTMLMetaElement | null} */ (globalThis.document?.querySelector('meta[name=nextcloud]') ?? null);
/** @type {{ uid: string, dav: string, data: string, web: string, files: string, show: string, share: string, lang: string, file?: string, direct?: string, jobs?: string } | null} */
export const host = meta ? JSON.parse(meta.content) : null;

/** The name of something kept in the browser; in Nextcloud per user, because all users share one address. @param {string} name */
export const key = (name) => (host ? `${host.uid}/${name}` : name);

/**
 * The address of a data file, from the root of the repository ('rules/x.yaml'). Not every web server hands out the
 * .yaml and .json files of a Nextcloud app, so there they come through its controller. @param {string} file
 */
export const dataUrl = (file) => (host ? host.data + file : new URL(`../../../../${file}`, import.meta.url).href);
