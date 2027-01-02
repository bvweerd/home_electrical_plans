// Plans as files in Nextcloud, through WebDAV. Every write says which version it replaces (If-Match), so the server
// refuses it when somebody else saved in the meantime. Files are found by the end of their name, wherever they are.
// This file is the same in every app (npm run common).
const PROPS = '<oc:fileid/><d:getetag/><d:getlastmodified/><oc:permissions/><oc:owner-id/><oc:owner-display-name/>';
/** The text of a header in which a server put UTF-8: a browser gives its bytes. @param {string} s */
const inUtf8 = (s) => new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)));
const xml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const folderOf = (path) => path.slice(0, path.lastIndexOf('/'));
export const nameOf = (path) => decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
/** A file name without the characters that Nextcloud or Windows refuse, at most 120 characters and 250 bytes (a disk takes 255). @param {string} name @param {string} ext */
export const fileName = (name, ext) => {
  const cs = [...String(name ?? '').replace(/[\\/:*?"<>|\p{Cc}]+/gu, '-').replace(/^[\s.]+|[\s.]+$/g, '')].slice(0, 120), size = (x) => new TextEncoder().encode(x).length;
  while (size(cs.join('') + ext) > 250) cs.pop();
  return `${cs.join('') || 'Plan'}${ext}`;
};

/** No answer, or half of one: an error with status 0. @template T @param {Promise<T>} p @returns {Promise<T>} */
export const answered = (p) => p.catch((e) => { throw Object.assign(new Error('network', { cause: e }), { status: 0 }); });

/** @typedef {{ id: string, path: string, rev: string, time: number, writable: boolean, owner: string | null }} Meta */

export class Cloud {
  /** @param {{ uid: string, dav: string, direct?: string }} host @param {{ ext: string, folder: string, photos?: string }} o the end of the file names, the folder for new files, and the one beside a plan for its pictures */
  constructor(host, { ext, folder, photos = '' }) { this.host = host; this.ext = ext; this.home = folder; this.photos = photos; this.root = `${host.dav}/files/${encodeURIComponent(host.uid)}`; }

  /**
   * One request; `fine`: answers that are no error. The page around this one keeps the token of the session fresh.
   * @param {string} method @param {string} path @param {{ headers?: Record<string, string>, body?: any, fine?: number[] }} [o]
   */
  async call(method, path, { headers = {}, body, fine = [] } = {}) {
    const requesttoken = window.parent.document.head.dataset.requesttoken ?? '';
    const r = await answered(fetch(path, { method, body, headers: { requesttoken, 'X-Requested-With': 'XMLHttpRequest', ...headers }, cache: 'no-store', signal: AbortSignal.timeout(60000) }));
    // somebody else logged in, in another tab: of their files “not found” would mean nothing
    const who = this.host.direct ? null : r.headers.get('X-User-Id');
    if (who != null && who !== this.host.uid && inUtf8(who) !== this.host.uid) throw Object.assign(new Error('401'), { status: 401 });
    if (!r.ok && !fine.includes(r.status)) throw Object.assign(new Error(String(r.status)), { status: r.status });
    return r;
  }

  /** The files of an answer of WebDAV. @param {string} text @returns {Meta[]} */
  parse(text) {
    const doc = new DOMParser().parseFromString(text, 'text/xml'), out = [];
    for (const r of doc.getElementsByTagNameNS('DAV:', 'response')) {
      const get = (n) => r.getElementsByTagNameNS('*', n)[0]?.textContent ?? '';
      if (get('fileid')) out.push({ id: get('fileid'), path: new URL(get('href'), location.origin).pathname, rev: get('getetag'), time: Date.parse(get('getlastmodified')) || 0, writable: get('permissions').includes('W'), owner: get('owner-id') === this.host.uid ? null : get('owner-display-name') });
    }
    return out;
  }

  /** All plans of this user, also those that others share, the latest first. */
  async list() {
    const body = `<?xml version="1.0"?><d:searchrequest xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:basicsearch><d:select><d:prop>${PROPS}</d:prop></d:select><d:from><d:scope><d:href>/files/${xml(encodeURIComponent(this.host.uid))}</d:href><d:depth>infinity</d:depth></d:scope></d:from><d:where><d:like><d:prop><d:displayname/></d:prop><d:literal>%${xml(this.ext)}</d:literal></d:like></d:where><d:orderby/></d:basicsearch></d:searchrequest>`;
    const r = await this.call('SEARCH', `${this.host.dav}/`, { body, headers: { 'Content-Type': 'text/xml' } });
    return this.parse(await answered(r.text())).filter((f) => f.path.endsWith(this.ext)).sort((a, b) => b.time - a.time);
  }

  /** What there is at a path, or null. @param {string} path */
  async meta(path) {
    const body = `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop>${PROPS}</d:prop></d:propfind>`;
    const r = await this.call('PROPFIND', path, { body, headers: { Depth: '0', 'Content-Type': 'text/xml' }, fine: [404] });
    return r.status === 404 ? null : this.parse(await answered(r.text()))[0] ?? null;
  }

  /** The file of a link, also after it was renamed or moved; null when it is gone. @param {{ id: string, path: string }} link */
  async find({ id, path }) {
    const m = await this.meta(path);
    return m?.id === id ? m : (await this.list()).find((f) => f.id === id) ?? null;
  }

  async read(path) {
    const r = await this.call('GET', path);
    const text = await answered(r.text());
    let project = null;
    try { project = JSON.parse(text); } catch { /* damaged: `clean` of the app refuses it */ }
    return { rev: r.headers.get('OC-ETag') ?? r.headers.get('ETag'), project };
  }

  /** Replace version `rev`; null when the file is another one by now, or gone. @returns {Promise<string | null>} the new version */
  async write(path, project, rev) {
    const r = await this.call('PUT', path, { body: JSON.stringify(project), headers: { 'If-Match': rev, 'Content-Type': 'application/json' }, fine: [404, 409, 412] });
    return !r.ok ? null : r.headers.get('OC-ETag') ?? r.headers.get('ETag');
  }

  /** To the trash bin of Files, when it still is version `rev`. @param {string} path @param {string} rev @returns {Promise<boolean>} false: somebody changed it */
  async remove(path, rev) { return (await this.call('DELETE', path, { headers: { 'If-Match': rev }, fine: [404, 412] })).status !== 412; }

  /** Try "name.ext", "name (2).ext" … until one is free. @param {string} folder @param {string} name @param {(path: string) => Promise<boolean>} attempt */
  async free(folder, name, attempt) {
    for (let n = 1; n < 100; n++) {
      const path = `${folder}/${encodeURIComponent(n === 1 ? name : `${name.slice(0, -this.ext.length)} (${n})${this.ext}`)}`;
      if (await attempt(path)) return path;
    }
    throw new Error('name');
  }

  /** Make a folder, or find it there. @param {string} path */
  async folder(path) { await this.call('MKCOL', path, { fine: [405] }); return path; } // 405: it is already there

  /**
   * A new file; an existing one is never replaced. @param {string} name @param {any} project
   * @param {(path: string) => Promise<boolean>} [mine] is the file with that name this very plan (the answer of an earlier try got lost)? @returns {Promise<Meta | null>}
   */
  async create(name, project, mine = async () => false) {
    const folder = await this.folder(`${this.root}/${encodeURIComponent(this.home)}`);
    const path = await this.free(folder, name, async (p) => (await this.call('PUT', p, { body: JSON.stringify(project), headers: { 'If-None-Match': '*', 'Content-Type': 'application/json' }, fine: [412] })).status !== 412 || await mine(p));
    return this.meta(path);
  }

  async rename(path, name) {
    return this.free(folderOf(path), name, async (p) => decodeURIComponent(p) === decodeURIComponent(path) || (await this.call('MOVE', path, { headers: { Destination: location.origin + p, Overwrite: 'F' }, fine: [412] })).status !== 412);
  }

  /** The address of a picture beside a plan. @param {string} path @param {string} id */
  photo(path, id) { return `${folderOf(path)}/${this.photos}/${encodeURIComponent(id)}.jpg`; }
  /** @param {string} path of the plan @param {string} id @param {string} src data:image/jpeg;base64,… */
  async putPhoto(path, id, src) {
    await this.folder(`${folderOf(path)}/${this.photos}`);
    const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    await this.call('PUT', this.photo(path, id), { body: bytes, headers: { 'If-None-Match': '*', 'Content-Type': 'image/jpeg' }, fine: [412] });
  }
  /** @param {string} path of the plan @param {string} id @returns {Promise<string | null>} */
  async getPhoto(path, id) {
    const r = await this.call('GET', this.photo(path, id), { fine: [404] });
    if (r.status === 404) return null;
    const blob = new Blob([await answered(r.arrayBuffer())], { type: 'image/jpeg' });
    return new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => no(f.error); f.readAsDataURL(blob); });
  }
}
