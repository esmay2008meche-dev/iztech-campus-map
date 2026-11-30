/**
 * Production server: serves the built site from dist/ together with the shared data API.
 * Run with "npm run build" and then "npm start".
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiFromEnv, readEnv } from './api.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = readEnv(root);
const dist = path.resolve(root, env.DIST_DIR || 'dist');
const api = apiFromEnv(root);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function serveFile(req, res) {
  const fail = (status) => { res.writeHead(status); res.end(); };
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405);
  let name;
  try {
    name = decodeURIComponent(req.url.split('?')[0]);
  } catch {
    return fail(400);
  }
  if (name.includes('\0')) return fail(400);
  const file = path.join(dist, name.endsWith('/') ? `${name}index.html` : name);
  if (!file.startsWith(dist + path.sep)) return fail(404);
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) return fail(404);
    res.writeHead(200, {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

const port = Number(env.PORT) || 3000;
const host = env.HOST || '0.0.0.0';
http.createServer((req, res) => api(req, res, () => serveFile(req, res)))
  .listen(port, host, () => console.log(`IZTECH Campus Map: http://localhost:${port}`));
