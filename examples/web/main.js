// Browser front-end. Like the CLI, this is only a view over the engine.
import { Engine, validateModule, sheet, vitality, createStore } from '../../src/index.js';
import { rulesets, rulesetFor } from '../../rulesets/index.js';
import { rulesetId as rulesetAlias } from '../../src/create/migrate.js';
import { loadAdventure } from '../adventure/index.js';
import { AsciiRenderer, IsoRenderer, sceneFromEngine, isoDirection } from '../../src/render/index.js';

const canvas = document.getElementById('map');
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const params = new URLSearchParams(location.search);
const store = createStore(globalThis.CRPG_CONFIG); // Supabase when configured, else this browser
// ?game=<id> plays a game published from the Creator (tools/creator); ?custom=1 is the older hand-off
let custom = null;
if (params.get('game')) {
  custom = await store.get('games', params.get('game')).catch((err) => { console.error(err); return null; });
  if (!custom) document.body.prepend(Object.assign(document.createElement('p'), { textContent: 'That game could not be found. Showing the sample adventure instead.', style: 'color:#e05a4a;padding:8px 12px;margin:0' }));
} else if (params.get('custom')) {
  try { custom = JSON.parse(localStorage.getItem('crpg-custom-module') ?? 'null'); } catch { custom = null; }
}
const wanted = rulesetAlias(custom?.ruleset ?? params.get('ruleset') ?? 'heroic');
const rulesetId = rulesets[wanted] || (custom && wanted === 'custom') ? wanted : 'heroic';
const saveKey = `${custom ? `game-${params.get('game') ?? custom.id}` : `sample-${rulesetId}`}-slot1`;
const difficulty = params.get('difficulty') ?? 'normal';
const files = {};
const read = async (f) => (files[f] ??= await (await fetch(`../adventure/${f}`)).json());
let engine;
let selectedAction = null;

async function newGame(save) {
  engine = new Engine({ ruleset: custom ? rulesetFor(custom) : rulesets[rulesetId], difficulty });
  if (custom) engine.loadModule(custom);
  else await loadAdventure(engine, read);
  const problems = validateModule(engine);
  if (problems.length) console.warn('Content problems', problems);
  $('log').innerHTML = '';
  engine.events.on('log', ({ text, kind }) => {
    const div = document.createElement('div');
    div.className = `k-${kind}`;
    div.textContent = text;
    $('log').append(div);
    $('log').scrollTop = 1e9;
  });
  storyQueue = [];
  engine.events.on('story:beat', ({ beat }) => { if (beat.title || beat.text) storyQueue.push(beat); });
  if (save) engine.load(save);
  else engine.newGame();
  renderer?.resetMemory?.();
  walking = null;
  selectedAction = null;
  render();
}

// ------------------------------------------------------------ drawing
// The map is drawn by a renderer: the isometric view or the classic ASCII view.
// Both draw the same "scene" built from the engine, so you can switch any time (V).
const VIEW_KEY = 'crpg-view';
let viewMode = (() => { try { return localStorage.getItem(VIEW_KEY) ?? 'iso'; } catch { return 'iso'; } })();
if (params.get('view')) viewMode = params.get('view') === 'ascii' ? 'ascii' : 'iso';
let renderer = null;
let hoverCell = null;

function makeRenderer() {
  renderer?.destroy();
  renderer = viewMode === 'iso' ? new IsoRenderer(canvas, { height: Math.max(360, Math.min(640, innerHeight - 140)) }) : new AsciiRenderer(canvas);
  $('viewToggle').textContent = viewMode === 'iso' ? '▦ ASCII view' : '◇ Isometric view';
  canvas.classList.toggle('iso', viewMode === 'iso');
}

function setView(mode) {
  viewMode = mode;
  try { localStorage.setItem(VIEW_KEY, mode); } catch { /* ignore */ }
  makeRenderer();
  render();
}

