/**
 * Object models: props built from simple 3D shapes, drawn in the isometric
 * view with canvas only (no image files). The Creator's Object Studio edits
 * them; the game draws them.
 *
 *   model = [
 *     { type: 'box', x: 0, y: 0, z: 0, w: 22, d: 14, h: 12, color: '#8b5a2b', pattern: 'wood' },
 *     { type: 'cylinder', x: 0, y: 0, z: 12, w: 22, d: 14, h: 4, color: '#d4ac0d', pattern: 'metal', turn: 0 },
 *   ]
 *
 * Units are pixels in the tile's own space: one map tile spans x and y from
 * -16 to 16 (x runs toward the screen's lower right, y toward the lower
 * left); z and h go up (a wall is 40 high). `turn` spins a shape (degrees).
 *
 *   drawModel(ctx, model, cx, cy, { rot, time, selected })
 *
 * (cx, cy) is the centre of the tile on screen. `rot` turns the whole model.
 * Returns the y of the top of the model.
 */
import { shade, noise } from './iso.js';

export const SHAPES = {
  box: 'Box',
  cylinder: 'Cylinder',
  sphere: 'Ball',
  cone: 'Cone',
  pyramid: 'Pyramid',
  wedge: 'Ramp',
  flame: 'Flame',
};
export const PATTERNS = { plain: 'Plain', wood: 'Wood', metal: 'Metal', stone: 'Stone', rust: 'Rust', cloth: 'Cloth', leaves: 'Leaves', glow: 'Glow' };

const SEGMENTS = 16;
const LIGHT = norm([0.2, 0.6, 1]);
const VIEW = norm([1, 1, 1.4]);

function norm([a, b, c]) { const l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** Fill in missing fields of a shape (never throws). */
export function normalizeShape(s = {}) {
  const type = SHAPES[s.type] ? s.type : 'box';
  return {
    type,
    x: num(s.x), y: num(s.y), z: num(s.z),
    w: Math.max(1, num(s.w, 12)), d: Math.max(1, num(s.d, 12)), h: Math.max(type === 'sphere' ? 1 : 0.5, num(s.h, 12)),
    turn: num(s.turn),
    color: /^#[0-9a-f]{6}$/i.test(s.color ?? '') ? s.color : '#9a8a7a',
    pattern: PATTERNS[s.pattern] ? s.pattern : 'plain',
    ...(s.name ? { name: String(s.name) } : {}),
  };
}

/** The vertices and faces (index lists, outward winding) of a shape in its own space. */
function solid(s) {
  const { w, d, h } = s;
  const hw = w / 2; const hd = d / 2;
  const ring = (n, z, k = 1) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + (n === 4 ? Math.PI / 4 : 0);
    return [Math.cos(a) * hw * k * (n === 4 ? Math.SQRT2 : 1), Math.sin(a) * hd * k * (n === 4 ? Math.SQRT2 : 1), z];
  });
  switch (s.type) {
    case 'cylinder': {
      const v = [...ring(SEGMENTS, 0), ...ring(SEGMENTS, h)];
      const f = [];
      for (let i = 0; i < SEGMENTS; i++) { const j = (i + 1) % SEGMENTS; f.push([i, j, SEGMENTS + j, SEGMENTS + i]); }
      f.push([...Array(SEGMENTS).keys()].map((i) => SEGMENTS + i)); // top
      f.push([...Array(SEGMENTS).keys()].reverse()); // bottom
      return { v, f };
    }
    case 'cone': case 'pyramid': {
      const n = s.type === 'cone' ? SEGMENTS : 4;
      const v = [...ring(n, 0), [0, 0, h]];
      const f = [];
      for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n]);
      f.push([...Array(n).keys()].reverse());
      return { v, f };
    }
    case 'wedge': {
      // full height at -x, down to nothing at +x
      const v = [[-hw, -hd, 0], [hw, -hd, 0], [hw, hd, 0], [-hw, hd, 0], [-hw, -hd, h], [-hw, hd, h]];
      return { v, f: [[3, 2, 1, 0], [0, 4, 5, 3], [1, 2, 5, 4], [0, 1, 4], [3, 5, 2]] };
    }
    default: {
      const v = [[-hw, -hd, 0], [hw, -hd, 0], [hw, hd, 0], [-hw, hd, 0], [-hw, -hd, h], [hw, -hd, h], [hw, hd, h], [-hw, hd, h]];
      return { v, f: [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] };
    }
  }
}

