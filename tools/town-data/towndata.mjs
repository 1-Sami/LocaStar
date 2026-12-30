// node towndata.mjs <Tatorter.json> <Smaorter.json> <places2.json> <out.json> [tolerance]
// Simplified SCB tätort/småort borders + OSM place points, for the database's town rule.
import fs from 'node:fs';
const [tatJson, smaJson, osmJson, outFile, tolArg] = process.argv.slice(2);
const TOL = +(tolArg ?? 0.0003);
const norm = (s) => s.normalize('NFC').trim().toLocaleLowerCase('sv');
const r5 = (v) => Math.round(v * 1e5) / 1e5;

// Douglas-Peucker in degrees, longitude scaled by cos(lat) so the tolerance is even.
function dp(pts, tol) {
  if (pts.length <= 4) return pts;
  const k = Math.cos((pts[0][1] * Math.PI) / 180);
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = (bx - ax) * k, dy = by - ay, len = Math.hypot(dx, dy);
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = (pts[i][0] - ax) * k, py = pts[i][1] - ay;
      const d = len === 0 ? Math.hypot(px, py) : Math.abs(px * dy - py * dx) / len;
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const ring = (r) => { const s = dp(r, TOL).map(([x, y]) => [r5(x), r5(y)]); return s.length >= 4 ? s : null; };
const shrink = (geom) => {
  const polys = geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
  return polys.map((p) => { const outer = ring(p[0]); if (!outer) return null; return [outer, ...p.slice(1).map(ring).filter(Boolean)]; }).filter(Boolean);
};
const inRing = (x, y, rg) => { let inside = false; for (let i = 0, j = rg.length - 1; i < rg.length; j = i++) { const [xi, yi] = rg[i], [xj, yj] = rg[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; } return inside; };

const osm = JSON.parse(fs.readFileSync(osmJson, 'utf8')).elements.map((e) => ({ x: e.lon ?? e.center?.lon, y: e.lat ?? e.center?.lat, n: e.tags.name.trim(), t: e.tags.place, k: /^sv:/.test(e.tags.wikipedia ?? '') ? 1 : 0 })).filter((p) => p.x != null);
// Missing from OpenStreetMap as a place, and named by the owner as a known suburb.
osm.push({ x: 17.8606, y: 59.2479, n: 'Fittja', t: 'suburb', k: 1 });
const points = osm.filter((p) => ['city', 'town', 'village', 'suburb', 'hamlet'].includes(p.t) || p.k);
const villages = points.filter((n) => n.t === 'village' || n.t === 'hamlet');

// The owner's corrections (2026-12-30), applied to the names themselves.
const rename = (name, kommun, x, y) => {
  if (/^(Västra|Östra) Bispgården$/.test(name)) return 'Bispgården';
  if (name === 'Norra Riksten') return 'Tullinge';
  if (name === 'Brunna' && kommun === '0127') return 'Norsborg';
  if (name === 'Lötkärr' || name === 'Vendelsömalm') return 'Vendelsö';
  if (name === 'Gruvbyn' && y >= 58.9 && y <= 59.0 && x >= 18.22 && x <= 18.4) return 'Utö';
  if (name === 'Laggarsvik' && y >= 59.45 && y <= 59.6 && x >= 18.5 && x <= 18.75) return 'Ljusterö';
  if (name === 'Sälsätern' || name === 'Stöten') return 'Sälen';
  return name;
};
const parts = (name) => {
  let p = name.split(/, | och |\s*\/\s*/).map((s) => s.trim()).filter(Boolean);
  if (name === 'Nödinge-Nol' || name === 'Norrhult-Klavreström') p = name.split('-');
  return p;
};
const areas = [];
let before = 0, after = 0;
for (const [file, kind] of [[tatJson, 't'], [smaJson, 's']]) {
  for (const f of JSON.parse(fs.readFileSync(file, 'utf8')).features) {
    const kommun = f.properties.kod.slice(0, 4);
    const raw = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    for (const p of raw) for (const r of p) before += r.length;
    let name = f.properties.officielltnamn ?? null;
    if (kind === 's') {
      // A småort is named by the village or hamlet inside it, one with an article first.
      const rank = (n) => (n.k ? 0 : 2) + (n.t === 'village' ? 0 : 1);
      let minX = 180, minY = 90, maxX = -180, maxY = -90;
      for (const p of raw) for (const [x, y] of p[0]) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      const v = villages.filter((n) => n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY && raw.some((p) => inRing(n.x, n.y, p[0]))).sort((a, b) => rank(a) - rank(b))[0];
      name = v?.n ?? null;
      if (!name) continue;
    }
    const g = shrink(f.geometry);
    if (!g.length) continue;
    for (const p of g) for (const r of p) after += r.length;
    const [cx, cy] = g[0][0][0];
    const ps = parts(name).map((x) => rename(x, kommun, cx, cy));
    areas.push({ k: kind, n: ps.join(', '), p: ps, c: kommun, pop: f.properties.befolkning ?? 0, g });
  }
}
const out = { areas, points: points.map((p) => [r5(p.x), r5(p.y), rename(p.n, null, p.x, p.y), p.t, p.k]) };
fs.writeFileSync(outFile, JSON.stringify(out));
console.log('areas', areas.length, 'vertices', before, '->', after, 'points', out.points.length, 'bytes', fs.statSync(outFile).size);