/** Route preview: where a click would walk (outside combat) or move (in combat, no action chosen). */
function previewPath() {
  if (!hoverCell || !engine.leader?.position || engine.dialogue.active) return null;
  const c = engine.combat;
  if (c && (selectedAction || !engine.state.party.includes(c.current?.id))) return null;
  const mover = c ? c.current : engine.leader;
  if (!mover?.position) return null;
  const target = engine.world.entitiesOnMap(hoverCell.x, hoverCell.y).find((e) => !e.isDefeated && e !== mover);
  const path = engine.world.findPath(mover.position, hoverCell, { mover, adjacent: !!target });
  return path?.length ? path.slice(0, 40) : null;
}

function drawMap() {
  const w = engine.world;
  if (!w.map) return;
  $('title').textContent = w.map.name ?? w.map.id;
  const combat = engine.combat;
  const actor = combat?.current;
  const targets = combat && selectedAction && actor ? combat.targetsFor(actor, engine.actions.get(selectedAction)) : [];
  renderer.setScene(sceneFromEngine(engine, { targets, path: previewPath(), fog: viewMode === 'iso' }));
  renderer.setHover(hoverCell);
}

function drawParty() {
  $('party').innerHTML = engine.party.map((p) => {
    const sh = sheet(engine, p);
    const conds = sh.conditions.join(', ');
    const stats = sh.stats.map((st) => `${esc(st.label)} ${esc(st.value)}`).join(' · ');
    const bars = sh.bars.map((b) => `${esc(b.label)} ${b.value}/${b.max}`).join(' · ');
    return `<div><b>${esc(p.name)}</b> · L${p.level} · ${bars} · ${stats}
      ${conds ? `<span class="hint"> [${esc(conds)}]</span>` : ''}</div>
      <div class="bar"><i style="width:${100 * vitality(engine, p)}%"></i></div>`;
  }).join('') + `<div class="hint journal">${Object.entries(engine.state.quests).map(([id, q]) => {
    const def = engine.quests.get(id);
    const mark = q.done ? '✔' : q.failed ? '✖' : '•';
    const obs = engine.story.objectives(id).map((o) => `<div class="obj${o.done ? ' done' : ''}">${o.done ? '☑' : '☐'} ${esc(o.text)}${o.need > 1 ? ` (${o.count}/${o.need})` : ''}${o.optional ? ' <i>(optional)</i>' : ''}</div>`).join('');
    return `<div class="quest${q.done || q.failed ? ' over' : ''}">${mark} <b>${esc(def.name)}</b>: ${esc(engine.interpolate(def.stages[q.stage].text))}${obs}</div>`;
  }).join('')}</div><div class="hint">${Object.values(engine.state.clocks ?? {}).filter((c) => !c.done)
    .map((c) => `◔ ${esc(c.label)} ${'■'.repeat(c.filled)}${'□'.repeat(c.segments - c.filled)}`).join('<br>')}</div>
    <div class="hint">${esc(engine.ruleset.name)} · ${esc(engine.difficulty.label)} ·
      ${custom ? `custom game: ${esc(custom.name ?? custom.id)} · <a href="../../tools/creator/" style="color:inherit">back to the Creator</a>` : `<a href="?ruleset=heroic&difficulty=${difficulty}" style="color:inherit">d20</a> /
      <a href="?ruleset=pool&difficulty=${difficulty}" style="color:inherit">d6 pool</a>`}</div>`;
}

function button(label, onClick, { disabled = false, sel = false } = {}) {
  const b = document.createElement('button');
  b.textContent = label;
  b.disabled = disabled;
  if (sel) b.className = 'sel';
  b.onclick = () => { onClick(); render(); };
  return b;
}

