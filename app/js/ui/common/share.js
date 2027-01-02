// A plan in a link: deflate and base64url, after the # of the address, so it never reaches a server.
// This file is the same in every app (npm run common).
const MAX = 5e6;

/** @param {Uint8Array} bytes @param {any} stream @param {number} [max] stop at a link that grows without end */
async function pipe(bytes, stream, max = Infinity) {
  const reader = new Blob([/** @type {any} */ (bytes)]).stream().pipeThrough(stream).getReader(), parts = [];
  for (let size = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); throw new Error('too large'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
/** @param {any} data @returns {Promise<string>} */
export async function encodeLink(data) {
  const z = await pipe(new TextEncoder().encode(JSON.stringify(data)), new CompressionStream('deflate-raw'));
  let s = '';
  for (let i = 0; i < z.length; i += 0x8000) s += String.fromCharCode(...z.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** Throws on a damaged link. @param {string} s @returns {Promise<any>} */
export async function decodeLink(s, max = MAX) {
  const z = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await pipe(z, new DecompressionStream('deflate-raw'), max)));
}
