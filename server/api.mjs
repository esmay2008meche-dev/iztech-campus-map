/**
 * Shared campus data API. Stores names, classrooms and custom buildings in a JSON file.
 * Used by both the Vite dev server (vite.config.js) and the production server (server/serve.mjs).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ID = /^(way_\d+|rel_\d+_way_\d+|custom_[\w-]{1,60})$/;
const CUSTOM_ID = /^custom_[\w-]{1,60}$/;
const TOKEN_LIFETIME = 12 * 60 * 60 * 1000;
const LOCK_WINDOW = 15 * 60 * 1000;
const MAX_FAILURES = 8;
const MAX_BODY = 64 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const bad = () => new HttpError(400, 'Geçersiz veri.');

function text(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw bad();
  return value.trim();
}

function number(value, min, max) {
  if (typeof value !== 'number' || !(value >= min && value <= max)) throw bad();
  return value;
}

function id(value, pattern = ID) {
  if (typeof value !== 'string' || !pattern.test(value)) throw bad();
  return value;
}

function building(b) {
  return {
    id: id(b?.id, CUSTOM_ID),
    name: text(b.name, 100),
    type: 'custom',
    x: number(b.x, -20000, 20000),
    z: number(b.z, -20000, 20000),
    width: number(b.width, 1, 500),
    depth: number(b.depth, 1, 500),
    height: number(b.height, 1, 500),
    rotation: number(b.rotation, -36000, 36000)
  };
}

function rooms(list) {
  if (!Array.isArray(list) || list.length > 500) throw bad();
  return [...new Set(list.map((room) => text(room, 60)))];
}

const operations = {
  saveName(data, op) {
    data.buildingNames[id(op.id)] = text(op.name, 100);
  },
  addRoom(data, op) {
    const key = id(op.id);
    data.classrooms[key] = rooms([...(data.classrooms[key] || []), op.room]);
  },
  removeRoom(data, op) {
    const key = id(op.id);
    data.classrooms[key] = (data.classrooms[key] || []).filter((room) => room !== op.room);
    if (data.classrooms[key].length === 0) delete data.classrooms[key];
  },
  saveBuilding(data, op) {
    const item = building(op.building);
    const list = op.rooms === undefined ? null : rooms(op.rooms);
    const index = data.customBuildings.findIndex((b) => b.id === item.id);
    if (index >= 0) data.customBuildings[index] = item;
    else if (data.customBuildings.length >= 2000) throw bad();
    else data.customBuildings.push(item);
    if (list?.length) data.classrooms[item.id] = list;
  },
  deleteBuilding(data, op) {
    const key = id(op.id, CUSTOM_ID);
    data.customBuildings = data.customBuildings.filter((b) => b.id !== key);
    delete data.classrooms[key];
  }
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => {
      if (size > MAX_BODY) return reject(new HttpError(413, 'Veri çok büyük.'));
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!body || typeof body !== 'object') throw bad();
        resolve(body);
      } catch {
        reject(bad());
      }
    });
  });
}

// Real environment variables win over the .env file
export function readEnv(root) {
  const env = {};
  const file = path.join(root, '.env');
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (match) env[match[1]] = match[2];
    }
  }
  return { ...env, ...process.env };
}

export function createApi({ password, dataDir }) {
  const file = path.join(dataDir, 'campus.json');
  const tokens = new Map();
  const failures = new Map();
  const hash = (value) => crypto.createHash('sha256').update(value).digest();

  function load() {
    if (!fs.existsSync(file)) return { customBuildings: [], buildingNames: {}, classrooms: {} };
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }

  // Write to a temporary file first so a crash cannot leave half a file behind
  function store(data) {
    fs.mkdirSync(dataDir, { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data, null, 2));
    fs.renameSync(temp, file);
  }

  function login(req, body) {
    if (!password) throw new HttpError(503, 'Sunucuda ADMIN_PASSWORD ayarlanmamış.');
    const now = Date.now();
    for (const [key, entry] of failures) if (entry.until < now) failures.delete(key);
    for (const [key, until] of tokens) if (until < now) tokens.delete(key);
    const address = req.socket.remoteAddress;
    const entry = failures.get(address) || { count: 0, until: now + LOCK_WINDOW };
    if (entry.count >= MAX_FAILURES) throw new HttpError(429, 'Çok fazla deneme. 15 dakika sonra tekrar dene.');
    if (typeof body.password !== 'string' || !crypto.timingSafeEqual(hash(body.password), hash(password))) {
      entry.count++;
      failures.set(address, entry);
      throw new HttpError(403, 'Şifre yanlış.');
    }
    failures.delete(address);
    const token = crypto.randomBytes(32).toString('hex');
    tokens.set(token, now + TOKEN_LIFETIME);
    return { token };
  }

  function requireAdmin(req) {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!(tokens.get(token) > Date.now())) {
      throw new HttpError(401, 'Oturum süresi doldu. Yönetici modundan çıkıp yeniden gir.');
    }
  }

  async function route(req, url) {
    if (url === '/api/campus' && req.method === 'GET') return load();
    if (req.method !== 'POST') throw new HttpError(404, 'Bulunamadı.');
    if (url === '/api/login') return login(req, await readBody(req));
    if (url === '/api/logout') {
      tokens.delete((req.headers.authorization || '').replace(/^Bearer /, ''));
      return {};
    }
    if (url !== '/api/campus') throw new HttpError(404, 'Bulunamadı.');
    requireAdmin(req);
    const op = await readBody(req);
    if (!Object.hasOwn(operations, op.op)) throw bad();
    const data = load();
    operations[op.op](data, op);
    store(data);
    return data;
  }

  // Connect-style middleware; leaves every non-API request to the next handler
  return async (req, res, next) => {
    const url = req.url.split('?')[0];
    if (!url.startsWith('/api/')) return next();
    let status = 200;
    let body;
    try {
      body = await route(req, url);
    } catch (err) {
      status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error('API error:', err);
      body = { error: status === 500 ? 'Sunucu hatası.' : err.message };
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
}

export function apiFromEnv(root) {
  const env = readEnv(root);
  return createApi({ password: env.ADMIN_PASSWORD, dataDir: path.resolve(root, env.DATA_DIR || 'data') });
}
