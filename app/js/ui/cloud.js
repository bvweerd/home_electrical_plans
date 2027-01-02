// Plans as files in Nextcloud, through WebDAV. Every write says which version it replaces (If-Match), so the server
// refuses it when somebody else saved in the meantime. Files are found by the end of their name, wherever they are.
// host.js, cloud.js, cloudsync.js and cloudmenu.js are the same in home_electrical_plans and timber_frame_construction.
const PROPS = '<oc:fileid/><d:getetag/><d:getlastmodified/><oc:permissions/><oc:owner-id/><oc:owner-display-name/>';
const xml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const folderOf = (path) => path.slice(0, path.lastIndexOf('/'));
export const nameOf = (path) => decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
/** A file name without the characters that Nextcloud or Windows refuse, at most 120 characters and 250 bytes (a disk takes 255). @param {string} name @param {string} ext */
export const fileName = (name, ext) => {
  const cs = [...String(name ?? '').replace(/[\\/:*?"<>|\p{Cc}]+/gu, '-').replace(/^[\s.]+|[\s.]+$/g, '')].slice(0, 120), size = (x) => new TextEncoder().encode(x).length;
  while (size(cs.join('') + ext) > 250) cs.pop();
  return `${cs.join('') || 'Plan'}${ext}`;
};

/** @typedef {{ id: string, path: string, rev: string, time: number, writable: boolean, owner: string | null }} Meta */

export class Cloud {
  /** @param {{ uid: string, dav: string }} host @param {{ ext: string, folder: string }} o the end of the file names, and the folder for new files */
  constructor(host, { ext, folder }) { this.host = host; this.ext = ext; this.folder = folder; this.root = `${host.dav}/files/${encodeURIComponent(host.uid)}`; }

  /**
   * One request; `fine`: answers that are no error. The page around this one keeps the token of the session fresh.
   * @param {string} method @param {string} path @param {{ headers?: Record<string, string>, body?: string, fine?: number[] }} [o]
   */
  async call(method, path, { headers = {}, body, fine = [] } = {}) {
    const requesttoken = window.parent.document.head.dataset.requesttoken ?? '';
    const r = await fetch(path, { method, body, headers: { requesttoken, 'X-Requested-With': 'XMLHttpRequest', ...headers }, cache: 'no-store', signal: AbortSignal.timeout(60000) });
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
    return this.parse(await r.text()).filter((f) => f.path.endsWith(this.ext)).sort((a, b) => b.time - a.time);
  }

  /** What there is at a path, or null. @param {string} path */
  async meta(path) {
    const body = `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop>${PROPS}</d:prop></d:propfind>`;
    const r = await this.call('PROPFIND', path, { body, headers: { Depth: '0', 'Content-Type': 'text/xml' }, fine: [404] });
    return r.status === 404 ? null : this.parse(await r.text())[0] ?? null;
  }

  /** The file of a link, also after it was renamed or moved; null when it is gone. @param {{ id: string, path: string }} link */
  async find({ id, path }) {
    const m = await this.meta(path);
    return m?.id === id ? m : (await this.list()).find((f) => f.id === id) ?? null;
  }

  async read(path) {
    const r = await this.call('GET', path);
    return { rev: r.headers.get('OC-ETag') ?? r.headers.get('ETag'), project: await r.json() };
  }

  /** Replace version `rev`; null when the file is another one by now, or gone. @returns {Promise<string | null>} the new version */
  async write(path, project, rev) {
    const r = await this.call('PUT', path, { body: JSON.stringify(project), headers: { 'If-Match': rev, 'Content-Type': 'application/json' }, fine: [412] });
    return r.status === 412 ? null : r.headers.get('OC-ETag') ?? r.headers.get('ETag');
  }

  /** Try "name.ext", "name (2).ext" … until one is free. @param {string} folder @param {string} name @param {(path: string) => Promise<boolean>} attempt */
  async free(folder, name, attempt) {
    for (let n = 1; n < 100; n++) {
      const path = `${folder}/${encodeURIComponent(n === 1 ? name : `${name.slice(0, -this.ext.length)} (${n})${this.ext}`)}`;
      if (await attempt(path)) return path;
    }
    throw new Error('name');
  }

  /** A new file; an existing one is never replaced. @param {string} name @returns {Promise<Meta | null>} */
  async create(name, project) {
    const folder = `${this.root}/${encodeURIComponent(this.folder)}`;
    await this.call('MKCOL', folder, { fine: [405] }); // 405: it is already there
    const path = await this.free(folder, name, async (p) => (await this.call('PUT', p, { body: JSON.stringify(project), headers: { 'If-None-Match': '*', 'Content-Type': 'application/json' }, fine: [412] })).status !== 412);
    return this.meta(path);
  }

  async rename(path, name) {
    return this.free(folderOf(path), name, async (p) => decodeURIComponent(p) === decodeURIComponent(path) || (await this.call('MOVE', path, { headers: { Destination: location.origin + p, Overwrite: 'F' }, fine: [412] })).status !== 412);
  }
}
