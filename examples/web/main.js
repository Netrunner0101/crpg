// Browser front-end. Like the CLI, this is only a view over the engine.
import { Engine, validateModule, sheet, vitality, createStore } from '../../src/index.js';
import { rulesets } from '../../rulesets/index.js';
import { loadAdventure } from '../adventure/index.js';

const TILE = 24;
const canvas = document.getElementById('map');
const ctx = canvas.getContext('2d');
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
const rulesetId = custom?.ruleset && rulesets[custom.ruleset] ? custom.ruleset : rulesets[params.get('ruleset')] ? params.get('ruleset') : 'srd5e';
const saveKey = `${custom ? `game-${params.get('game') ?? custom.id}` : `sample-${rulesetId}`}-slot1`;
const difficulty = params.get('difficulty') ?? 'normal';
const files = {};
const read = async (f) => (files[f] ??= await (await fetch(`../adventure/${f}`)).json());
let engine;
let selectedAction = null;

async function newGame(save) {
  engine = new Engine({ ruleset: rulesets[rulesetId], difficulty });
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
  if (save) engine.load(save);
  else engine.newGame();
  selectedAction = null;
  render();
}

// ------------------------------------------------------------ drawing
function drawMap() {
  const w = engine.world;
  if (!w.map) return;
  $('title').textContent = w.map.name ?? w.map.id;
  canvas.width = w.width * TILE;
  canvas.height = w.height * TILE;
  ctx.font = `${TILE - 4}px ui-monospace, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const combat = engine.combat;
  const actor = combat?.current;
  const targets = combat && selectedAction && actor ? combat.targetsFor(actor, engine.actions.get(selectedAction)) : [];
  for (let y = 0; y < w.height; y++) {
    for (let x = 0; x < w.width; x++) {
      const t = w.tileAt(x, y);
      ctx.fillStyle = t.passable ? '#1b1714' : '#0b0908';
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
      ctx.fillStyle = t.color ?? '#4a4038';
      ctx.fillText(t.glyph ?? '?', x * TILE + TILE / 2, y * TILE + TILE / 2 + 1);
    }
  }
  for (const e of w.entitiesOnMap()) {
    if (e.isDefeated) continue;
    const { x, y } = e.position;
    ctx.fillStyle = '#1b1714';
    ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    if (e === actor) { ctx.strokeStyle = '#e0a040'; ctx.lineWidth = 2; ctx.strokeRect(x * TILE + 1, y * TILE + 1, TILE - 2, TILE - 2); }
    if (targets.includes(e)) { ctx.strokeStyle = '#e05a4a'; ctx.lineWidth = 2; ctx.strokeRect(x * TILE + 1, y * TILE + 1, TILE - 2, TILE - 2); }
    ctx.fillStyle = e.color ?? '#fff';
    ctx.fillText(e.glyph, x * TILE + TILE / 2, y * TILE + TILE / 2 + 1);
    if (combat && combat.combatants.includes(e)) {
      const frac = vitality(engine, e);
      ctx.fillStyle = '#000'; ctx.fillRect(x * TILE + 2, y * TILE + TILE - 4, TILE - 4, 3);
      ctx.fillStyle = frac > 0.5 ? '#5cc46a' : frac > 0.25 ? '#e0a040' : '#e05a4a';
      ctx.fillRect(x * TILE + 2, y * TILE + TILE - 4, (TILE - 4) * frac, 3);
    }
  }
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
  }).join('') + `<div class="hint">${Object.entries(engine.state.quests).map(([id, q]) => {
    const def = engine.quests.get(id);
    return `${q.done ? '✔' : '•'} ${esc(def.name)}: ${esc(def.stages[q.stage].text)}`;
  }).join('<br>')}</div><div class="hint">${Object.values(engine.state.clocks ?? {}).filter((c) => !c.done)
    .map((c) => `◔ ${esc(c.label)} ${'■'.repeat(c.filled)}${'□'.repeat(c.segments - c.filled)}`).join('<br>')}</div>
    <div class="hint">${esc(engine.ruleset.name)} · ${esc(engine.difficulty.label)} ·
      ${custom ? `custom game: ${esc(custom.name ?? custom.id)} · <a href="../../tools/creator/" style="color:inherit">back to the Creator</a>` : `<a href="?ruleset=srd5e&difficulty=${difficulty}" style="color:inherit">5e</a> /
      <a href="?ruleset=fitd&difficulty=${difficulty}" style="color:inherit">Blades</a>`}</div>`;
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

function render() {
  if (engine.combat) {
    engine.combat.runAI(); // monsters act until it's the player's turn
    if (!engine.combat) selectedAction = null;
  }
  drawMap();
  drawParty();
  drawContext();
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
addEventListener('keydown', (ev) => {
  const dir = KEYS[ev.key];
  if (!dir) return;
  ev.preventDefault();
  if (engine.combat) {
    const actor = engine.combat.current;
    act(() => engine.combat.moveTo(actor, actor.position.x + dir[0], actor.position.y + dir[1]));
  } else if (!engine.dialogue.active) {
    engine.world.moveParty(...dir);
    render();
  }
});

canvas.addEventListener('click', (ev) => {
  const c = engine.combat;
  if (!c) return;
  const r = canvas.getBoundingClientRect();
  const x = Math.floor(((ev.clientX - r.left) * (canvas.width / r.width)) / TILE);
  const y = Math.floor(((ev.clientY - r.top) * (canvas.height / r.height)) / TILE);
  const actor = c.current;
  const target = engine.world.entitiesOnMap(x, y).find((e) => !e.isDefeated);
  if (selectedAction && target) act(() => c.perform(actor, selectedAction, target));
  else if (!target) act(() => c.moveTo(actor, x, y));
});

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

await newGame();