function drawContext() {
  const box = $('context');
  box.innerHTML = '';
  if (engine.party.every((p) => p.isDefeated)) {
    box.innerHTML = '<b style="color:var(--bad)">Your party has fallen.</b>';
    return;
  }
  if (engine.dialogue.active) {
    const v = engine.dialogue.view();
    box.innerHTML = `<div><span class="speaker">${esc(v.speaker)}</span>: ${esc(v.text)}</div>`;
    if (!v.options.length) box.append(button('Continue…', () => engine.dialogue.continue()));
    for (const o of v.options) box.append(button(o.text, () => engine.dialogue.choose(o.index), { disabled: o.disabled }));
    return;
  }
  if (engine.combat) {
    const c = engine.combat;
    const actor = c.current;
    const pools = Object.entries(c.pool(actor)).map(([k, v]) => `${k} ${v}`).join(' · ');
    box.innerHTML = `<div><b>Round ${c.round}</b>: ${esc(actor.name)}'s turn <span class="hint">(${pools})</span></div>`;
    for (const a of c.actionsFor(actor)) {
      const label = `${a.def.name}${a.usable ? '' : ` (${a.reason})`}`;
      box.append(button(label, () => {
        if (['self', 'none'].includes(a.def.target)) { act(() => c.perform(actor, a.id, actor)); return; }
        selectedAction = selectedAction === a.id ? null : a.id;
      }, { disabled: !a.usable, sel: selectedAction === a.id }));
    }
    const potion = actor.inventory.find((s) => engine.items.get(s.id).use);
    if (potion) box.append(button(`Use ${engine.items.get(potion.id).name} (×${potion.qty})`, () => act(() => c.useItem(actor, potion.id, actor))));
    box.append(button('Auto (let AI play this turn)', () => act(() => {
      engine.ai.get('basic')(engine, c, actor);
      if (engine.combat && c.current === actor) c.endTurn();
    })));
    box.append(button('End turn', () => act(() => c.endTurn())));
    return;
  }
  box.innerHTML = `<span class="hint">Exploring. ${custom ? esc(custom.description ?? '') : 'Find Elder Maren in the village square.'}</span>`;
}

// ------------------------------------------------------------ story cards
// Story beats (the opening, chapters, endings) appear as a card over the map.
let storyQueue = [];
function drawStory() {
  const box = $('storycard');
  const beat = storyQueue[0];
  if (!beat) { box.hidden = true; return; }
  box.hidden = false;
  box.className = beat.ending ? 'ending' : '';
  box.innerHTML = `<div class="inner">${beat.title ? `<h2>${esc(engine.interpolate(beat.title))}</h2>` : ''}
    ${beat.text ? `<p>${esc(engine.interpolate(beat.text))}</p>` : ''}<div class="btns"></div></div>`;
  const btns = box.querySelector('.btns');
  const close = () => { storyQueue.shift(); render(); };
  if (beat.ending) {
    btns.append(button('Keep exploring', close), button('Play again', () => { storyQueue = []; newGame(); }));
  } else btns.append(button('Continue', close));
  btns.querySelector('button')?.focus();
}

function render() {
  if (engine.combat) {
    engine.combat.runAI(); // monsters act until it's the player's turn
    if (!engine.combat) selectedAction = null;
  }
  drawMap();
  drawParty();
  drawContext();
  drawStory();
}

function act(fn) {
  try { fn(); } catch (err) { engine.log(`⚠ ${err.message}`, 'damage'); }
  selectedAction = null;
  render();
}

// ------------------------------------------------------------ input
const KEYS = {
  w: [0, -1], ArrowUp: [0, -1], s: [0, 1], ArrowDown: [0, 1], a: [-1, 0], ArrowLeft: [-1, 0], d: [1, 0], ArrowRight: [1, 0],
  q: [-1, -1], e: [1, -1], z: [-1, 1], c: [1, 1],
};
/** In the isometric view the arrow keys follow the screen: up walks toward the top of the screen. */
function gridDir(key) {
  const dir = KEYS[key];
  if (!dir || viewMode !== 'iso') return dir;
  const diagonal = (engine.ruleset.distance ?? 'chebyshev') !== 'manhattan';
  return isoDirection(dir[0], dir[1], diagonal);
}

