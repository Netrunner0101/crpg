// World Studio for the visual Creator:
// - the Tiles page: your own tiles (floor, wall, low obstacle, water, deep,
//   tree, doorway) with a color, surface pattern and height, and one-click
//   themes (dungeon, forest, wasteland, city, snow, volcanic), with a preview;
// - map tools: raise / lower ground (height levels and cliffs), a decor brush
//   (grass, flowers, rocks, bones, candles…) and the map's lighting.
import { TILE_KINDS, TILE_PATTERNS, TILE_THEMES, DECOR, LIGHTS } from '../../src/index.js';
import { IsoRenderer } from '../../src/render/index.js';

let preview = null; // the Tiles page preview renderer

/**
 * @param {object} ui  { h, options, P, creator(), save(), render(), changed() }
 */
export function worldUI(ui) {
  const { h, options } = ui;
  const P = () => ui.P();

  // ------------------------------------------------------------ Tiles page
  function tilesEditor() {
    const wrap = h('div', {},
      h('h2', {}, '🧱 Tiles'),
      h('p', { class: 'help' }, 'Your own terrain for the map painter. Each tile has a kind (what it does: walk on it, blocks, slows…), a color, a surface pattern and, for walls and obstacles, a height. Add a whole theme in one click, then change anything. New tiles appear in every map\'s Terrain palette.'));
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'sub' }, 'Add a theme'),
      h('div', { class: 'inline chips' }, ...Object.entries(TILE_THEMES).map(([id, t]) => h('button', { class: 'chip', title: t.tiles.map((x) => x.name).join(', '), onclick: () => {
        const added = ui.creator().addTheme(id);
        ui.changed(); ui.render();
        if (!added.length) alert(`You already have every ${t.label} tile.`);
      } }, `+ ${t.label}`)),
      h('button', { class: 'chip add', onclick: () => { ui.creator().tile({ name: 'New Tile', kind: 'floor', color: '#7a7268', pattern: 'stone' }); ui.changed(); ui.render(); } }, '+ Empty tile'))));

    const tiles = P().tiles ?? [];
    if (tiles.length) {
      const canvas = h('canvas', { class: 'mapcanvas' });
      const box = h('div', { class: 'canvasbox iso' }, canvas);
      wrap.append(h('div', { class: 'sub' }, 'Preview'), box);
      requestAnimationFrame(() => {
        preview?.destroy();
        preview = new IsoRenderer(canvas, { height: 300, panButton: 'right' });
        preview.setScene(previewScene());
        preview.fit();
      });
    }

    const rows = h('div', { class: 'rows' });
    tiles.forEach((t, i) => {
      const used = P().maps.filter((m) => m.rows.some((r) => r.includes(t.char))).map((m) => m.name);
      const set = (k, v, full = false) => { P().tiles[i][k] = v; ui.changed(); if (full) ui.render(); else if (preview) preview.setScene(previewScene()); };
      rows.append(h('div', { class: 'row' },
        h('code', { title: 'map character', class: 'tilechar', style: `color:${t.color}` }, t.char),
        h('input', { type: 'text', value: t.name, style: 'width:150px', oninput: (e) => set('name', e.target.value) }),
        h('select', { onchange: (e) => set('kind', e.target.value, true) }, options(Object.entries(TILE_KINDS).map(([k, v]) => [k, v.label]), t.kind)),
        h('input', { type: 'color', value: t.color, oninput: (e) => set('color', e.target.value) }),
        h('select', { onchange: (e) => set('pattern', e.target.value) }, options(Object.entries(TILE_PATTERNS), t.pattern)),
        ['wall', 'low'].includes(t.kind) ? h('label', { class: 'dim' }, 'height ',
          h('input', { type: 'range', min: 0.2, max: 2, step: 0.05, value: t.height ?? (t.kind === 'low' ? 0.45 : 1), oninput: (e) => set('height', Number(e.target.value)) })) : null,
        h('small', { class: 'dim grow' }, used.length ? `on ${used.join(', ')}` : 'not used yet'),
        h('button', { class: 'danger', onclick: () => {
          if (used.length && !confirm(`"${t.name}" is painted on ${used.join(', ')}. Remove it? Those tiles become floor.`)) return;
          for (const m of P().maps) m.rows = m.rows.map((r) => r.split(t.char).join('.'));
          P().tiles.splice(i, 1); ui.changed(); ui.render();
        } }, 'Remove')));
    });
    if (!tiles.length) rows.append(h('p', { class: 'empty' }, 'No tiles of your own yet: add a theme above.'));
    wrap.append(h('div', { class: 'sub' }, 'Your tiles'), rows);
    return wrap;
  }

  /** A strip of 2×2 patches, one per custom tile, on a floor. */
  function previewScene() {
    const pal = ui.creator().palette();
    const tiles = (P().tiles ?? []).map((t) => pal[t.char]).filter(Boolean);
    const floor = pal['.'];
    const cols = Math.max(1, Math.ceil(Math.sqrt(tiles.length)));
    const rows = Math.max(1, Math.ceil(tiles.length / cols));
    const W = cols * 3 + 1; const H = rows * 3 + 1;
    return {
      mapId: 'tiles-preview', name: 'Tiles', width: W, height: H,
      tileAt: (x, y) => {
        if (x < 1 || y < 1 || (x - 1) % 3 === 2 || (y - 1) % 3 === 2) return floor;
        return tiles[Math.floor((y - 1) / 3) * cols + Math.floor((x - 1) / 3)] ?? floor;
      },
      entities: [], overlays: [], focus: null, eyes: null, path: null, decor: [],
    };
  }

  // ------------------------------------------------------------ map tools
  /** Toolbars for ground height and decor. `tool` and `setTool` come from the map editor. */
  function mapToolbars(tool, setTool, toolBtn) {
    const sizes = (t) => [1, 2, 3].map((n) => toolBtn(`${n * 2 - 1}×${n * 2 - 1}`, t.size === n, () => setTool({ ...t, size: n }), { title: 'Brush size' }));
    const height = h('div', { class: 'toolbar' }, h('b', { class: 'tlabel' }, 'Height'));
    const ht = tool.mode === 'height' ? tool : { mode: 'height', op: 'raise', level: 1, size: 1 };
    for (const [op, label, title] of [['raise', '▲ Raise', 'Click or drag: ground goes up one level (cliffs appear at the edges)'], ['lower', '▼ Lower', 'Ground goes down one level'], ['set', '⇵ Set level', 'Paint one exact level'], ['flat', '▭ Flatten', 'Back to level 0']]) {
      height.append(toolBtn(label, tool.mode === 'height' && tool.op === op, () => setTool({ ...ht, mode: 'height', op }), { title }));
    }
    if (tool.mode === 'height') {
      if (tool.op === 'set') height.append(h('label', { class: 'dim' }, 'level ', h('input', { type: 'number', min: 0, max: 9, value: tool.level, style: 'width:54px', oninput: (e) => { tool.level = Math.max(0, Math.min(9, Number(e.target.value) || 0)); } })));
      height.append(h('span', { class: 'sep' }), ...sizes(tool), h('small', { class: 'dim' }, ' Walkers can climb 1 level at a time; higher steps are cliffs.'));
    }
    const decor = h('div', { class: 'toolbar' }, h('b', { class: 'tlabel' }, 'Decor'));
    const dt = tool.mode === 'decor' ? tool : { mode: 'decor', k: 'grass', size: 2, density: 50 };
    for (const [k, label] of Object.entries(DECOR)) decor.append(toolBtn(label, tool.mode === 'decor' && tool.k === k, () => setTool({ ...dt, mode: 'decor', k })));
    decor.append(toolBtn('⌫ Erase decor', tool.mode === 'decor' && tool.k === '', () => setTool({ ...dt, mode: 'decor', k: '' })));
    if (tool.mode === 'decor') {
      decor.append(h('span', { class: 'sep' }), ...sizes(tool),
        tool.k ? h('label', { class: 'dim' }, ' density ', h('input', { type: 'range', min: 10, max: 100, step: 10, value: tool.density, oninput: (e) => { tool.density = Number(e.target.value); } })) : null);
    }
    return [height, decor];
  }

  /** The map's lighting preset, for the map form. */
  function lightField(m, onChange) {
    return h('div', { class: 'field' }, h('label', {}, 'Lighting'),
      h('select', { onchange: (e) => { if (e.target.value === 'day') delete m.light; else m.light = e.target.value; onChange(); } },
        options(Object.entries(LIGHTS).map(([k, v]) => [k, v.label]), m.light ?? 'day')));
  }

  /** Apply a height or decor brush at cell `c`. Returns true when something changed. */
  function applyBrush(m, c, tool) {
    const H = m.rows.length; const W = (m.rows[0] ?? '').length;
    const r = (tool.size ?? 1) - 1;
    const cells = [];
    for (let y = c.y - r; y <= c.y + r; y++) for (let x = c.x - r; x <= c.x + r; x++) if (x >= 0 && y >= 0 && x < W && y < H) cells.push({ x, y });
    if (tool.mode === 'height') {
      const grid = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => {
        const ch = m.heights?.[y]?.[x]; return ch >= '0' && ch <= '9' ? Number(ch) : 0;
      }));
      for (const { x, y } of cells) {
        const v = grid[y][x];
        grid[y][x] = tool.op === 'raise' ? Math.min(9, v + 1) : tool.op === 'lower' ? Math.max(0, v - 1) : tool.op === 'set' ? tool.level : 0;
      }
      m.heights = grid.map((row) => row.join(''));
      if (!m.heights.some((row) => /[1-9]/.test(row))) delete m.heights;
      return true;
    }
    if (tool.mode === 'decor') {
      const here = new Set(cells.map(({ x, y }) => `${x},${y}`));
      if (!tool.k) { m.decor = (m.decor ?? []).filter((d) => !here.has(`${d.x},${d.y}`)); return true; }
      m.decor ??= [];
      for (const { x, y } of cells) {
        if (Math.random() * 100 >= (tool.density ?? 50) && cells.length > 1) continue;
        if (m.decor.some((d) => d.x === x && d.y === y && d.k === tool.k)) continue;
        m.decor.push({ x, y, k: tool.k });
      }
      return true;
    }
    return false;
  }

  const dispose = () => { preview?.destroy(); preview = null; };
  return { tilesEditor, mapToolbars, lightField, applyBrush, dispose };
}
