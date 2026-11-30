// Object Studio for the visual Creator: build a prop from simple 3D shapes
// (box, cylinder, ball, cone, pyramid, ramp, flame), each with a position,
// size, turn, color and surface pattern. A live isometric preview can be
// turned and zoomed; drag in it to move the selected shape (Shift: up/down).
// It edits spec.model (see src/render/model.js). What an object DOES (chest,
// door, trap...) is still chosen in the form above; this is only its look.
import { drawModel, MODEL_PRESETS, SHAPES, PATTERNS, normalizeShape } from '../../src/render/model.js';

const FIELDS = [
  ['x', 'X', 'left/right on the tile (-16 to 16)'], ['y', 'Y', 'front/back on the tile (-16 to 16)'], ['z', 'Lift', 'how high it floats'],
  ['w', 'Width', ''], ['d', 'Depth', ''], ['h', 'Height', ''], ['turn', 'Turn°', ''],
];
const NEW_SHAPE = {
  box: { w: 12, d: 12, h: 12, color: '#a0703a', pattern: 'wood' },
  cylinder: { w: 12, d: 12, h: 14, color: '#8a8f96', pattern: 'metal' },
  sphere: { w: 10, d: 10, h: 10, color: '#aab7b8', pattern: 'plain' },
  cone: { w: 14, d: 14, h: 16, color: '#2e7d32', pattern: 'leaves' },
  pyramid: { w: 14, d: 14, h: 12, color: '#7a7268', pattern: 'stone' },
  wedge: { w: 14, d: 14, h: 8, color: '#7a2e1e', pattern: 'wood' },
  flame: { w: 10, d: 10, h: 16, color: '#e67e22', pattern: 'plain' },
};

let loop = null;

/**
 * @param {object} ui  { h, options, spec, onChange() }
 */