/** Turn a point around the vertical axis. */
function yaw([x, y, z], deg) {
  if (!deg) return [x, y, z];
  const a = (deg * Math.PI) / 180; const c = Math.cos(a); const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c, z];
}
const project = ([x, y, z], cx, cy, k) => [cx + (x - y) * k, cy + ((x + y) / 2 - z) * k];

/** The screen order of shapes: far first, low first. */
function depthOf(s, rot) {
  const [x, y] = yaw([s.x, s.y, 0], rot);
  return x + y + (s.z + s.h / 2) * 0.35;
}

export function drawModel(ctx, model, cx, cy, { rot = 0, time = 0, selected = -1, scale = 1 } = {}) {
  const shapes = (model ?? []).map((s, i) => ({ s: normalizeShape(s), i }));
  shapes.sort((a, b) => depthOf(a.s, rot) - depthOf(b.s, rot));
  let top = cy;
  for (const { s, i } of shapes) {
    const t = drawShape(ctx, s, cx, cy, rot, time, scale);
    top = Math.min(top, t);
    if (i === selected) outline(ctx, s, cx, cy, rot, scale, time);
  }
  return top;
}

function drawShape(ctx, s, cx, cy, rot, time, k) {
  const place = (p) => yaw([...yaw(p, s.turn).slice(0, 2).map((q, j) => q + (j ? s.y : s.x)), p[2] + s.z], rot);
  if (s.type === 'sphere') return sphere(ctx, s, place([0, 0, 0]), cx, cy, k);
  if (s.type === 'flame') return flame(ctx, s, place([0, 0, 0]), cx, cy, k, time);
  const { v, f } = solid(s);
  const world = v.map(place);
  const screen = world.map((p) => project(p, cx, cy, k));
  let top = cy;
  const glow = s.pattern === 'glow';
  if (glow) { ctx.shadowColor = s.color; ctx.shadowBlur = 10 * k; }
  for (const face of f) {
    const a = world[face[0]]; const b = world[face[1]]; const c = world[face[2]];
    const n = norm(cross(sub(b, a), sub(c, a)));
    if (dot(n, VIEW) <= 0.001) continue; // facing away
    const light = glow ? 1.15 : 0.6 + 0.45 * dot(n, LIGHT);
    const pts = face.map((idx) => screen[idx]);
    ctx.fillStyle = shade(s.color, light);
    ctx.beginPath(); pts.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill();
    if (!glow && pts.length === 4 && s.pattern !== 'plain') surface(ctx, s, pts, n, light, k);
    for (const [, y] of pts) top = Math.min(top, y);
  }
  ctx.shadowBlur = 0;
  // a thin dark edge keeps shapes readable against each other
  ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 0.6;
  for (const face of f) {
    const a = world[face[0]]; const b = world[face[1]]; const c = world[face[2]];
    if (dot(norm(cross(sub(b, a), sub(c, a))), VIEW) <= 0.001 || (s.type === 'cylinder' && face.length === 4) || (s.type === 'cone' && face.length === 3)) continue;
    ctx.beginPath(); face.forEach((idx, j) => (j ? ctx.lineTo(...screen[idx]) : ctx.moveTo(...screen[idx]))); ctx.closePath(); ctx.stroke();
  }
  ctx.lineWidth = 1;
  return top;
}

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Wood grain, metal rivets, stone speckles... drawn inside a four-sided face. */
function surface(ctx, s, [p0, p1, p2, p3], n, light, k) {
  ctx.save();
  ctx.beginPath(); ctx.moveTo(...p0); ctx.lineTo(...p1); ctx.lineTo(...p2); ctx.lineTo(...p3); ctx.closePath(); ctx.clip();
  const seed = Math.round(s.x * 7 + s.y * 13 + s.z * 3 + n[0] * 5 + n[1] * 11);
  switch (s.pattern) {
    case 'wood': {
      ctx.strokeStyle = shade(s.color, light * 0.72); ctx.lineWidth = 0.8 * k;
      const lines = Math.max(2, Math.round(Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) / (4 * k)));
      for (let i = 1; i < lines; i++) { const t = i / lines; ctx.beginPath(); ctx.moveTo(...lerp(p0, p3, t)); ctx.lineTo(...lerp(p1, p2, t)); ctx.stroke(); }
      break;
    }
    case 'metal': {
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1.2 * k;
      ctx.beginPath(); ctx.moveTo(...lerp(p0, p3, 0.25)); ctx.lineTo(...lerp(p1, p2, 0.25)); ctx.stroke();
      ctx.fillStyle = shade(s.color, light * 0.55);
      for (const [a, b] of [[p0, p2], [p1, p3], [p2, p0], [p3, p1]]) { const [x, y] = lerp(a, b, 0.12); ctx.beginPath(); ctx.arc(x, y, 0.9 * k, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case 'stone': case 'rust': case 'leaves': {
      const color = s.pattern === 'rust' ? '#8a4a24' : s.pattern === 'leaves' ? shade(s.color, light * 1.3) : shade(s.color, light * 0.7);
      ctx.fillStyle = color;
      ctx.globalAlpha = s.pattern === 'rust' ? 0.55 : 0.8;
      const xs = [p0[0], p1[0], p2[0], p3[0]]; const ys = [p0[1], p1[1], p2[1], p3[1]];
      const x0 = Math.min(...xs); const y0 = Math.min(...ys); const ww = Math.max(...xs) - x0; const hh = Math.max(...ys) - y0;
      const count = Math.min(40, Math.round((ww * hh) / (18 * k * k)) + 2);
      for (let i = 0; i < count; i++) {
        const x = x0 + noise(seed + i, 1) * ww; const y = y0 + noise(seed + i, 2) * hh;
        const r = (s.pattern === 'leaves' ? 1.6 : s.pattern === 'rust' ? 1.8 : 0.9) * k * (0.6 + noise(seed + i, 3));
        ctx.beginPath(); ctx.ellipse(x, y, r * 1.3, r, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'cloth': {
      ctx.strokeStyle = shade(s.color, light * 1.15); ctx.lineWidth = 0.5 * k; ctx.globalAlpha = 0.6;
      for (let i = 1; i < 6; i++) { const t = i / 6; ctx.beginPath(); ctx.moveTo(...lerp(p0, p1, t)); ctx.lineTo(...lerp(p3, p2, t)); ctx.stroke(); }
      ctx.globalAlpha = 1;
      break;
    }
    default: break;
  }
  ctx.restore();
  ctx.lineWidth = 1;
}

function sphere(ctx, s, c, cx, cy, k) {
  const r = (Math.min(s.w, s.d) / 2);
  const [x, y] = project([c[0], c[1], c[2] + r], cx, cy, k);
  const R = r * k;
  if (s.pattern === 'glow') { ctx.shadowColor = s.color; ctx.shadowBlur = 12 * k; }
  const g = ctx.createRadialGradient(x - R * 0.35, y - R * 0.4, R * 0.1, x, y, R);
  g.addColorStop(0, shade(s.color, 1.35)); g.addColorStop(0.6, s.color); g.addColorStop(1, shade(s.color, 0.55));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(x, y, R, R * (s.h / Math.max(1, Math.min(s.w, s.d))) * 1, 0, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  if (s.pattern !== 'plain' && s.pattern !== 'glow') {
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = s.pattern === 'rust' ? '#8a4a24' : shade(s.color, s.pattern === 'leaves' ? 1.3 : 0.7);
    for (let i = 0; i < 10; i++) { ctx.beginPath(); ctx.arc(x + (noise(i, s.x) - 0.5) * 2 * R, y + (noise(i, s.y + 1) - 0.5) * 2 * R, R * 0.14, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  return y - R;
}

function flame(ctx, s, c, cx, cy, k, time) {
  const [x, y] = project(c, cx, cy, k);
  const f = Math.sin(time * 12 + s.x) * 0.12;
  const h = s.h * k * (1 + f); const w = (s.w / 2) * k;
  ctx.shadowColor = s.color; ctx.shadowBlur = 14 * k;
  ctx.fillStyle = s.color;
  ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x - w * 0.4, y - h * 0.6, x, y - h); ctx.quadraticCurveTo(x + w * 0.4, y - h * 0.6, x + w, y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = shade(s.color, 1.6);
  ctx.beginPath(); ctx.moveTo(x - w * 0.45, y); ctx.quadraticCurveTo(x, y - h * (0.55 - f), x + w * 0.45, y); ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  return y - h;
}

/** A dashed outline around the selected shape (Object Studio). */
function outline(ctx, s, cx, cy, rot, k, time) {
  const hw = s.w / 2 + 1; const hd = s.d / 2 + 1;
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  const at = (x, y, z) => project(yaw([...yaw([x, y, 0], s.turn).slice(0, 2).map((q, j) => q + (j ? s.y : s.x)), z + s.z], rot), cx, cy, k);
  ctx.save();
  ctx.strokeStyle = '#e0a040'; ctx.lineWidth = 1.2; ctx.setLineDash([4, 3]); ctx.lineDashOffset = -time * 20;
  for (const z of [0, s.h]) {
    ctx.beginPath(); corners.forEach(([x, y], j) => (j ? ctx.lineTo(...at(x, y, z)) : ctx.moveTo(...at(x, y, z)))); ctx.closePath(); ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------ ready-made models

const B = (x, y, z, w, d, h, color, pattern = 'plain', extra = {}) => ({ type: 'box', x, y, z, w, d, h, color, pattern, ...extra });
const C = (x, y, z, w, d, h, color, pattern = 'plain', extra = {}) => ({ type: 'cylinder', x, y, z, w, d, h, color, pattern, ...extra });

/** A library of props to start from. `kind` is the object kind it suits. */
export const MODEL_PRESETS = {
  chest: { label: 'Chest', kind: 'chest', model: [B(0, 0, 0, 22, 14, 10, '#8b5a2b', 'wood'), B(0, 0, 10, 22, 14, 4, '#7a4a22', 'wood'), B(0, 7.5, 5, 4, 1, 6, '#d4ac0d', 'metal'), B(-7, 0, 10, 2, 14.6, 4.3, '#5a5a5a', 'metal'), B(7, 0, 10, 2, 14.6, 4.3, '#5a5a5a', 'metal')] },
  barrel: { label: 'Barrel', kind: 'decoration', model: [C(0, 0, 0, 16, 16, 3, '#8b5a2b', 'wood'), C(0, 0, 3, 17, 17, 2, '#4a4a4a', 'metal'), C(0, 0, 5, 17, 17, 10, '#8b5a2b', 'wood'), C(0, 0, 15, 17, 17, 2, '#4a4a4a', 'metal'), C(0, 0, 17, 16, 16, 3, '#8b5a2b', 'wood')] },
  crate: { label: 'Crate', kind: 'decoration', model: [B(0, 0, 0, 18, 18, 18, '#a0703a', 'wood'), B(0, 0, 18, 19, 19, 1.5, '#7a5228', 'wood')] },
  door: { label: 'Door', kind: 'door', model: [B(0, -2, 0, 28, 4, 36, '#7a4a22', 'wood'), B(-15, -2, 0, 3, 6, 38, '#5d5348', 'stone'), B(15, -2, 0, 3, 6, 38, '#5d5348', 'stone'), B(9, 0.8, 16, 2, 1, 3, '#f1c40f', 'metal')] },
  iron_door: { label: 'Iron gate', kind: 'door', model: [B(0, -2, 0, 28, 3, 36, '#4a4f55', 'metal'), B(0, -2, 0, 28, 4, 3, '#2b2f33', 'metal'), B(0, -2, 33, 28, 4, 3, '#2b2f33', 'metal')] },
  campfire: { label: 'Campfire', kind: 'shrine', model: [{ type: 'cylinder', x: 0, y: 0, z: 0, w: 22, d: 22, h: 3, color: '#6b6560', pattern: 'stone' }, B(0, 0, 3, 18, 3, 3, '#5a3d22', 'wood', { turn: 35 }), B(0, 0, 3, 18, 3, 3, '#5a3d22', 'wood', { turn: -35 }), { type: 'flame', x: 0, y: 0, z: 4, w: 12, d: 12, h: 18, color: '#e67e22' }] },
  bed: { label: 'Bed', kind: 'shrine', model: [B(0, 0, 0, 30, 16, 6, '#6b4a2b', 'wood'), B(2, 0, 6, 26, 15, 3, '#c0392b', 'cloth'), B(-11, 0, 6, 6, 13, 3, '#ecf0f1', 'cloth'), B(-15, 0, 0, 2, 16, 14, '#5a3d22', 'wood')] },
  lever: { label: 'Lever', kind: 'lever', model: [B(0, 0, 0, 10, 8, 6, '#7f8c8d', 'stone'), B(2, 0, 6, 2, 2, 14, '#5a3d22', 'wood', { turn: 0 }), { type: 'sphere', x: 2, y: 0, z: 19, w: 5, d: 5, h: 5, color: '#e05a4a' }] },
  sign: { label: 'Signpost', kind: 'sign', model: [B(0, 0, 0, 3, 3, 26, '#5a3d22', 'wood'), B(0, 2, 16, 18, 2, 10, '#a0703a', 'wood')] },
  statue: { label: 'Statue', kind: 'decoration', model: [B(0, 0, 0, 18, 18, 6, '#8a8f96', 'stone'), C(0, 0, 6, 10, 10, 16, '#aab7b8', 'stone'), { type: 'sphere', x: 0, y: 0, z: 22, w: 9, d: 9, h: 9, color: '#aab7b8', pattern: 'stone' }] },
  pillar: { label: 'Pillar', kind: 'decoration', model: [B(0, 0, 0, 16, 16, 4, '#8a8f96', 'stone'), C(0, 0, 4, 11, 11, 32, '#b8b0a0', 'stone'), B(0, 0, 36, 16, 16, 4, '#8a8f96', 'stone')] },
  tree: { label: 'Tree', kind: 'decoration', model: [C(0, 0, 0, 6, 6, 18, '#6b4a2b', 'wood'), { type: 'sphere', x: 0, y: 0, z: 14, w: 26, d: 26, h: 26, color: '#2e7d32', pattern: 'leaves' }] },
  pine: { label: 'Pine', kind: 'decoration', model: [C(0, 0, 0, 5, 5, 8, '#6b4a2b', 'wood'), { type: 'cone', x: 0, y: 0, z: 6, w: 24, d: 24, h: 18, color: '#1f5e3a', pattern: 'leaves' }, { type: 'cone', x: 0, y: 0, z: 18, w: 17, d: 17, h: 16, color: '#25704a', pattern: 'leaves' }] },
  rock: { label: 'Rock', kind: 'decoration', model: [{ type: 'pyramid', x: 0, y: 0, z: 0, w: 20, d: 16, h: 12, color: '#7a7268', pattern: 'stone', turn: 20 }, { type: 'pyramid', x: 6, y: 4, z: 0, w: 10, d: 10, h: 7, color: '#6b6560', pattern: 'stone', turn: 50 }] },
  table: { label: 'Table', kind: 'decoration', model: [B(-10, -6, 0, 2, 2, 12, '#5a3d22', 'wood'), B(10, -6, 0, 2, 2, 12, '#5a3d22', 'wood'), B(-10, 6, 0, 2, 2, 12, '#5a3d22', 'wood'), B(10, 6, 0, 2, 2, 12, '#5a3d22', 'wood'), B(0, 0, 12, 26, 16, 2, '#8b5a2b', 'wood')] },
  altar: { label: 'Altar', kind: 'shrine', model: [B(0, 0, 0, 26, 16, 4, '#6b6560', 'stone'), B(0, 0, 4, 20, 12, 10, '#8a8f96', 'stone'), B(0, 0, 14, 24, 14, 2, '#aab7b8', 'stone'), { type: 'sphere', x: 0, y: 0, z: 16, w: 6, d: 6, h: 6, color: '#85c1e9', pattern: 'glow' }] },
  well: { label: 'Well', kind: 'decoration', model: [C(0, 0, 0, 24, 24, 10, '#7a7268', 'stone'), C(0, 0, 9, 18, 18, 1.5, '#1f4e85', 'plain'), B(-11, 0, 10, 2, 2, 18, '#5a3d22', 'wood'), B(11, 0, 10, 2, 2, 18, '#5a3d22', 'wood'), { type: 'pyramid', x: 0, y: 0, z: 28, w: 28, d: 28, h: 10, color: '#7a2e1e', pattern: 'wood' }] },
  lamp: { label: 'Lamp post', kind: 'decoration', model: [B(0, 0, 0, 6, 6, 3, '#3b3f42', 'metal'), C(0, 0, 3, 2.5, 2.5, 28, '#3b3f42', 'metal'), B(0, 0, 31, 6, 6, 6, '#f9e79f', 'glow'), { type: 'pyramid', x: 0, y: 0, z: 37, w: 7, d: 7, h: 4, color: '#3b3f42', pattern: 'metal' }] },
  cauldron: { label: 'Cauldron', kind: 'decoration', model: [{ type: 'sphere', x: 0, y: 0, z: 0, w: 18, d: 18, h: 16, color: '#2b2d2f', pattern: 'metal' }, C(0, 0, 14, 14, 14, 1, '#5cc46a', 'glow')] },
  throne: { label: 'Throne', kind: 'decoration', model: [B(0, 0, 0, 18, 16, 8, '#7a1f2b', 'cloth'), B(-8, 0, 0, 3, 16, 30, '#d4ac0d', 'metal'), B(0, -7, 8, 18, 2, 4, '#d4ac0d', 'metal'), B(0, 7, 8, 18, 2, 4, '#d4ac0d', 'metal')] },
  terminal: { label: 'Terminal', kind: 'sign', model: [B(0, 0, 0, 14, 10, 18, '#4a4f55', 'metal'), B(0, 2, 18, 14, 6, 10, '#3b3f42', 'metal', { turn: 0 }), B(0, 5.2, 20, 10, 0.6, 6, '#5cc46a', 'glow')] },
  car_wreck: { label: 'Car wreck', kind: 'decoration', model: [B(0, 0, 3, 30, 15, 8, '#7a2e1e', 'rust'), B(-2, 0, 11, 16, 13, 6, '#6b2a1e', 'rust'), C(-9, -8, 0, 7, 3, 7, '#1b1b1b'), C(9, -8, 0, 7, 3, 7, '#1b1b1b'), C(-9, 8, 0, 7, 3, 7, '#1b1b1b'), C(9, 8, 0, 7, 3, 7, '#1b1b1b')] },
  fence: { label: 'Fence', kind: 'decoration', model: [B(-12, 0, 0, 3, 3, 16, '#6b4a2b', 'wood'), B(12, 0, 0, 3, 3, 16, '#6b4a2b', 'wood'), B(0, 0, 4, 28, 1.5, 3, '#8b5a2b', 'wood'), B(0, 0, 11, 28, 1.5, 3, '#8b5a2b', 'wood')] },
  bones: { label: 'Bone pile', kind: 'decoration', model: [B(-3, 2, 0, 14, 2, 2, '#e8e2cf', 'plain', { turn: 30 }), B(4, -2, 0, 12, 2, 2, '#e8e2cf', 'plain', { turn: -50 }), { type: 'sphere', x: 2, y: 4, z: 0, w: 7, d: 7, h: 7, color: '#e8e2cf' }] },
};

/** The model a fresh object of `kind` starts with. */
export function defaultModel(kind) {
  const hit = Object.values(MODEL_PRESETS).find((p) => p.kind === kind);
  return structuredClone((hit ?? MODEL_PRESETS.barrel).model);
}
