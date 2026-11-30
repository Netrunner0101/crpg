// EndOfTheWorld in the browser. Like the sample player (examples/web/), this is
// only a view over the engine: the game itself is games/endoftheworld/.
import { sheet, vitality, createStore } from '../../../src/index.js';
import { AsciiRenderer, IsoRenderer, sceneFromEngine, isoDirection } from '../../../src/render/index.js';
import { createGame } from '../index.js';

const canvas = document.getElementById('map');
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const params = new URLSearchParams(location.search);
const store = createStore(globalThis.CRPG_CONFIG); // Supabase when configured, else this browser
const SAVE_KEY = 'endoftheworld-slot1';

let engine = null;
let selectedAction = null;
let storyQueue = [];
let shopVendor = null;
let walking = null;

async function newGame({ save = null, heroClass = 'techsoldier', difficulty = 'hard' } = {}) {
  engine = await createGame({ heroClass: save ? 'techsoldier' : heroClass, difficulty: save?.state?.settings?.difficulty ?? difficulty });
  $('log').innerHTML = '';
  engine.events.on('log', ({ text, kind }) => {
    const div = document.createElement('div');
    div.className = `k-${kind}`;
    div.textContent = text;
    $('log').append(div);
    $('log').scrollTop = 1e9;
  });
  storyQueue = [];
  shopVendor = null;
  engine.events.on('story:beat', ({ beat }) => { if (beat.title || beat.text) storyQueue.push(beat); });
  engine.events.on('shop:open', ({ vendor }) => { shopVendor = vendor; });
  if (save) engine.load(save);
  else engine.newGame();
  $('title-screen').hidden = true;
  renderer?.resetMemory?.();
  walking = null;
  selectedAction = null;
  render();
}

// ------------------------------------------------------------ the map
const VIEW_KEY = 'crpg-view';
let viewMode = (() => { try { return localStorage.getItem(VIEW_KEY) ?? 'iso'; } catch { return 'iso'; } })();
if (params.get('view')) viewMode = params.get('view') === 'ascii' ? 'ascii' : 'iso';
let renderer = null;
let hoverCell = null;

function makeRenderer() {
  renderer?.destroy();
  renderer = viewMode === 'iso' ? new IsoRenderer(canvas, { height: Math.max(360, Math.min(660, innerHeight - 140)) }) : new AsciiRenderer(canvas);
  $('viewToggle').textContent = viewMode === 'iso' ? '▦ ASCII view' : '◇ Isometric view';
}
function setView(mode) {
  viewMode = mode;
  try { localStorage.setItem(VIEW_KEY, mode); } catch { /* private mode */ }
  makeRenderer();
  render();
}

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
  $('title').textContent = `ENDOFTHEWORLD · ${w.map.name ?? w.map.id}`;
  const combat = engine.combat;
  const actor = combat?.current;
  const targets = combat && selectedAction && actor ? combat.targetsFor(actor, engine.actions.get(selectedAction)) : [];
  renderer.setScene(sceneFromEngine(engine, { targets, path: previewPath(), fog: viewMode === 'iso' }));
  renderer.setHover(hoverCell);
}

// ------------------------------------------------------------ panels
function drawParty() {
  const { party, synergy } = engine.eotw;
  const active = new Set(party.active());
  const canSwap = !engine.combat && !engine.dialogue.active;
  const rows = engine.party.map((p, i) => {
    const sh = sheet(engine, p);
    const dead = p.hasTag('dead');
    const bars = sh.bars.map((b) => `${esc(b.label)} ${b.value}/${b.max}`).join(' · ');
    const stats = sh.stats.map((st) => `${esc(st.label)} ${esc(st.value)}`).join(' · ');
    const isActive = active.has(p);
    const btn = i === 0 || !canSwap ? '' : isActive ? `<button data-bench="${esc(p.id)}" title="Send to the reserve">▼</button>` : `<button data-activate="${esc(p.id)}" title="Bring into the active four">▲</button>`;
    return `<div class="member${isActive ? '' : ' reserve'}${dead ? ' dead' : ''}"><span class="who"><b>${esc(p.name)}</b> · L${p.level}${dead ? ' · dead' : ''}</span>${btn}</div>
      <div class="hint">${bars} · ${stats}${sh.conditions.length ? ` [${esc(sh.conditions.join(', '))}]` : ''}</div>
      ${isActive ? `<div class="bar"><i style="width:${100 * vitality(engine, p)}%"></i></div>` : ''}`;
  });
  const pairs = synergy.pairs().map(([a, b]) => `${esc(a.name.split(' ')[0])} & ${esc(b.name.split(' ')[0])}: ${synergy.rank(a, b) ?? '–'}`).join(' · ');
  $('party').innerHTML = `<h3>Party ${engine.party.length}/${party.max} · active ${party.active().length}/${party.maxActive}</h3>${rows.join('')}
    ${pairs ? `<div class="hint">Support: ${pairs}</div>` : ''}`;
  for (const b of $('party').querySelectorAll('[data-activate]')) b.onclick = () => { party.activate(b.dataset.activate); render(); };
  for (const b of $('party').querySelectorAll('[data-bench]')) b.onclick = () => { party.bench(b.dataset.bench); render(); };
}