export function modelStudio(ui) {
  const { h, options, spec } = ui;
  const state = { rot: 0, zoom: 3.2, sel: 0 };
  const model = () => spec.model ?? [];

  const wrap = h('div', { class: 'studio' });
  const canvas = h('canvas', { width: 300, height: 300, class: 'studiocanvas', title: 'Drag to move the selected shape (Shift: up/down); click a shape to select it; wheel zooms' });
  const list = h('div', { class: 'rows' });
  const right = h('div', { class: 'studiocontrols' });

  // ------------------------------------------------------------ preview
  const center = () => ({ cx: canvas.width / 2, cy: canvas.height * 0.62 });
  function draw(time) {
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const { cx, cy } = center();
    const k = state.zoom;
    // the tile the object stands on, and its neighbours
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const tx = cx + (i - j) * 32 * k; const ty = cy + (i + j) * 16 * k;
      ctx.fillStyle = i === 0 && j === 0 ? '#3a3029' : '#26201b';
      ctx.beginPath(); ctx.moveTo(tx, ty - 16 * k); ctx.lineTo(tx + 32 * k, ty); ctx.lineTo(tx, ty + 16 * k); ctx.lineTo(tx - 32 * k, ty); ctx.closePath(); ctx.fill();
    }
    if (model().length) drawModel(ctx, model(), cx, cy, { rot: state.rot, time, scale: k, selected: state.sel });
    else { ctx.fillStyle = '#8a7f70'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('No model: the simple look is used', cx, cy - 60); ctx.textAlign = 'start'; }
  }
  function tick(ts) {
    if (!canvas.isConnected) { loop = null; return; }
    draw(ts / 1000);
    loop = requestAnimationFrame(tick);
  }
  if (loop) cancelAnimationFrame(loop);
  loop = requestAnimationFrame(tick);

  // screen → tile space, undoing the view turn
  const toLocal = (dx, dy) => {
    const k = state.zoom;
    const u = (dy / k) + (dx / k) / 2; const v = (dy / k) - (dx / k) / 2;
    const a = (-state.rot * Math.PI) / 180;
    return [u * Math.cos(a) - v * Math.sin(a), u * Math.sin(a) + v * Math.cos(a)];
  };
  const toScreen = (s) => {
    const a = (state.rot * Math.PI) / 180; const { cx, cy } = center(); const k = state.zoom;
    const x = s.x * Math.cos(a) - s.y * Math.sin(a); const y = s.x * Math.sin(a) + s.y * Math.cos(a);
    return [cx + (x - y) * k, cy + ((x + y) / 2 - (s.z ?? 0) - (s.h ?? 0) / 2) * k];
  };
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    const px = (e.clientX - r.left) * (canvas.width / r.width); const py = (e.clientY - r.top) * (canvas.height / r.height);
    // pick the shape whose middle is closest to the click
    let best = -1; let bd = 26 * state.zoom;
    model().forEach((s, i) => { const [x, y] = toScreen(normalizeShape(s)); const d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = i; } });
    if (best >= 0 && best !== state.sel) { state.sel = best; drawList(); }
    const s = model()[state.sel];
    if (!s) return;
    drag = { x: e.clientX, y: e.clientY, start: { x: s.x ?? 0, y: s.y ?? 0, z: s.z ?? 0 }, shift: e.shiftKey };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const s = model()[state.sel];
    const r = canvas.getBoundingClientRect(); const sc = canvas.width / r.width;
    const dx = (e.clientX - drag.x) * sc; const dy = (e.clientY - drag.y) * sc;
    if (drag.shift || e.shiftKey) s.z = Math.max(0, Math.round((drag.start.z - dy / state.zoom) * 2) / 2);
    else {
      const [du, dv] = toLocal(dx, dy);
      s.x = Math.round((drag.start.x + du) * 2) / 2; s.y = Math.round((drag.start.y + dv) * 2) / 2;
    }
    syncRow();
  });
  canvas.addEventListener('pointerup', () => { if (drag) { drag = null; ui.onChange(); } });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); state.zoom = Math.max(1.5, Math.min(6, state.zoom - Math.sign(e.deltaY) * 0.3)); }, { passive: false });

  const rotOut = h('span', { class: 'dim' }, '0°');
  const rotInput = h('input', { type: 'range', min: 0, max: 359, step: 1, value: 0, oninput: (e) => { state.rot = Number(e.target.value); rotOut.textContent = `${state.rot}°`; } });
  const turnBy = (d) => { state.rot = (state.rot + d + 360) % 360; rotInput.value = state.rot; rotOut.textContent = `${state.rot}°`; };
  const left = h('div', { class: 'studioleft' },
    canvas,
    h('div', { class: 'inline' }, h('button', { onclick: () => turnBy(-45) }, '⟲'), rotInput, h('button', { onclick: () => turnBy(45) }, '⟳'), rotOut),
    h('small', { class: 'dim' }, 'Turn the view to check every side. In the game the model faces like the front-right view (0°). Drag to move the selected shape; hold Shift to lift it.'),
  );

  // ------------------------------------------------------------ shapes
  function change(full = false) { ui.onChange(); if (full) drawList(); }
  const syncRow = () => {
    const row = list.children[state.sel];
    if (!row) return;
    for (const inp of row.querySelectorAll('input[data-k]')) inp.value = model()[state.sel][inp.dataset.k] ?? 0;
  };

  function drawList() {
    list.replaceChildren(...model().map((raw, i) => {
      const s = normalizeShape(raw);
      const row = h('div', { class: `row shaperow${i === state.sel ? ' sel' : ''}`, onclick: () => { if (state.sel !== i) { state.sel = i; drawList(); } } },
        h('select', { onchange: (e) => { model()[i].type = e.target.value; change(true); } }, options(Object.entries(SHAPES), s.type)),
        h('input', { type: 'color', value: s.color, oninput: (e) => { model()[i].color = e.target.value; change(); } }),
        h('select', { onchange: (e) => { model()[i].pattern = e.target.value; change(); } }, options(Object.entries(PATTERNS), s.pattern)),
        ...FIELDS.map(([k, label, tip]) => h('label', { class: 'dim numlabel', title: tip }, label,
          h('input', { type: 'number', step: k === 'turn' ? 15 : 0.5, value: s[k], 'data-k': k, style: 'width:50px',
            oninput: (e) => { model()[i][k] = e.target.value === '' ? 0 : Number(e.target.value); change(); } }))),
        h('button', { title: 'Duplicate', onclick: (e) => { e.stopPropagation(); const c = structuredClone(model()[i]); c.x = (c.x ?? 0) + 4; model().splice(i + 1, 0, c); state.sel = i + 1; change(true); } }, '⧉'),
        h('button', { class: 'danger', title: 'Delete', onclick: (e) => { e.stopPropagation(); model().splice(i, 1); if (!model().length) delete spec.model; state.sel = Math.max(0, i - 1); change(true); } }, '🗑'));
      return row;
    }));
  }

  const groups = {};
  for (const [id, p] of Object.entries(MODEL_PRESETS)) (groups[p.kind] ??= []).push([id, p]);
  right.append(
    h('div', { class: 'sub' }, 'Start from'),
    h('div', { class: 'inline chips' }, ...Object.entries(MODEL_PRESETS).map(([, p]) => h('button', { class: 'chip', title: `suits: ${p.kind}`, onclick: () => {
      if (model().length && !confirm(`Replace this model with "${p.label}"?`)) return;
      spec.model = structuredClone(p.model); state.sel = 0; change(true);
    } }, p.label))),
    h('div', { class: 'sub' }, 'Add a shape'),
    h('div', { class: 'inline chips' }, ...Object.entries(SHAPES).map(([type, label]) => h('button', { class: 'chip add', onclick: () => {
      const top = model().reduce((m, s) => Math.max(m, normalizeShape(s).z + normalizeShape(s).h), 0);
      (spec.model ??= []).push({ type, x: 0, y: 0, z: top, ...NEW_SHAPE[type] });
      state.sel = model().length - 1; change(true);
    } }, `+ ${label}`))),
    h('div', { class: 'sub' }, 'Shapes (click one to select it; it is outlined in the preview)'),
    list,
    h('div', { class: 'inline' },
      h('button', { onclick: () => { if (confirm('Remove the model and use the simple look?')) { delete spec.model; change(true); } } }, '↺ Simple look (no model)')),
    h('details', {}, h('summary', {}, 'The model data'), h('div', { class: 'preview' }, JSON.stringify(spec.model ?? '(none)', null, 1))),
  );
  drawList();
  wrap.append(left, right);
  return wrap;
}
