// Character & Enemy Studio for the visual Creator: build how a character or
// creature looks, from parts, sliders and colors, with a large animated
// preview you can turn around. It edits spec.look (see src/render/look.js);
// blank fields stay "automatic" (guessed from the name and tags).
import {
  resolveLook, randomLook, LOOK_PRESETS, BODIES, BUILDS, HAIR_STYLES, HEADGEAR, GEAR, EXTRAS, EARS, SLIDERS,
} from '../../src/render/look.js';
import { drawFigure, shadowSize } from '../../src/render/figure.js';
import { shade } from '../../src/render/iso.js';

const LABEL = {
  body: { humanoid: 'Person', small: 'Small person', large: 'Big brute', skeleton: 'Skeleton', beast: 'Beast (4 legs)', critter: 'Critter', insect: 'Bug', blob: 'Blob / slime' },
  build: { slim: 'Slim', normal: 'Normal', broad: 'Broad' },
  hairStyle: { none: 'Bald', short: 'Short', long: 'Long', ponytail: 'Ponytail', spiky: 'Spiky', mohawk: 'Mohawk' },
  headgear: { none: 'Nothing', hood: 'Hood', helmet: 'Helmet', crown: 'Crown', horns: 'Horned helm', hat: 'Wizard hat', bandana: 'Bandana', gasmask: 'Gas mask', goggles: 'Goggles', beanie: 'Beanie', facewrap: 'Face wrap' },
  gear: { pads: 'Shoulder pads', vest: 'Armored vest', bandolier: 'Bandolier', backpack: 'Backpack' },
  extras: { wings: 'Wings', tail: 'Tail', spikes: 'Spikes', horns: 'Horns', tusks: 'Tusks', glow: 'Glowing eyes' },
  ears: { round: 'Round', pointy: 'Pointy' },
};
const PEOPLE = ['humanoid', 'small', 'large', 'skeleton'];
const VIEWS = [
  { label: 'front right', facing: 1, back: false },
  { label: 'front left', facing: -1, back: false },
  { label: 'back left', facing: -1, back: true },
  { label: 'back right', facing: 1, back: true },
];
const ANIMS = { idle: 'Idle', walk: 'Walk', attack: 'Attack', hit: 'Hit' };
const SWATCHES = {
  skin: ['#f3d2b3', '#e0b48a', '#c68e5e', '#a0673f', '#6e4428', '#9aa37a', '#7a9a4a', '#5f7d3a', '#8a2a22', '#3f7a6a', '#8a8f96', '#e8e2cf'],
  hair: ['#2b1d14', '#5a3a22', '#8a5a2b', '#c9a15a', '#d8d0c0', '#7a2e1e', '#1b1b1b', '#c0392b', '#2e5d8a', '#5cc46a'],
  outfit: ['#3a6ea5', '#2e5d8a', '#7a1f2b', '#3f6b3a', '#5b3f8c', '#6b4a2b', '#8a8f96', '#2f3a2f', '#7a6a4f', '#e8e2cf', '#4f5a3a', '#1b1b1b'],
  trim: ['#c0392b', '#e2b33c', '#2b2018', '#d4ac0d', '#8a3324', '#2e5d8a', '#e8e2cf', '#5a3d22'],
  eyes: ['#1b1b1b', '#2e5d8a', '#3f6b3a', '#6b4a2b', '#f1c40f', '#e05a4a', '#85c1e9', '#f39c12'],
  accent: ['#552222', '#1b1b1b', '#3f7a6a', '#5a3a22', '#8a8f96', '#5b3f8c', '#c0392b', '#d8d0c0'],
};

// one animation loop for the open studio
let loop = null;

/**
 * @param {object} ui  { h, options, spec, kind: 'character'|'enemy', gear(): {weapon, shield}, onChange(rerenderNav) }
 */
