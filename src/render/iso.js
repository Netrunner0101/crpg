/**
 * Isometric math and tile looks. Pure functions, no DOM, so they can be
 * tested in Node and shared by the game and the Creator.
 *
 * The engine's grid stays square; isometric is only a way of drawing it.
 * Tiles are 2:1 diamonds (TILE_W × TILE_H). Grid (x, y) maps to the screen as
 *
 *     screenX = (x - y) * TILE_W / 2
 *     screenY = (x + y) * TILE_H / 2
 *
 * so +x runs down-right and +y runs down-left, like UnderRail.
 */
export const TILE_W = 64;
export const TILE_H = 32;
export const WALL_H = 40; // height of a full wall block in pixels

/** Grid → screen (the top corner of the tile's diamond, before camera). */
export function toScreen(x, y, tw = TILE_W, th = TILE_H) {
  return { x: (x - y) * (tw / 2), y: (x + y) * (th / 2) };
}

/** Screen → fractional grid position (inverse of toScreen, measured from the diamond's top corner). */
export function toGrid(sx, sy, tw = TILE_W, th = TILE_H) {
  const a = sx / (tw / 2);
  const b = sy / (th / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** Screen → the tile under that point. */
export function pickTile(sx, sy, tw = TILE_W, th = TILE_H) {
  // the diamond of tile (x, y) has its top corner at toScreen(x, y); its centre is half a tile lower
  const g = toGrid(sx, sy, tw, th);
  return { x: Math.floor(g.x), y: Math.floor(g.y) };
}

/** Pixel bounds of a w×h map in screen space (before camera). */
export function mapBounds(w, h, tw = TILE_W, th = TILE_H) {
  return { left: -h * (tw / 2), right: w * (tw / 2), top: -WALL_H, bottom: (w + h) * (th / 2) };
}

/**
 * How a tile should be drawn: 'flat' ground, a raised 'block' (walls, rock),
 * a 'tree', 'water', a 'doorway' (an arch you walk through), or 'void'.
 * Explicit ids win; otherwise the tile's passable/opaque flags decide, so any
 * custom tile from any module gets a sensible look with no art.
 */
export function tileStyle(tile) {
  if (!tile || tile.id === 'void') return { kind: 'void' };
  if (tile.iso) return { kind: 'flat', ...tile.iso };
  const id = String(tile.id ?? '');
  if (/tree|forest|bush/.test(id)) return { kind: 'tree', height: 1 };
  if (/deep_water|lava|chasm|pit/.test(id)) return { kind: 'water', depth: 6 };
  if (/water|river|swamp/.test(id)) return { kind: 'water', depth: 3 };
  if (/door|gate|arch/.test(id) && tile.passable !== false) return { kind: 'doorway' };
  if (/exit|stairs/.test(id)) return { kind: 'flat', marker: 'exit' };
  if (tile.passable === false && tile.opaque) return { kind: 'block', height: /rock|cliff|cave/.test(id) ? 1.15 : 1 };
  if (tile.passable === false) return { kind: 'block', height: 0.45 }; // a low obstacle: fence, rubble, locked thing
  if (tile.opaque) return { kind: 'doorway' };
  return { kind: 'flat' };
}

// ------------------------------------------------------------ colors

export function parseColor(c) {
  const s = String(c ?? '#777777').trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16));
  m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  return [119, 119, 119];
}

/** Multiply a color's brightness (0.5 = darker, 1.3 = lighter), returning #rrggbb. */
export function shade(c, k) {
  const [r, g, b] = parseColor(c).map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Stable small noise in [0, 1) per tile, for texture variation without art. */
export function noise(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Painter's-algorithm order: everything that stands up (blocks, trees,
 * creatures) is drawn back to front by x + y, so nearer things cover
 * farther ones. Ties: lower x first, then terrain before creatures.
 */
export function depthKey(x, y, layer = 0) {
  return (x + y) * 1000 + x * 2 + layer;
}

/**
 * Should a wall at (wx, wy) be faded because it hides `focus`? True when the
 * wall is in front of the focus (larger x + y) and overlaps it on screen.
 */
export function occludes(wx, wy, fx, fy, reach = 3) {
  const d = (wx + wy) - (fx + fy);
  if (d < 1 || d > reach) return false;
  return Math.abs((wx - wy) - (fx - fy)) <= 2 && wx >= fx && wy >= fy;
}

/**
 * Tiles the party can see right now: within `radius` and with line of sight
 * from any of `eyes`. `opaqueAt(x, y)` says whether a tile blocks sight.
 */
export function visibleTiles(eyes, radius, width, height, opaqueAt) {
  const seen = new Set();
  for (const e of eyes) {
    for (let y = Math.max(0, e.y - radius); y <= Math.min(height - 1, e.y + radius); y++) {
      for (let x = Math.max(0, e.x - radius); x <= Math.min(width - 1, e.x + radius); x++) {
        const dx = x - e.x; const dy = y - e.y;
        if (dx * dx + dy * dy > radius * radius + radius) continue;
        if (lineClear(e, { x, y }, opaqueAt)) seen.add(`${x},${y}`);
      }
    }
  }
  return seen;
}

/** Bresenham; the end tile itself may be opaque (you can see a wall). */
function lineClear(a, b, opaqueAt) {
  let x0 = a.x; let y0 = a.y;
  const dx = Math.abs(b.x - x0); const dy = -Math.abs(b.y - y0);
  const sx = x0 < b.x ? 1 : -1; const sy = y0 < b.y ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (x0 === b.x && y0 === b.y) return true;
    if (!(x0 === a.x && y0 === a.y) && opaqueAt(x0, y0)) return false;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/**
 * Keyboard directions in the isometric view are screen-relative:
 * "up" walks toward the top of the screen, which is grid (-1, -1).
 * Without diagonal movement, the nearest straight grid step is used.
 */
export function isoDirection(dx, dy, diagonal = true) {
  // screen vector → grid vector: rotate 45°
  const gx = Math.sign(dx + dy);
  const gy = Math.sign(dy - dx);
  if (diagonal || gx === 0 || gy === 0) return [gx, gy];
  return dx !== 0 ? [gx, 0] : [0, gy];
}
