// A static server for development and the UI tests: node tools/serve.mjs [port]. Serves the root like GitHub Pages.
// This file is the same in every app (npm run common).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import app from './app.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.yaml': 'text/yaml', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const port = Number(process.argv[2] ?? 8000), base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
http.createServer((req, res) => {
  let f;
  try { f = path.join(base, decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)); } catch { res.writeHead(400).end(); return; }
  if (f !== base && !f.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404).end(); return; }
  const type = TYPES[path.extname(f)] ?? 'application/octet-stream';
  res.writeHead(200, { 'content-type': /^(text|application)\//.test(type) && type !== 'application/octet-stream' ? `${type}; charset=utf-8` : type, 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/${app.home}/`));