export function lookStudio(ui) {
  const { h, options, spec } = ui;
  const state = { view: 0, anim: 'idle', zoom: 3 };
  const look = () => (spec.look ??= {});
  const resolved = () => resolveLook({ name: spec.name, template: spec.id, color: spec.color, tags: String(spec.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean), kind: ui.kind, look: spec.look });

  const wrap = h('div', { class: 'studio' });
  const big = h('canvas', { width: 300, height: 330, class: 'studiocanvas', title: 'Drag sideways to turn' });
  const small = h('canvas', { width: 110, height: 110, class: 'studiosmall', title: 'Size on the map' });
  const controls = h('div', { class: 'studiocontrols' });

  // ------------------------------------------------------------ preview
  function draw(time) {
    const L = resolved();
    const v = VIEWS[state.view];
    const { weapon, shield } = ui.gear();
    for (const [cv, zoom, floor] of [[big, state.zoom, true], [small, 1.4, false]]) {
      const ctx = cv.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      const cx = cv.width / 2; const cy = cv.height * (floor ? 0.8 : 0.78);
      if (floor) {
        // a few iso floor diamonds under the figure
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
          if (Math.abs(i) + Math.abs(j) > 3) continue;
          const tx = cx + (i - j) * 32 * zoom / 2.2; const ty = cy + (i + j) * 16 * zoom / 2.2;
          ctx.fillStyle = (i + j) % 2 ? '#2a231e' : '#312923';
          ctx.beginPath(); ctx.moveTo(tx, ty - 8 * zoom / 1.1); ctx.lineTo(tx + 16 * zoom / 1.1, ty); ctx.lineTo(tx, ty + 8 * zoom / 1.1); ctx.lineTo(tx - 16 * zoom / 1.1, ty); ctx.closePath(); ctx.fill();
        }
      }
      ctx.translate(cx, cy); ctx.scale(zoom, zoom);
      const [sw, sh] = shadowSize(L);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(0, 0, sw * (L.height ?? 1), sh, 0, 0, Math.PI * 2); ctx.fill();
      drawFigure(ctx, L, 0, 0, { facing: v.facing, back: v.back, anim: state.anim, time, weapon, shield });
    }
  }
  function tick(ts) {
    if (!big.isConnected) { loop = null; return; }
    draw(ts / 1000);
    loop = requestAnimationFrame(tick);
  }
  if (loop) cancelAnimationFrame(loop);
  loop = requestAnimationFrame(tick);

  // drag to turn
  let dragX = null;
  big.addEventListener('pointerdown', (e) => { dragX = e.clientX; big.setPointerCapture(e.pointerId); });
  big.addEventListener('pointermove', (e) => {
    if (dragX === null || Math.abs(e.clientX - dragX) < 40) return;
    turn(e.clientX > dragX ? 1 : -1); dragX = e.clientX;
  });
  big.addEventListener('pointerup', () => { dragX = null; });
  big.addEventListener('wheel', (e) => { e.preventDefault(); state.zoom = Math.max(1.5, Math.min(4.5, state.zoom - Math.sign(e.deltaY) * 0.25)); }, { passive: false });

  const viewLabel = h('span', { class: 'dim' }, VIEWS[0].label);
  function turn(d) { state.view = (state.view + d + VIEWS.length) % VIEWS.length; viewLabel.textContent = VIEWS[state.view].label; }
  const animBtns = Object.entries(ANIMS).map(([k, label]) => h('button', { class: `chip tool${state.anim === k ? ' sel' : ''}`, onclick: (e) => {
    state.anim = k; for (const b of animBtns) b.classList.toggle('sel', b === e.currentTarget);
  } }, label));

  const left = h('div', { class: 'studioleft' },
    big,
    h('div', { class: 'inline' }, h('button', { onclick: () => turn(-1), title: 'Turn left' }, '⟲'), viewLabel, h('button', { onclick: () => turn(1), title: 'Turn right' }, '⟳'),
      h('span', { class: 'sep' }), ...animBtns),
    h('div', { class: 'inline' }, small, h('small', { class: 'dim' }, 'On the map. Drag the big view to turn it; the mouse wheel zooms.')),
  );

  // ------------------------------------------------------------ controls
  function changed(full = false) { ui.onChange(); if (full) drawControls(); }
  function setField(k, v) {
    if (v === '' || v === undefined || v === null || (Array.isArray(v) && !v.length && !['gear', 'extras'].includes(k))) delete look()[k];
    else look()[k] = v;
    if (!Object.keys(look()).length) delete spec.look;
  }

  const chips = (key, list, { multi = false, labels = LABEL[key] ?? {} } = {}) => {
    const cur = resolved()[key];
    const set = new Set(multi ? cur ?? [] : [cur]);
    const explicit = spec.look?.[key] !== undefined;
    return h('div', { class: 'inline chips' }, ...list.map((v) => h('button', {
      class: `chip tool${set.has(v) ? ' sel' : ''}${set.has(v) && !explicit ? ' auto' : ''}`,
      onclick: () => {
        if (multi) {
          const next = new Set(resolved()[key] ?? []);
          if (next.has(v)) next.delete(v); else next.add(v);
          setField(key, [...next]);
        } else setField(key, v);
        changed(true);
      },
    }, labels[v] ?? v)));
  };

  const colorRow = (key, label) => {
    const L = resolved();
    const val = L[key] ?? (key === 'accent' ? shade(L.skin, 0.62) : '#888888');
    const input = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(val) ? val : '#888888',
      oninput: (e) => { setField(key, e.target.value); changed(); } });
    return h('div', { class: 'colorrow' },
      h('label', {}, label, spec.look?.[key] === undefined ? h('small', { class: 'dim' }, ' (auto)') : null),
      input,
      ...(SWATCHES[key] ?? []).map((c) => h('button', { class: 'swatch', style: `background:${c}`, title: c, onclick: () => { setField(key, c); changed(true); } })),
      spec.look?.[key] !== undefined ? h('button', { class: 'linkish', title: 'Back to automatic', onclick: () => { setField(key, ''); changed(true); } }, '↺') : null);
  };

  const slider = (key) => {
    const def = SLIDERS[key];
    const out = h('span', { class: 'dim' });
    const val = resolved()[key];
    out.textContent = `${Math.round(val * 100)}%`;
    return h('div', { class: 'sliderrow' }, h('label', {}, def.label),
      h('input', { type: 'range', min: def.min, max: def.max, step: def.step, value: val,
        oninput: (e) => { setField(key, Number(e.target.value)); out.textContent = `${Math.round(Number(e.target.value) * 100)}%`; changed(); } }),
      out);
  };

  const toggle = (key, label) => h('label', { class: 'inline' },
    h('input', { type: 'checkbox', checked: !!resolved()[key], onchange: (e) => { setField(key, e.target.checked); changed(true); } }), label);

  function drawControls() {
    const L = resolved();
    const people = PEOPLE.includes(L.body);
    const groups = {};
    for (const [id, p] of Object.entries(LOOK_PRESETS)) (groups[p.group] ??= []).push([id, p]);
    controls.replaceChildren(...[
      h('div', { class: 'sub' }, 'Start from'),
      ...Object.entries(groups).map(([g, list]) => h('div', { class: 'inline chips' }, h('small', { class: 'dim grp' }, g),
        ...list.map(([id, p]) => h('button', { class: 'chip', onclick: () => { spec.look = structuredClone(p.look); changed(true); } }, p.label)))),
      h('div', { class: 'inline' },
        h('button', { onclick: () => { spec.look = randomLook(Math.random, { body: L.body }); changed(true); } }, '🎲 Randomize'),
        h('button', { onclick: () => { spec.look = randomLook(Math.random, { body: BODIES[Math.floor(Math.random() * BODIES.length)] }); changed(true); } }, '🎲 Surprise me'),
        h('button', { onclick: () => { if (confirm('Forget every choice and go back to the automatic look (guessed from the name)?')) { delete spec.look; changed(true); } } }, '↺ Automatic')),

      h('div', { class: 'sub' }, 'Body'),
      chips('body', BODIES),
      people ? chips('build', BUILDS) : null,
      ...Object.keys(SLIDERS).filter((k) => people || k === 'height' || k === 'width').map(slider),
      colorRow('skin', people ? 'Skin' : 'Fur, scales or slime'),
      colorRow('eyes', 'Eyes'),

      people ? h('div', { class: 'sub' }, 'Head') : null,
      people ? chips('hairStyle', HAIR_STYLES) : null,
      people && L.hairStyle !== 'none' ? colorRow('hair', 'Hair') : null,
      people ? chips('headgear', HEADGEAR) : null,
      people ? h('div', { class: 'inline' }, chips('ears', EARS), toggle('beard', 'Beard')) : null,

      people ? h('div', { class: 'sub' }, 'Clothes & gear') : null,
      people ? colorRow('outfit', 'Clothes') : null,
      people ? colorRow('trim', 'Belt, collar, cape') : null,
      people ? h('div', { class: 'inline' }, toggle('cape', 'Cape'), toggle('grime', 'Dirty and patched')) : null,
      people ? chips('gear', GEAR, { multi: true }) : null,

      h('div', { class: 'sub' }, 'Extras'),
      chips('extras', EXTRAS.filter((x) => people || x !== 'tusks'), { multi: true }),
      (L.extras ?? []).some((x) => x === 'wings' || x === 'tail') ? colorRow('accent', 'Wings and tail') : null,

      h('details', {}, h('summary', {}, 'The look data'), h('div', { class: 'preview' }, JSON.stringify(spec.look ?? '(automatic)', null, 2))),
    ].filter(Boolean));
  }

  drawControls();
  wrap.append(left, controls);
  return wrap;
}