addEventListener('keydown', (ev) => {
  if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return;
  if (ev.key === 'v' || ev.key === 'V') { setView(viewMode === 'iso' ? 'ascii' : 'iso'); return; }
  if (storyQueue.length) { if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Escape') { ev.preventDefault(); storyQueue.shift(); render(); } return; }
  const dir = gridDir(ev.key);
  if (!dir) return;
  ev.preventDefault();
  walking = null;
  if (engine.combat) {
    const actor = engine.combat.current;
    act(() => engine.combat.moveTo(actor, actor.position.x + dir[0], actor.position.y + dir[1]));
  } else if (!engine.dialogue.active) {
    engine.world.moveParty(...dir);
    render();
  }
});

// Click to walk (outside combat): the party follows the path one step at a time,
// so triggers, ambushes and enemies spotting you all still happen. Clicking a
// person or object walks up to it and talks to it / uses it.
let walking = null;
function walkTo(cell) {
  const leader = engine.leader;
  if (!leader?.position) return;
  const target = engine.world.entitiesOnMap(cell.x, cell.y).find((e) => !e.isDefeated && !engine.state.party.includes(e.id));
  if (!target && !engine.world.tileAt(cell.x, cell.y)?.passable) return;
  const path = engine.world.findPath(leader.position, cell, { mover: leader, adjacent: !!target });
  if (!path) { engine.log('You can\'t find a way there.'); render(); return; }
  walking = { path, target, map: engine.world.map.id };
  stepWalk();
}
function stepWalk() {
  const w = walking;
  if (!w || engine.combat || engine.dialogue.active || engine.world.map?.id !== w.map) { walking = null; render(); return; }
  const p = engine.leader.position;
  const next = w.path.shift();
  if (next) {
    if (!engine.world.moveParty(next.x - p.x, next.y - p.y)) { walking = null; render(); return; }
  } else {
    // arrived: bump into the target to talk / open / fight
    if (w.target?.position) engine.world.moveParty(Math.sign(w.target.position.x - p.x), Math.sign(w.target.position.y - p.y));
    walking = null;
  }
  render();
  if (walking) setTimeout(stepWalk, viewMode === 'iso' ? 120 : 70);
}

canvas.addEventListener('click', (ev) => {
  if (renderer.didPan) return;
  const { x, y } = renderer.pick(ev.clientX, ev.clientY);
  const c = engine.combat;
  if (!c) { if (!engine.dialogue.active) walkTo({ x, y }); return; }
  const actor = c.current;
  const target = engine.world.entitiesOnMap(x, y).find((e) => !e.isDefeated);
  if (selectedAction && target) act(() => c.perform(actor, selectedAction, target));
  else if (!target) act(() => c.moveTo(actor, x, y));
});
canvas.addEventListener('pointermove', (ev) => {
  const cell = renderer.pick(ev.clientX, ev.clientY);
  if (hoverCell && cell.x === hoverCell.x && cell.y === hoverCell.y) return;
  hoverCell = cell;
  drawMap();
});
canvas.addEventListener('pointerleave', () => { hoverCell = null; drawMap(); });
$('viewToggle').onclick = () => setView(viewMode === 'iso' ? 'ascii' : 'iso');

$('save').onclick = async () => {
  try {
    await store.put('saves', saveKey, engine.save(), { name: custom?.name ?? 'Sample adventure', ruleset: rulesetId });
    engine.log(store.kind === 'supabase' ? 'Game saved to the cloud.' : 'Game saved.');
  } catch (err) { engine.log(`⚠ Could not save: ${err.message}`, 'damage'); }
};
$('load').onclick = async () => {
  const s = await store.get('saves', saveKey).catch(() => null);
  if (s) newGame(s); else engine.log('No saved game yet.');
};
$('restart').onclick = () => newGame();

makeRenderer();
await newGame();