function drawStatus() {
  const { rep, pp, shops } = engine.eotw;
  const reps = rep.factions.map((f) => {
    const v = rep.get(f);
    const left = v < 0 ? 50 + v * 5 : 50;
    const color = v <= -5 ? 'var(--bad)' : v >= 5 ? 'var(--good)' : '#9e9e9e';
    return `<div class="rep"><span>${esc(f)}</span><span class="track"><i style="left:${left}%;width:${Math.abs(v) * 5}%;background:${color}"></i></span><span>${v > 0 ? '+' : ''}${v}</span></div>`;
  }).join('');
  const journal = Object.entries(engine.state.quests).sort(([, a], [, b]) => Number(!!a.done) - Number(!!b.done)).map(([id, q]) => {
    const def = engine.quests.get(id);
    const mark = q.done ? '✔' : q.failed ? '✖' : '•';
    const obs = q.done ? '' : engine.story.objectives(id).map((o) => `<div class="obj${o.done ? ' done' : ''}">${o.done ? '☑' : '☐'} ${esc(o.text)}${o.need > 1 ? ` (${o.count}/${o.need})` : ''}${o.optional ? ' <i>(optional)</i>' : ''}</div>`).join('');
    return `<div class="quest${q.done || q.failed ? ' over' : ''}">${mark} <b>${esc(def.name)}</b>${q.done ? '' : `: ${esc(engine.interpolate(def.stages[q.stage].text))}`}${obs}</div>`;
  }).join('');
  const clocks = Object.values(engine.state.clocks ?? {}).filter((c) => !c.done).map((c) => `◔ ${esc(c.label)} ${'■'.repeat(c.filled)}${'□'.repeat(c.segments - c.filled)}`).join('<br>');
  $('status').innerHTML = `<h3>Coin ${shops.wallet()} · <span style="color:var(--pp)">Persuasion points ${pp.count()}</span> · clues ${engine.eval('clues()')}/4</h3>
    ${reps}<div class="journal hint">${journal}</div><div class="hint">${clocks}</div>
    <div class="hint">${esc(engine.ruleset.name)} · ${esc(engine.difficulty.label)}</div>`;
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
  if (engine.party.every((p) => p.isDefeated || !p.position)) {
    box.innerHTML = '<b style="color:var(--bad)">Your party has fallen. Somewhere, a comedian is writing this down.</b>';
    box.append(button('Try again', () => { $('title-screen').hidden = false; }));
    return;
  }
  if (engine.dialogue.active) {
    const v = engine.dialogue.view();
    box.innerHTML = `<div>${v.speaker ? `<span class="speaker">${esc(v.speaker)}</span>: ` : ''}${esc(v.text)}</div>`;
    if (!v.options.length) box.append(button('Continue…', () => engine.dialogue.continue()));
    for (const o of v.options) box.append(button(o.text, () => act(() => engine.dialogue.choose(o.index)), { disabled: o.disabled }));
    return;
  }
  if (engine.combat) {
    const c = engine.combat;
    const actor = c.current;
    const pools = Object.entries(c.pool(actor)).map(([k, v]) => `${k} ${v}`).join(' · ');
    box.innerHTML = `<div><b>Round ${c.round}</b>: ${esc(actor.name)}'s turn <span class="hint">(${pools})</span></div>`;
    for (const a of c.actionsFor(actor)) {
      if (a.def.ai?.use === false && !a.usable && a.reason === 'requirements not met') continue;
      const label = `${a.def.name}${a.usable ? '' : ` (${a.reason})`}`;
      box.append(button(label, () => {
        if (['self', 'none'].includes(a.def.target)) { act(() => c.perform(actor, a.id, actor)); return; }
        selectedAction = selectedAction === a.id ? null : a.id;
      }, { disabled: !a.usable, sel: selectedAction === a.id }));
    }
    const drink = actor.inventory.find((s) => engine.items.get(s.id).use && engine.items.get(s.id).consumable);
    if (drink) box.append(button(`Drink ${engine.items.get(drink.id).name} (×${drink.qty})`, () => act(() => c.useItem(actor, drink.id, actor))));
    box.append(button('Auto (let the AI play this turn)', () => act(() => {
      engine.ai.get('basic')(engine, c, actor);
      if (engine.combat && c.current === actor) c.endTurn();
    })));
    box.append(button('End turn', () => act(() => c.endTurn())));
    return;
  }
  const where = engine.world.map?.id;
  box.innerHTML = `<span class="hint">${where === 'bunker101' && !engine.state.flags.bunker_open
    ? 'Bunker 101. Check the cryo terminal, grab your gear from the locker, and find the way out.'
    : 'Exploring. Walk into people to talk. The bus stop (&) takes you elsewhere.'}</span>`;
  const usable = engine.party.flatMap((p) => p.inventory.filter((s) => engine.items.get(s.id).use).map((s) => [p, s])).slice(0, 3);
  for (const [p, s] of usable) {
    const it = engine.items.get(s.id);
    box.append(button(`${p.name}: ${it.name} (×${s.qty})`, () => act(() => engine.useItem(p, s.id, p)), { disabled: it.useIf && !engine.eval(it.useIf, { self: p, target: p }) }));
  }
}

