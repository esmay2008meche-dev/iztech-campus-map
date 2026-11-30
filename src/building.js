/**
 * Building Module - Detailed campus-style buildings generated from a footprint.
 * Every building is one mesh: facade cells come from a texture atlas, the rest is vertex-colored.
 */
import * as THREE from 'three';

const CREAM = 0xe6dcc0, TERRACOTTA = 0xb5492a, ROOF = 0xd6cfc2, PENTHOUSE = 0xd9cfba;
const METAL = 0x8d8b84, DARK = 0x3a3d40, STEP = 0xb07a63, CANOPY = 0xbdb5a5;

// ---- Texture atlas (4 x 2 cells) ----
const CELL = 256, COLS = 4, ROWS = 2, PAD = 6;
const CELLS = { window: 0, brick: 1, narrow: 2, door: 3, glass: 4, roof: 5, plain: 6 };

function drawBricks(ctx, x, y, w, h) {
  ctx.fillStyle = '#a85a41';
  ctx.fillRect(x, y, w, h);
  for (let row = 0; row * 8 < h; row++) {
    for (let col = -1; col * 20 < w; col++) {
      const shade = ((row * 7 + col * 13) % 5 + 5) % 5;
      ctx.fillStyle = ['#b04a2c', '#a94427', '#b85333', '#a03f24', '#b34e30'][shade];
      ctx.fillRect(x + col * 20 + (row % 2 ? 10 : 0), y + row * 8, 18.5, 6.8);
    }
  }
}

function drawGlass(ctx, x, y, w, h, panes) {
  ctx.fillStyle = '#2a2624';
  ctx.fillRect(x, y, w, h);
  const pw = w / panes;
  for (let i = 0; i < panes; i++) {
    for (const [top, size] of [[0, 0.28], [0.28, 0.72]]) {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#3d4c57');
      g.addColorStop(0.5, '#1d262d');
      g.addColorStop(1, '#2c3942');
      ctx.fillStyle = g;
      ctx.fillRect(x + i * pw + 4, y + top * h + 4, pw - 8, size * h - 8);
    }
  }
  // Shadow from the recessed frame
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(x, y, w, 10);
  ctx.fillRect(x, y, 6, h);
}

function createAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * COLS;
  canvas.height = CELL * ROWS;
  const ctx = canvas.getContext('2d');
  const cell = (index, draw) => {
    ctx.save();
    ctx.translate((index % COLS) * CELL, Math.floor(index / COLS) * CELL);
    ctx.beginPath();
    ctx.rect(0, 0, CELL, CELL);
    ctx.clip();
    draw();
    ctx.restore();
  };
  cell(CELLS.brick, () => drawBricks(ctx, 0, 0, CELL, CELL));
  cell(CELLS.window, () => {
    drawBricks(ctx, 0, 0, CELL, CELL);
    drawGlass(ctx, 22, 20, 212, 148, 3);
    ctx.fillStyle = '#cfc4a8';
    ctx.fillRect(16, 168, 224, 8);
  });
  cell(CELLS.narrow, () => {
    drawBricks(ctx, 0, 0, CELL, CELL);
    drawGlass(ctx, 60, 20, 136, 148, 2);
    ctx.fillStyle = '#cfc4a8';
    ctx.fillRect(52, 168, 152, 8);
  });
  cell(CELLS.door, () => {
    drawBricks(ctx, 0, 0, CELL, CELL);
    drawGlass(ctx, 34, 40, 188, 216, 2);
    ctx.fillStyle = '#b8b0a0';
    ctx.fillRect(118, 150, 4, 44);
    ctx.fillRect(134, 150, 4, 44);
  });
  cell(CELLS.glass, () => {
    ctx.fillStyle = '#d8d2c4';
    ctx.fillRect(0, 0, CELL, CELL);
    for (let i = 0; i < 4; i++) {
      const g = ctx.createLinearGradient(0, 0, 0, CELL);
      g.addColorStop(0, '#8ba3b3');
      g.addColorStop(1, '#566b7b');
      ctx.fillStyle = g;
      ctx.fillRect(16 + i * 58, 18, 50, 220);
    }
  });
  cell(CELLS.roof, () => {
    ctx.fillStyle = '#f4f1ec';
    ctx.fillRect(0, 0, CELL, CELL);
    const rand = random('roof');
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(90,80,65,${rand() * 0.015})`;
      const r = 4 + rand() * 22;
      ctx.beginPath();
      ctx.arc(rand() * CELL, rand() * CELL, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  cell(CELLS.plain, () => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CELL, CELL);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

let material = null;
export function getBuildingMaterial() {
  material ??= new THREE.MeshStandardMaterial({ map: createAtlas(), vertexColors: true, roughness: 0.85, metalness: 0 });
  return material;
}

// Seeded so a building looks the same on every visit
function random(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Geometry builder ----
class Builder {
  constructor() {
    this.pos = [];
    this.norm = [];
    this.col = [];
    this.uv = [];
    this.index = [];
    this.color = new THREE.Color();
  }

  vertex(p, n, u, v) {
    this.pos.push(p[0], p[1], p[2]);
    this.norm.push(n[0] * 127, n[1] * 127, n[2] * 127);
    this.col.push(this.color.r * 255, this.color.g * 255, this.color.b * 255);
    this.uv.push(u, v);
  }

  // a, b, c, d run around the face; n is its outward direction
  quad(a, b, c, d, n, color, cell = CELLS.plain) {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const x = e[1] * f[2] - e[2] * f[1], y = e[2] * f[0] - e[0] * f[2], z = e[0] * f[1] - e[1] * f[0];
    const i = this.pos.length / 3;
    const [u0, v0, u1, v1] = cellRect(cell);
    this.color.setHex(color);
    this.vertex(a, n, u0, v0);
    this.vertex(b, n, u1, v0);
    this.vertex(c, n, u1, v1);
    this.vertex(d, n, u0, v1);
    if (x * n[0] + y * n[1] + z * n[2] > 0) this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else this.index.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }

  // Box without a bottom; u is its horizontal axis, (hu, hn) the half sizes, back = draw the inner face
  box(x, z, u, hu, hn, y0, y1, color, { back = true, bottom = false, top = CELLS.plain, topColor = color } = {}) {
    const n = [u[1], -u[0]];
    const p = (i, j, y) => [x + u[0] * hu * i + n[0] * hn * j, y, z + u[1] * hu * i + n[1] * hn * j];
    this.quad(p(-1, 1, y0), p(1, 1, y0), p(1, 1, y1), p(-1, 1, y1), [n[0], 0, n[1]], color);
    if (back) this.quad(p(-1, -1, y0), p(1, -1, y0), p(1, -1, y1), p(-1, -1, y1), [-n[0], 0, -n[1]], color);
    this.quad(p(1, -1, y0), p(1, 1, y0), p(1, 1, y1), p(1, -1, y1), [u[0], 0, u[1]], color);
    this.quad(p(-1, -1, y0), p(-1, 1, y0), p(-1, 1, y1), p(-1, -1, y1), [-u[0], 0, -u[1]], color);
    this.quad(p(-1, -1, y1), p(1, -1, y1), p(1, 1, y1), p(-1, 1, y1), [0, 1, 0], topColor, top);
    if (bottom) this.quad(p(-1, -1, y0), p(1, -1, y0), p(1, 1, y0), p(-1, 1, y0), [0, -1, 0], color);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.norm), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.col), 3, true));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

function cellRect(cell) {
  const col = cell % COLS, row = Math.floor(cell / COLS);
  // Plain faces sample one point, so they never pick up neighboring cells
  const pad = cell === CELLS.plain ? CELL / 2 : PAD;
  const W = CELL * COLS, H = CELL * ROWS;
  return [(col * CELL + pad) / W, 1 - ((row + 1) * CELL - pad) / H, ((col + 1) * CELL - pad) / W, 1 - (row * CELL + pad) / H];
}

// ---- Footprint helpers ----
const area = (r) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p.x * q.z - q.x * p.z; }, 0) / 2;

// Removes repeated and collinear points, then orients the ring
function cleanRing(coords, positive) {
  let r = coords.map((c) => ({ x: c.x, z: c.z }));
  r = r.filter((p, i) => { const q = r[(i + r.length - 1) % r.length]; return Math.hypot(p.x - q.x, p.z - q.z) > 0.05; });
  r = r.filter((p, i) => {
    const a = r[(i + r.length - 1) % r.length], b = r[(i + 1) % r.length];
    const cross = (p.x - a.x) * (b.z - p.z) - (p.z - a.z) * (b.x - p.x);
    return Math.abs(cross) > 0.01 * Math.hypot(p.x - a.x, p.z - a.z) * Math.hypot(b.x - p.x, b.z - p.z);
  });
  if (r.length < 3) return null;
  return (area(r) > 0) === positive ? r : r.reverse();
}

// Edges with direction u and outward normal n (away from the solid, also for courtyards)
function edgesOf(ring) {
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length], len = Math.hypot(b.x - a.x, b.z - a.z);
    const u = [(b.x - a.x) / len, (b.z - a.z) / len];
    return { a, b, len, u, n: [u[1], -u[0]] };
  });
}

// Moves the ring inward (d > 0); null if any edge would collapse or flip
function inset(ring, edges, d) {
  const out = ring.map((p, i) => {
    const e = edges[(i + edges.length - 1) % edges.length], f = edges[i];
    const k = 1 + e.n[0] * f.n[0] + e.n[1] * f.n[1];
    const s = -d / Math.max(0.35, k);
    return { x: p.x + (e.n[0] + f.n[0]) * s, z: p.z + (e.n[1] + f.n[1]) * s };
  });
  const ok = edges.every((e, i) => {
    const a = out[i], b = out[(i + 1) % out.length];
    return (b.x - a.x) * e.u[0] + (b.z - a.z) * e.u[1] > 0.05;
  });
  return ok ? out : null;
}

function insideRing(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function distanceToRing(x, z, edges) {
  let best = Infinity;
  for (const e of edges) {
    const t = Math.min(e.len, Math.max(0, (x - e.a.x) * e.u[0] + (z - e.a.z) * e.u[1]));
    best = Math.min(best, Math.hypot(x - e.a.x - e.u[0] * t, z - e.a.z - e.u[1] * t));
  }
  return best;
}

// ---- Parts ----
function addFacade(b, e, prev, next, height, floors, door, big) {
  const fh = height / floors;
  const at = (s, out, y) => [e.a.x + e.u[0] * s + e.n[0] * out, y, e.a.z + e.u[1] * s + e.n[1] * out];
  const bays = e.len < 2.2 ? 1 : Math.max(1, Math.round(e.len / (big ? 4.2 : 3.4)));
  const bw = e.len / bays;
  const doorBay = door ? Math.floor(bays / 2) : -1;
  for (let i = 0; i < bays; i++) {
    // Short facades get brick panels around a narrow window, as on the end walls
    let cell = CELLS.window;
    if (bw < 1.6) cell = CELLS.brick;
    else if (bw < 2.6) cell = CELLS.narrow;
    else if (bays === 3) cell = i === 1 ? CELLS.narrow : CELLS.brick;
    for (let f = 0; f < floors; f++) {
      const y0 = f * fh, y1 = y0 + fh, s0 = i * bw, s1 = s0 + bw;
      b.quad(at(s0, 0, y0), at(s1, 0, y0), at(s1, 0, y1), at(s0, 0, y1), [e.n[0], 0, e.n[1]], 0xffffff,
        i === doorBay && f === 0 ? CELLS.door : cell);
    }
  }
  // Cream pieces stand out from the wall; they extend around outer corners and stop at inner ones
  const turn = (p, q) => p.u[0] * q.u[1] - p.u[1] * q.u[0];
  const strip = (s0, s1, out, y0, y1) => {
    const mid = (s0 + s1) / 2, [x, , z] = at(mid, out / 2, 0);
    b.box(x, z, e.u, (s1 - s0) / 2, out / 2, y0, y1, CREAM, { back: false, bottom: y0 > 0.5 });
  };
  const ext = (out, t) => (t > 0.2 ? out : 0);
  const tp = turn(prev, e), tn = turn(e, next);
  const full = (out, y0, y1) => strip(-ext(out, tp), e.len + ext(out, tn), out, y0, y1);
  const top = Math.min(0.9, fh * 0.28);
  const bh = Math.min(0.55, fh * 0.16);
  if (e.len > 1) {
    for (let f = 1; f < floors; f++) full(0.2, f * fh - bh * 0.2, f * fh + bh * 0.8);
  }
  if (door) {
    const s = doorBay * bw;
    strip(-ext(0.2, tp), s, 0.2, 0, 0.45);
    strip(s + bw, e.len + ext(0.2, tn), 0.2, 0, 0.45);
  } else full(0.2, 0, 0.45);
  full(0.5, height - top, height);
  if (e.len > 2.2) {
    const pw = big ? 0.38 : 0.22;
    for (let i = 1; i < bays; i++) strip(i * bw - pw, i * bw + pw, 0.35, 0, height - top);
  }
  if (e.len > 1.2) {
    const cw = Math.min(big ? 0.75 : 0.4, e.len / 4);
    strip(-ext(0.35, tp), cw, 0.35, 0, height - top);
    strip(e.len - cw, e.len + ext(0.35, tn), 0.35, 0, height - top);
  }
  if (door) {
    const s = (doorBay + 0.5) * bw, hw = Math.min(2.2, bw * 0.6), y = Math.min(fh * 0.86, 3.2);
    const [cx, , cz] = at(s, 1.1, 0);
    b.box(cx, cz, e.u, hw, 1.1, y, y + 0.28, CANOPY, { bottom: true });
    for (const [out, h] of [[1.9, 0.15], [1.4, 0.3], [0.9, 0.45]]) {
      const [x, , z] = at(s, out / 2, 0);
      b.box(x, z, e.u, hw * 0.75, out / 2, 0, h, STEP, { back: false });
    }
  }
}

function addParapet(b, ring, edges, height, size) {
  for (const k of [1, 0.5, 0.25]) {
    const outer = inset(ring, edges, size * 0.9 * k), inner = inset(ring, edges, size * 1.6 * k);
    if (!outer || !inner) continue;
    const y = height + size * 1.15;
    edges.forEach((e, i) => {
      const j = (i + 1) % edges.length, n = [e.n[0], 0, e.n[1]];
      const p = (r, idx, h) => [r[idx].x, h, r[idx].z];
      b.quad(p(outer, i, height), p(outer, j, height), p(outer, j, y), p(outer, i, y), n, TERRACOTTA);
      b.quad(p(inner, i, height), p(inner, j, height), p(inner, j, y), p(inner, i, y), [-n[0], 0, -n[2]], TERRACOTTA);
      b.quad(p(outer, i, y), p(outer, j, y), p(inner, j, y), p(inner, i, y), [0, 1, 0], 0xbd5633);
    });
    return;
  }
}

function addRoofEquipment(b, rings, allEdges, height, total, rand) {
  const main = allEdges[0].reduce((m, e) => (e.len > m.len ? e : m));
  const u = main.u, n = main.n;
  const xs = rings[0].map((p) => p.x), zs = rings[0].map((p) => p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const placed = [];
  const free = (x, z, hu, hn) => {
    const r = Math.hypot(hu, hn);
    if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 0.6)) return false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const px = x + u[0] * hu * i + n[0] * hn * j, pz = z + u[1] * hu * i + n[1] * hn * j;
      if (!insideRing(px, pz, rings[0]) || rings.slice(1).some((h) => insideRing(px, pz, h))) return false;
      if (allEdges.some((edges) => distanceToRing(px, pz, edges) < 2.4)) return false;
    }
    return true;
  };
  const place = (hu, hn, draw) => {
    for (let t = 0; t < 40; t++) {
      const x = minX + rand() * (maxX - minX), z = minZ + rand() * (maxZ - minZ);
      if (!free(x, z, hu, hn)) continue;
      placed.push({ x, z, r: Math.hypot(hu, hn) });
      draw(x, z, (i, j) => [x + u[0] * i + n[0] * j, z + u[1] * i + n[1] * j]);
      return;
    }
  };
  const h = height;
  const penthouse = (x, z, p) => {
    const hu = 2.6, hn = 1.9, y = h + 2.7;
    b.box(x, z, u, hu, hn, h, y, PENTHOUSE);
    b.box(...p(0, hn - 0.1), u, hu, 0.1, y, y + 0.22, TERRACOTTA);
    b.box(...p(0, -hn + 0.1), u, hu, 0.1, y, y + 0.22, TERRACOTTA);
    b.box(...p(hu - 0.1, 0), u, 0.1, hn - 0.2, y, y + 0.22, TERRACOTTA);
    b.box(...p(-hu + 0.1, 0), u, 0.1, hn - 0.2, y, y + 0.22, TERRACOTTA);
    b.box(...p(-1, hn + 0.04), u, 0.45, 0.05, h, h + 2, 0x7a4a35, { back: false });
    b.box(...p(-1, hn + 0.4), u, 0.7, 0.4, h + 2.15, h + 2.3, TERRACOTTA, { bottom: true });
    for (const s of [0.9, 1.5]) b.box(...p(s, hn + 0.15), u, 0.04, 0.04, h, y + 0.6, DARK);
    for (let r = 1; r <= 6; r++) b.box(...p(1.2, hn + 0.15), u, 0.3, 0.03, h + r * 0.45, h + r * 0.45 + 0.05, DARK, { bottom: true });
  };
  const skylight = (x, z, p) => {
    const q = (i, j, y) => { const [a, c] = p(i, j); return [a, y, c]; };
    const hu = 2.5, hn = 1, y0 = h + 0.35, y1 = h + 0.95;
    b.box(x, z, u, hu + 0.15, hn + 0.15, h, y0, PENTHOUSE);
    for (const s of [1, -1]) {
      b.quad(q(-hu, hn * s, y0), q(hu, hn * s, y0), q(hu, 0, y1), q(-hu, 0, y1), [n[0] * 0.51 * s, 0.86, n[1] * 0.51 * s], 0xffffff, CELLS.glass);
      const m = [u[0] * s, 0, u[1] * s];
      b.quad(q(hu * s, -hn, y0), q(hu * s, hn, y0), q(hu * s, 0, y1), q(hu * s, 0, y1), m, PENTHOUSE);
    }
  };
  const unit = (x, z, p) => {
    b.box(x, z, u, 1.1, 0.75, h + 0.15, h + 1.35, METAL);
    for (const s of [-0.5, 0.5]) b.box(...p(s, 0), u, 0.36, 0.36, h + 1.35, h + 1.42, DARK);
    b.box(...p(0, 0.76), u, 0.95, 0.02, h + 0.35, h + 1.15, 0x6d6b66, { back: false });
  };
  const vent = (x, z) => {
    b.box(x, z, u, 0.3, 0.3, h, h + 1, METAL);
    b.box(x, z, u, 0.48, 0.48, h + 1, h + 1.3, 0x75736d, { bottom: true });
  };
  const pipe = (x, z) => b.box(x, z, u, 4, 0.16, h + 0.1, h + 0.4, METAL);
  const times = (count, hu, hn, draw) => { for (let i = 0; i < count; i++) place(hu, hn, draw); };
  if (total > 250) times(Math.min(6, 1 + Math.floor(total / 1100)), 2.7, 2.6, penthouse);
  if (total > 350) times(Math.min(6, 1 + Math.floor(total / 900)), 2.7, 1.2, skylight);
  if (total > 150) times(Math.min(8, 1 + Math.floor(total / 500)), 1.1, 0.8, unit);
  if (total > 350) times(Math.min(4, 1 + Math.floor(total / 900)), 4, 0.2, pipe);
  if (total > 90) times(Math.min(6, 1 + Math.floor(total / 600)), 0.5, 0.5, vent);
}

export function createBuildingGeometry({ id, coords, holes = [], height = 10 }) {
  const outer = cleanRing(coords, true);
  if (!outer) return null;
  const rings = [outer, ...holes.map((h) => cleanRing(h, false)).filter(Boolean)];
  const allEdges = rings.map(edgesOf);
  const total = rings.reduce((s, r) => s + area(r), 0);
  if (!(total > 1)) return null;
  const big = total > 250;
  const floors = Math.max(1, Math.round(height / 3.7));
  const b = new Builder();

  // Roof slab
  const vec = rings.map((r) => r.map((p) => new THREE.Vector2(p.x, p.z)));
  const faces = THREE.ShapeUtils.triangulateShape(vec[0], vec.slice(1));
  const box = new THREE.Box2().setFromPoints(vec[0]);
  const size = box.getSize(new THREE.Vector2());
  const [u0, v0, u1, v1] = cellRect(CELLS.roof);
  const start = b.pos.length / 3;
  const points = vec.flat();
  b.color.setHex(ROOF);
  for (const p of points) {
    b.vertex([p.x, height, p.y], [0, 1, 0], u0 + ((p.x - box.min.x) / size.x) * (u1 - u0), v0 + ((p.y - box.min.y) / size.y) * (v1 - v0));
  }
  for (const [i, j, k] of faces) {
    const p = points[i], q = points[j], r = points[k];
    const up = (q.y - p.y) * (r.x - p.x) - (q.x - p.x) * (r.y - p.y) > 0;
    b.index.push(start + i, start + (up ? j : k), start + (up ? k : j));
  }

  // Entrances on the longest outer walls
  const longest = [...allEdges[0]].sort((p, q) => q.len - p.len);
  const doors = new Set(longest.slice(0, total > 900 ? 2 : 1).filter((e) => e.len > 3));
  for (const edges of allEdges) {
    edges.forEach((e, i) => addFacade(b, e, edges[(i + edges.length - 1) % edges.length], edges[(i + 1) % edges.length], height, floors, doors.has(e), big));
  }
  rings.forEach((r, i) => addParapet(b, r, allEdges[i], height, big ? 1 : 0.55));
  addRoofEquipment(b, rings, allEdges, height, total, random(String(id)));
  return b.build();
}

// Simple outline of the volume, used to mark the selected building
export function createOutlineGeometry({ coords, holes = [], height = 10 }) {
  const pts = [];
  for (const ring of [cleanRing(coords, true), ...holes.map((h) => cleanRing(h, false))]) {
    if (!ring) continue;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      pts.push(p.x, 0.6, p.z, q.x, 0.6, q.z, p.x, height + 1.3, p.z, q.x, height + 1.3, q.z, p.x, 0.6, p.z, p.x, height + 1.3, p.z);
    });
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
}
