// The app inside the Nextcloud app of a phone. That shows a page without a session, so there is no WebDAV: the page has a key in
// its address, and nextcloud/lib/Controller/DirectController.php gives the plans in the folder of the opened file.
// This file is the same in all three apps (npm run common).

/**
 * The files of ui/cloud.js through that key. Reading, writing and looking are the same requests as with WebDAV.
 * @template {new (...a: any[]) => any} C @param {C} Cloud @param {any} host @returns {C}
 */
export const withKey = (Cloud, host) => (!host?.direct ? Cloud : /** @type {any} */ (class extends Cloud {
  about(x) { return { ...x, path: `${host.direct}/files/${x.id}/${encodeURIComponent(x.name)}` }; }
  json(method, path, body) { return this.call(method, path, body == null ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }).then((r) => r.json()); }
  async list() { return (await this.json('GET', `${host.direct}/files`)).map((x) => this.about(x)).sort((a, b) => b.time - a.time); }
  async meta(path) { const r = await this.call('GET', `${path}?about=1`, { fine: [404] }); return r.status === 404 ? null : this.about(await r.json()); }
  async create(name, project) { return this.about(await this.json('POST', `${host.direct}/files?called=${encodeURIComponent(name)}`, project)); }
  async rename(path, name) { return this.about(await this.json('POST', `${path}?called=${encodeURIComponent(name)}`)).path; }
  photo(path, id) { return `${host.direct}/photos/${encodeURIComponent(id)}.jpg`; }
  async folder(path) { return path; } // the server makes it
}));

/** Tell the app of the phone that the page is there, and say so where that app can do nothing with a file or a print. @param {any} host @param {() => void} cannot */
export function inPhone(host, cannot) {
  if (!host?.direct) return;
  const w = /** @type {any} */ (window);
  w.open = () => null; // then the app offers a download instead
  w.print = cannot;
  document.addEventListener('click', (e) => { if (/** @type {HTMLElement} */ (e.target).closest?.('a[download]')) { e.preventDefault(); cannot(); } }, true);
  w.DirectEditingMobileInterface?.loaded?.();
  w.webkit?.messageHandlers?.DirectEditingMobileInterface?.postMessage('loaded');
}