// ------------------------------------------------------------ shop
function drawShop() {
  const box = $('shop');
  if (!shopVendor) { box.hidden = true; return; }
  box.hidden = false;
  const { shops } = engine.eotw;
  const v = shopVendor;
  const stock = shops.stock(v);
  const sellable = [];
  for (const p of engine.party) for (const s of p.inventory) {
    if (s.id === 'coin' || sellable.some((x) => x.id === s.id)) continue;
    if (shops.sellPrice(v, s.id) > 0) sellable.push({ id: s.id, name: engine.items.get(s.id).name, qty: s.qty });
  }
  box.innerHTML = `<div class="inner"><h2>${esc(v.name)}</h2><p class="hint">You have ${shops.wallet()} coin. ${esc(v.name)} has ${v.count('coin')}. Prices follow your best charm and your reputation.</p>
    <div class="shop"><div><b>Buy</b><div id="buyList"></div></div><div><b>Sell</b><div id="sellList"></div></div></div><div class="btns" id="shopBtns"></div></div>`;
  for (const s of stock) {
    $('buyList').append(button(`${s.name} ×${s.qty}: ${s.price}`, () => {
      const r = shops.buy(v, s.id);
      if (!r.ok) engine.log(`Can't buy: ${r.reason.replace(/_/g, ' ')}.`, 'shop');
    }, { disabled: !shops.canBuy(v, s.id) }));
  }
  for (const s of sellable) {
    $('sellList').append(button(`${s.name} ×${s.qty}: ${shops.sellPrice(v, s.id)}`, () => {
      const r = shops.sell(v, s.id);
      if (!r.ok) engine.log(`Can't sell: ${r.reason.replace(/_/g, ' ')}.`, 'shop');
    }));
  }
  $('shopBtns').append(button('Done', () => { shopVendor = null; }));
}

// ------------------------------------------------------------ story cards and the epilogue
function drawStory() {
  const box = $('storycard');
  const beat = storyQueue[0];
  if (!beat) { box.hidden = true; return; }
  box.hidden = false;
  box.className = `overlay${beat.ending ? ' ending' : ''}`;
  // the epilogue arrives as a run of beats: show it on one card
  let body = beat.text ? `<p>${esc(engine.interpolate(beat.text))}</p>` : '';
  let take = 1;
  if (beat.id === 'epilogue_title') {
    while (storyQueue[take] && storyQueue[take].id?.startsWith('epilogue_')) {
      body += `<p>${esc(engine.interpolate(storyQueue[take].text))}</p>`;
      take += 1;
    }
  }
  box.innerHTML = `<div class="inner">${beat.title ? `<h2>${esc(engine.interpolate(beat.title))}</h2>` : ''}${body}<div class="btns"></div></div>`;
  const btns = box.querySelector('.btns');
  const close = () => { storyQueue.splice(0, take); };
  if (beat.ending) btns.append(button('Keep exploring', close), button('Play again', () => { storyQueue = []; $('title-screen').hidden = false; }));
  else btns.append(button('Continue', close));
  btns.querySelector('button')?.focus();
}

function render() {
  if (!engine) return;
  if (engine.combat) {
    engine.combat.runAI(); // enemies act until it is your turn
    if (!engine.combat) selectedAction = null;
  }
  drawMap();
  drawParty();
  drawStatus();
  drawContext();
  drawShop();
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
function gridDir(key) {
  const dir = KEYS[key];
  if (!dir || viewMode !== 'iso') return dir;
  return isoDirection(dir[0], dir[1], true);
}

addEventListener('keydown', (ev) => {
  if (!engine || !$('title-screen').hidden || shopVendor) return;
  if (ev.target instanceof HTMLSelectElement) return;
  if (ev.key === 'v' || ev.key === 'V') { setView(viewMode === 'iso' ? 'ascii' : 'iso'); return; }
  if (storyQueue.length) { if (['Enter', ' ', 'Escape'].includes(ev.key)) { ev.preventDefault(); $('storycard').querySelector('button')?.click(); } return; }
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

// click to walk; clicking a person or object walks up to it and bumps it
function walkTo(cell) {
  const leader = engine.leader;
  if (!leader?.position) return;
  const target = engine.world.entitiesOnMap(cell.x, cell.y).find((e) => !e.isDefeated && !engine.state.party.includes(e.id));
  if (!target && !engine.world.tileAt(cell.x, cell.y)?.passable) return;
  const path = engine.world.findPath(leader.position, cell, { mover: leader, adjacent: !!target });
  if (!path) { engine.log('No way through.'); render(); return; }
  walking = { path, target, map: engine.world.map.id };
  stepWalk();
}
function stepWalk() {
  const w = walking;
  if (!w || engine.combat || engine.dialogue.active || shopVendor || engine.world.map?.id !== w.map) { walking = null; render(); return; }
  const p = engine.leader.position;
  const next = w.path.shift();
  if (next) {
    if (!engine.world.moveParty(next.x - p.x, next.y - p.y)) { walking = null; render(); return; }
  } else {
    if (w.target?.position) engine.world.moveParty(Math.sign(w.target.position.x - p.x), Math.sign(w.target.position.y - p.y));
    walking = null;
  }
  render();
  if (walking) setTimeout(stepWalk, viewMode === 'iso' ? 110 : 60);
}

canvas.addEventListener('click', (ev) => {
  if (!engine || renderer.didPan || shopVendor || storyQueue.length) return;
  const { x, y } = renderer.pick(ev.clientX, ev.clientY);
  const c = engine.combat;
  if (!c) { if (!engine.dialogue.active) walkTo({ x, y }); return; }
  const actor = c.current;
  const target = engine.world.entitiesOnMap(x, y).find((e) => !e.isDefeated);
  if (selectedAction && target) act(() => c.perform(actor, selectedAction, target));
  else if (!target) act(() => c.moveTo(actor, x, y));
});
canvas.addEventListener('pointermove', (ev) => {
  if (!engine) return;
  const cell = renderer.pick(ev.clientX, ev.clientY);
  if (hoverCell && cell.x === hoverCell.x && cell.y === hoverCell.y) return;
  hoverCell = cell;
  drawMap();
});
canvas.addEventListener('pointerleave', () => { hoverCell = null; if (engine) drawMap(); });
$('viewToggle').onclick = () => setView(viewMode === 'iso' ? 'ascii' : 'iso');

async function loadSave() {
  const s = await store.get('saves', SAVE_KEY).catch(() => null);
  if (s) await newGame({ save: s });
  else if (engine) engine.log('No saved game yet.');
  return !!s;
}
$('save').onclick = async () => {
  if (!engine) return;
  try {
    await store.put('saves', SAVE_KEY, engine.save(), { name: 'EndOfTheWorld', ruleset: 'eotw' });
    engine.log(store.kind === 'supabase' ? 'Game saved to the cloud.' : 'Game saved.');
  } catch (err) { engine.log(`⚠ Could not save: ${err.message}`, 'damage'); }
};
$('load').onclick = () => loadSave();
$('restart').onclick = () => { $('title-screen').hidden = false; };
$('start').onclick = () => newGame({ heroClass: $('cls').value, difficulty: $('diff').value });
$('continue').onclick = async () => { if (!(await loadSave())) $('continue').textContent = 'No saved game yet'; };
if (params.get('class')) $('cls').value = params.get('class');
if (params.get('difficulty')) $('diff').value = params.get('difficulty');

makeRenderer();
if (params.get('autostart')) await newGame({ heroClass: $('cls').value, difficulty: $('diff').value });
