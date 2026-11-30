// Visual Creator: make characters, enemies, items, objects, quests and maps
// with forms and a map painter, then play or export the game.
// Everything here is a thin UI over src/create/Creator.js.
import { Creator, TILE_PALETTE, OBJECT_KINDS, TOPIC_ACTIONS, ROLES, exampleProject, emptyProject, createStore, newId } from '../../src/index.js';
import { rulesets } from '../../rulesets/index.js';

const RULESETS = { srd5e: rulesets.srd5e, fitd: rulesets.fitd };
const STORE = 'crpg-creator-project';      // offline copy of the open project
const CURRENT = 'crpg-creator-current';     // id of the open project
const store = createStore(globalThis.CRPG_CONFIG); // Supabase when configured, else this browser
const cloud = store.kind === 'supabase';
const $ = (id) => document.getElementById(id);

let creator;                 // Creator wrapping the current project
let sel = { list: 'characters', id: null };
const P = () => creator.project;
const kit = () => creator.kit;
const Currency = () => { const c = kit().currency ?? 'gold'; return c[0].toUpperCase() + c.slice(1); };

// ======================================================================= helpers
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const options = (entries, current) => entries.map(([v, label]) => h('option', { value: v, selected: String(v) === String(current ?? '') }, label));

let syncTimer = null;
let lastSyncError = null;
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(P()));
    localStorage.setItem(CURRENT, P().uid);
  } catch { /* storage unavailable: keep working in memory */ }
  // the project store (Supabase or browser) gets a debounced copy
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    try {
      await store.put('projects', P().uid, P(), { name: P().name, ruleset: P().ruleset });
      lastSyncError = null;
    } catch (err) {
      lastSyncError = err.message;
      console.warn('Could not save the project to storage', err);
    }
    badge();
  }, 800);
  scheduleValidate();
}

function badge() {
  const b = $('storageBadge');
  b.textContent = lastSyncError ? '⚠ cloud save failed' : cloud ? '☁ saved to the cloud' : '💾 saved in this browser';
  b.title = lastSyncError ?? (cloud ? 'Projects, games and saves are stored in Supabase.' : 'Everything is stored in this browser. Set SUPABASE_URL and SUPABASE_ANON_KEY on the server to use the cloud.');
}

function download(name, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
}

function load(project) {
  const rs = RULESETS[project.ruleset] ?? RULESETS.srd5e;
  project.uid ??= newId();
  creator = new Creator(rs, project);
  $('projectName').value = P().name;
  $('ruleset').value = rs.id;
  const first = P().characters[0];
  sel = { list: 'characters', id: first?.id ?? null };
  render();
  save();
}

// ======================================================================= option lists
function armoryEntries(slotTest) {
  const arm = kit().armory?.() ?? {};
  return Object.entries(arm).filter(([, it]) => slotTest(it.slot)).map(([id, it]) => [id, `${it.name} (standard)`]);
}
const weaponOptions = () => [['', '(default for class / tier)'], ...P().weapons.map((w) => [w.id, w.name]), ...armoryEntries((s) => s === 'weapon')];
const armorOptions = () => [['', '(default / none)'], ...P().armor.map((a) => [a.id, a.name]), ...armoryEntries((s) => s !== 'weapon')];
const itemOptions = () => [
  ['gold', kit().currency ?? 'gold'],
  ...P().items.map((i) => [i.id, i.name]), ...P().weapons.map((w) => [w.id, w.name]), ...P().armor.map((a) => [a.id, a.name]),
  ...armoryEntries(() => true),
];
const questOptions = () => [['', '(choose a quest)'], ...P().quests.map((q) => [q.id, q.name])];
const mapOptions = () => P().maps.map((m) => [m.id, m.name]);

// ======================================================================= what each list looks like
const LISTS = {
  characters: {
    title: 'Characters', one: 'character',
    help: 'Players start in your party. Companions can be recruited. NPCs talk, give quests, items and rest. Place them on a map in World.',
    add: () => creator.npc({ name: 'New Character', role: 'npc' }),
    sub: (s) => ROLES[s.role] ?? s.role,
    glyph: (s) => s.glyph || s.name?.[0] || '@',
  },
  enemies: {
    title: 'Enemies', one: 'enemy',
    help: 'Pick a tier and level; the rules system works out the stats. Bump into them on the map, or let them spot you (aggro).',
    add: () => creator.enemy({ name: 'New Enemy' }),
    sub: (s) => `${kit().tiers?.[s.tier] ?? s.tier}, level ${s.level ?? 1}`,
    glyph: (s) => s.glyph || s.name?.[0]?.toLowerCase() || 'e',
  },
  weapons: { title: 'Weapons', one: 'weapon', help: 'Custom weapons. The standard armory of your rules system is always available too.',
    add: () => creator.weapon({ name: 'New Weapon' }), sub: (s) => kit().weaponKinds?.[s.kind] ?? s.kind, glyph: () => '/' },
  armor: { title: 'Armor', one: 'armor', help: 'Custom armor and shields.',
    add: () => creator.armor({ name: 'New Armor' }), sub: (s) => kit().armorWeights?.[s.weight] ?? s.weight, glyph: () => '[' },
  items: { title: 'Items', one: 'item', help: 'Potions heal; keys open doors; treasure is just valuable.',
    add: () => creator.item({ name: 'New Item', kind: 'potion' }), sub: (s) => s.kind, glyph: () => '!' },
  objects: { title: 'Objects', one: 'object', help: 'Chests, doors, signs, rest spots, levers and traps. Place them on a map in World.',
    add: () => creator.object({ name: 'New Chest', kind: 'chest' }), sub: (s) => OBJECT_KINDS[s.kind]?.label ?? s.kind,
    glyph: (s) => s.glyph || OBJECT_KINDS[s.kind]?.glyph || 'o' },
  quests: { title: 'Quests', one: 'quest', help: 'A quest is a list of stages. NPC topics and enemies move it along; the last stage pays the reward.',
    add: () => creator.quest({ name: 'New Quest', stages: ['Do the thing.', 'Done!'] }), sub: (s) => `${s.stages.length} stages`, glyph: () => '?' },
  maps: { title: 'World', one: 'map', help: 'Paint tiles, place characters/enemies/objects, add exits between maps and random encounter zones.',
    add: () => creator.map({ name: 'New Map', rows: blankRows(20, 12) }), sub: (s) => `${(s.rows[0] ?? '').length}×${s.rows.length}`, glyph: () => '#' },
};

function blankRows(w, hgt) {
  return Array.from({ length: hgt }, (_, y) => (y === 0 || y === hgt - 1 ? '#'.repeat(w) : `#${'.'.repeat(w - 2)}#`));
}

// ======================================================================= fields
function fieldsFor(list, s) {
  const k = kit();
  const isFitd = creator.ruleset.id === 'fitd';
  switch (list) {
    case 'characters': return [
      { key: 'name', label: 'Name' },
      { key: 'role', label: 'Role', type: 'select', options: Object.entries(ROLES), rerender: true },
      { key: 'class', label: isFitd ? 'Playbook' : 'Class', type: 'select', options: Object.entries(k.classes ?? {}) },
      { key: 'level', label: 'Level', type: 'number', min: 1, max: 20 },
      { key: 'glyph', label: 'Map symbol (1 character)', maxlength: 1 },
      { key: 'color', label: 'Color', type: 'color' },
      { key: 'weapon', label: 'Weapon', type: 'select', options: weaponOptions() },
      { key: 'armor', label: 'Armor', type: 'select', options: armorOptions() },
      { key: 'gold', label: `${Currency()} carried`, type: 'number', min: 0 },
      { key: 'cost', label: `Recruit cost (${k.currency ?? 'gold'}, 0 = free)`, type: 'number', min: 0, show: s.role === 'companion' },
      { key: 'items', label: 'Starting items', type: 'itemlist', wide: true },
      { key: 'greeting', label: 'Greeting (first thing they say)', type: 'textarea', wide: true, show: s.role !== 'player' },
      { key: 'topics', label: 'Conversation topics', type: 'topics', wide: true, show: s.role !== 'player' },
      { key: 'tags', label: 'Extra tags (advanced, comma separated)', wide: true },
    ];
    case 'enemies': return [
      { key: 'name', label: 'Name' },
      { key: 'tier', label: 'Tier', type: 'select', options: Object.entries(k.tiers ?? {}) },
      { key: 'level', label: 'Level', type: 'number', min: 1, max: 20 },
      { key: 'glyph', label: 'Map symbol', maxlength: 1 },
      { key: 'color', label: 'Color', type: 'color' },
      { key: 'weapon', label: 'Weapon', type: 'select', options: weaponOptions() },
      { key: 'armor', label: 'Armor', type: 'select', options: armorOptions(), show: !isFitd },
      { key: 'aggro', label: 'Notices you within (tiles, 0 = only when bumped)', type: 'number', min: 0, max: 12 },
      { key: 'gold', label: `${Currency()} dropped (number or dice, e.g. 1d6)` },
      { key: 'xp', label: 'XP (blank = automatic)', type: 'number', min: 0 },
      { key: 'loot', label: 'Loot', type: 'itemlist', wide: true },
      { key: 'onDefeat', label: 'When defeated, move a quest to a stage', type: 'questStage', wide: true },
      { key: 'tags', label: isFitd ? 'Extra tags (advanced)' : 'Extra tags (advanced: resist_fire, vuln_radiant, pack_tactics…)', wide: true },
    ];
    case 'weapons': return [
      { key: 'name', label: 'Name' },
      { key: 'kind', label: 'Kind', type: 'select', options: Object.entries(k.weaponKinds ?? {}) },
      { key: 'damage', label: 'Damage dice (optional, e.g. 2d6)', show: !isFitd },
      { key: 'damageType', label: 'Damage type', type: 'select', options: [['', '(from kind)'], ...(k.damageTypes ?? []).map((d) => [d, d])], show: !isFitd },
      { key: 'range', label: 'Range in tiles (ranged only)', type: 'number', min: 1, show: s.kind === 'ranged' && !isFitd },
      { key: 'bonus', label: isFitd ? 'Quality (+effect)' : 'Magic bonus (+hit, +damage)', type: 'number', min: 0, max: 3 },
      { key: 'value', label: 'Value', type: 'number', min: 0 },
    ];
    case 'armor': return [
      { key: 'name', label: 'Name' },
      { key: 'weight', label: 'Type', type: 'select', options: Object.entries(k.armorWeights ?? {}) },
      { key: 'bonus', label: isFitd ? 'Extra armor boxes' : 'Magic bonus (+AC)', type: 'number', min: 0, max: 3 },
      { key: 'value', label: 'Value', type: 'number', min: 0 },
    ];
    case 'items': return [
      { key: 'name', label: 'Name' },
      { key: 'kind', label: 'Kind', type: 'select', options: [['potion', 'Healing potion'], ['key', 'Key'], ['treasure', 'Treasure'], ['misc', 'Other']], rerender: true },
      { key: 'heal', label: isFitd ? 'Heals harm levels' : 'Heals (dice, e.g. 2d4 + 2)', show: s.kind === 'potion' },
      { key: 'value', label: 'Value', type: 'number', min: 0 },
    ];
    case 'objects': return [
      { key: 'name', label: 'Name' },
      { key: 'kind', label: 'Kind', type: 'select', options: Object.entries(OBJECT_KINDS).map(([k2, v]) => [k2, v.label]), rerender: true },
      { key: 'glyph', label: 'Map symbol', maxlength: 1, show: s.kind !== 'trap' },
      { key: 'color', label: 'Color', type: 'color', show: s.kind !== 'trap' },
      { key: 'text', label: { chest: 'Message when opened', door: 'Message when opened', sign: 'What it says', shrine: 'Message when resting', lever: 'Message when pulled', trap: 'Message when sprung', decoration: 'Description' }[s.kind] ?? 'Text', type: 'textarea', wide: true },
      { key: 'gold', label: `${Currency()} inside`, show: s.kind === 'chest' },
      { key: 'loot', label: 'Items inside', type: 'itemlist', wide: true, show: s.kind === 'chest' },
      { key: 'key', label: 'Needs key (blank = not locked)', type: 'select', options: [['', '(not locked)'], ...itemOptions().filter(([id]) => id !== 'gold')], show: s.kind === 'door' },
      { key: 'rest', label: 'Rest', type: 'select', options: [['long', 'Long rest (full recovery)'], ['short', 'Short rest']], show: s.kind === 'shrine' },
      { key: 'opensX', label: 'Opens wall at X', type: 'number', min: 0, show: s.kind === 'lever' },
      { key: 'opensY', label: 'Opens wall at Y', type: 'number', min: 0, show: s.kind === 'lever' },
      { key: 'damage', label: isFitd ? 'Harm level (1 lesser, 2 moderate, 3 severe)' : 'Damage (dice; DEX save for half)', show: s.kind === 'trap' },
    ];
    case 'quests': return [
      { key: 'name', label: 'Name' },
      { key: 'stages', label: 'Stages (in order; the last one completes the quest)', type: 'stages', wide: true },
      { key: 'reward', label: 'Reward', type: 'reward', wide: true },
    ];
    default: return [];
  }
}

function inputFor(spec, f, onChange) {
  const v = spec[f.key];
  const set = (val) => { spec[f.key] = val; onChange(f); };
  switch (f.type) {
    case 'select': return h('select', { onchange: (e) => set(e.target.value) }, options(f.options, v));
    case 'number': return h('input', { type: 'number', min: f.min, max: f.max, value: v ?? '', oninput: (e) => set(e.target.value === '' ? '' : Number(e.target.value)) });
    case 'color': return h('input', { type: 'color', value: v || '#cccccc', oninput: (e) => set(e.target.value) });
    case 'textarea': return h('textarea', { oninput: (e) => set(e.target.value) }, v ?? '');
    case 'itemlist': return itemList(spec, f.key, onChange);
    case 'topics': return topicsEditor(spec, onChange);
    case 'stages': return stagesEditor(spec, onChange);
    case 'reward': return rewardEditor(spec, onChange);
    case 'questStage': return questStageEditor(spec, onChange);
    default: return h('input', { type: 'text', maxlength: f.maxlength, value: v ?? '', oninput: (e) => set(e.target.value) });
  }
}

function itemList(spec, key, onChange) {
  spec[key] ??= [];
  const wrap = h('div', { class: 'rows' });
  const draw = () => {
    wrap.replaceChildren(
      ...spec[key].map((it, i) => h('div', { class: 'row' },
        h('select', { class: 'grow', 'aria-label': 'Item', onchange: (e) => { it.item = e.target.value; onChange(); } }, options(itemOptions(), it.item)),
        h('input', { type: 'number', min: 1, value: it.qty ?? 1, style: 'width:70px', 'aria-label': 'Quantity', oninput: (e) => { it.qty = Number(e.target.value) || 1; onChange(); } }),
        h('button', { class: 'danger', onclick: () => { spec[key].splice(i, 1); onChange(); draw(); } }, 'Remove'))),
      h('div', {}, h('button', { onclick: () => { spec[key].push({ item: itemOptions()[0][0], qty: 1 }); onChange(); draw(); } }, '+ Add item')),
    );
  };
  draw();
  return wrap;
}

function questStageEditor(spec, onChange) {
  spec.onDefeat ??= {};
  return h('div', { class: 'row' },
    h('select', { class: 'grow', onchange: (e) => { spec.onDefeat.quest = e.target.value; onChange(); } }, options(questOptions(), spec.onDefeat.quest)),
    h('label', {}, 'stage #'),
    h('input', { type: 'number', min: 1, style: 'width:70px', value: spec.onDefeat.stage ?? '', oninput: (e) => { spec.onDefeat.stage = e.target.value; onChange(); } }));
}

function stagesEditor(spec, onChange) {
  const wrap = h('div', { class: 'rows' });
  const draw = () => wrap.replaceChildren(
    ...spec.stages.map((st, i) => h('div', { class: 'row' },
      h('strong', {}, `${i + 1}.`),
      h('input', { type: 'text', class: 'grow', value: typeof st === 'object' ? st.text : st, oninput: (e) => { spec.stages[i] = e.target.value; onChange(); } }),
      h('button', { class: 'danger', onclick: () => { spec.stages.splice(i, 1); onChange(); draw(); } }, 'Remove'))),
    h('div', {}, h('button', { onclick: () => { spec.stages.push('New stage'); onChange(); draw(); } }, '+ Add stage')));
  draw();
  return wrap;
}

function rewardEditor(spec, onChange) {
  spec.reward ??= {};
  const r = spec.reward;
  return h('div', { class: 'row' },
    h('label', {}, 'XP'), h('input', { type: 'number', min: 0, style: 'width:90px', value: r.xp ?? '', oninput: (e) => { r.xp = e.target.value; onChange(); } }),
    h('label', {}, kit().currency ?? 'gold'), h('input', { type: 'number', min: 0, style: 'width:90px', value: r.gold ?? '', oninput: (e) => { r.gold = e.target.value; onChange(); } }),
    h('label', {}, 'item'), h('select', { onchange: (e) => { r.item = e.target.value; onChange(); } }, options([['', '(none)'], ...itemOptions()], r.item)));
}

function topicsEditor(spec, onChange) {
  spec.topics ??= [];
  const wrap = h('div', { class: 'rows' });
  const draw = () => wrap.replaceChildren(
    ...spec.topics.map((t, i) => {
      const quest = ['startQuest', 'setQuestStage', 'completeQuest'].includes(t.action);
      return h('div', { class: 'topic' },
        h('div', { class: 'field' }, h('label', {}, 'Player asks'), h('input', { type: 'text', value: t.ask ?? '', oninput: (e) => { t.ask = e.target.value; onChange(); } })),
        h('div', { class: 'field' }, h('label', {}, 'Then'), h('select', { onchange: (e) => { t.action = e.target.value; onChange(); draw(); } }, options(Object.entries(TOPIC_ACTIONS), t.action ?? 'none'))),
        h('div', { class: 'field full' }, h('label', {}, `${spec.name || 'They'} answer`), h('textarea', { oninput: (e) => { t.answer = e.target.value; onChange(); } }, t.answer ?? '')),
        quest && h('div', { class: 'field' }, h('label', {}, 'Quest'), h('select', { onchange: (e) => { t.quest = e.target.value; onChange(); } }, options(questOptions(), t.quest))),
        t.action === 'setQuestStage' && h('div', { class: 'field' }, h('label', {}, 'Move to stage #'), h('input', { type: 'number', min: 1, value: t.stage ?? '', oninput: (e) => { t.stage = e.target.value; onChange(); } })),
        (t.action === 'setQuestStage' || t.action === 'completeQuest') && h('div', { class: 'field' }, h('label', {}, 'Only when the quest is at stage # (blank = any)'), h('input', { type: 'number', min: 1, value: t.needStage ?? '', oninput: (e) => { t.needStage = e.target.value; onChange(); } })),
        t.action === 'giveItem' && h('div', { class: 'field' }, h('label', {}, 'Item'), h('select', { onchange: (e) => { t.item = e.target.value; onChange(); } }, options([['', '(choose)'], ...itemOptions()], t.item))),
        t.action === 'giveItem' && h('div', { class: 'field' }, h('label', {}, 'How many'), h('input', { type: 'number', min: 1, value: t.qty ?? 1, oninput: (e) => { t.qty = e.target.value; onChange(); } })),
        h('div', { class: 'full' }, h('button', { class: 'danger', onclick: () => { spec.topics.splice(i, 1); onChange(); draw(); } }, 'Remove topic')));
    }),
    h('div', {}, h('button', { onclick: () => { spec.topics.push({ ask: 'Tell me about yourself.', answer: '', action: 'none' }); onChange(); draw(); } }, '+ Add topic')));
  draw();
  return wrap;
}

// ======================================================================= sidebar
function renderNav() {
  const nav = $('nav');
  nav.replaceChildren();
  for (const [list, def] of Object.entries(LISTS)) {
    nav.append(h('h3', {}, `${def.title} (${P()[list].length})`,
      h('button', { title: `Add ${def.one}`, onclick: () => { const s = def.add(); sel = { list, id: s.id }; save(); render(); } }, '+')));
    for (const s of P()[list]) {
      nav.append(h('button', {
        class: `entry${sel.list === list && sel.id === s.id ? ' sel' : ''}`,
        onclick: () => { sel = { list, id: s.id }; render(); },
      }, h('span', { class: 'g', style: `color:${s.color || 'inherit'}` }, def.glyph(s)), ' ', s.name || s.id, ' ', h('small', {}, def.sub(s))));
    }
  }
}

// ======================================================================= editor
function render() {
  renderNav();
  const ed = $('editor');
  ed.replaceChildren();
  const def = LISTS[sel.list];
  const spec = P()[sel.list].find((s) => s.id === sel.id);
  if (!spec) {
    ed.append(h('h2', {}, def.title), h('p', { class: 'help' }, def.help),
      h('button', { class: 'primary', onclick: () => { const s = def.add(); sel = { list: sel.list, id: s.id }; save(); render(); } }, `+ New ${def.one}`));
    return;
  }
  ed.append(h('h2', {}, spec.name || spec.id), h('p', { class: 'help' }, def.help, h('br'), h('small', {}, `id: ${spec.id}`)));
  if (sel.list === 'maps') { ed.append(mapEditor(spec)); return; }

  const grid = h('div', { class: 'grid' });
  const onChange = (f) => {
    save();
    if (f?.key === 'name' || f?.key === 'glyph' || f?.key === 'color' || f?.key === 'tier' || f?.key === 'level' || f?.key === 'kind' || f?.key === 'weight' || f?.key === 'role') renderNav();
    if (f?.rerender || (f?.key === 'kind' && sel.list === 'weapons')) render();
    if (f?.key === 'name') ed.querySelector('h2').textContent = spec.name || spec.id;
  };
  for (const f of fieldsFor(sel.list, spec)) {
    if (f.show === false) continue;
    const input = inputFor(spec, f, onChange);
    // when the name is finished, the id follows it (references are updated)
    if (f.key === 'name') input.addEventListener('change', () => { sel.id = creator.rename(spec.id, spec.name); save(); render(); });
    grid.append(h('div', { class: `field${f.wide ? ' wide' : ''}` }, h('label', {}, f.label), input));
  }
  ed.append(grid);
  ed.append(h('details', {}, h('summary', {}, 'Preview: what the engine will get'), h('div', { class: 'preview' }, previewOf(sel.list, spec))));
  ed.append(h('p', {}, h('button', { class: 'danger', onclick: () => removeEntry(sel.list, spec.id) }, `Delete ${def.one}`)));
}

function previewOf(list, spec) {
  try {
    const mod = creator.build();
    const data = list === 'quests' ? mod.quests[spec.id] : list === 'characters' || list === 'enemies' || list === 'objects' ? (mod.templates[spec.id] ?? '(traps become map triggers)') : mod.items[spec.id];
    return JSON.stringify(data, null, 2);
  } catch (err) {
    return `Cannot build yet: ${err.message}`;
  }
}

function removeEntry(list, id) {
  if (!confirm('Delete this? Map placements of it are removed too.')) return;
  P()[list] = P()[list].filter((s) => s.id !== id);
  for (const m of P().maps) m.placements = (m.placements ?? []).filter((pl) => pl.ref !== id);
  sel = { list, id: P()[list][0]?.id ?? null };
  save();
  render();
}

// ======================================================================= map editor
const TILE = 24;
let tool = { mode: 'paint', char: '#', ref: null };

function placeables() {
  return [
    ...P().characters.map((s) => ({ id: s.id, label: `${s.name} (${ROLES[s.role]})`, glyph: LISTS.characters.glyph(s), color: s.color || '#f5cba7' })),
    ...P().enemies.map((s) => ({ id: s.id, label: `${s.name} (enemy)`, glyph: LISTS.enemies.glyph(s), color: s.color || '#e74c3c' })),
    ...P().objects.map((s) => ({ id: s.id, label: `${s.name} (${s.kind})`, glyph: LISTS.objects.glyph(s), color: s.color || OBJECT_KINDS[s.kind]?.color })),
  ];
}

function resizeRows(m, w, hgt) {
  const rows = [];
  for (let y = 0; y < hgt; y++) rows.push((m.rows[y] ?? '').padEnd(w, '.').slice(0, w));
  m.rows = rows;
  m.placements = m.placements.filter((p) => p.x < w && p.y < hgt);
}

function mapEditor(m) {
  const wrap = h('div', {});
  const width = (m.rows[0] ?? '').length;
  const height = m.rows.length;
  wrap.append(h('div', { class: 'grid' },
    h('div', { class: 'field' }, h('label', {}, 'Name'), h('input', { type: 'text', value: m.name, oninput: (e) => { m.name = e.target.value; save(); renderNav(); },
      onchange: () => { sel.id = creator.rename(m.id, m.name); save(); render(); } })),
    h('div', { class: 'field' }, h('label', {}, 'Width'), h('input', { type: 'number', min: 5, max: 80, value: width, onchange: (e) => { resizeRows(m, Number(e.target.value), m.rows.length); save(); render(); } })),
    h('div', { class: 'field' }, h('label', {}, 'Height'), h('input', { type: 'number', min: 5, max: 60, value: height, onchange: (e) => { resizeRows(m, (m.rows[0] ?? '').length, Number(e.target.value)); save(); render(); } })),
    h('div', { class: 'field wide' }, h('label', {}, 'Message the first time the party arrives'), h('input', { type: 'text', value: m.intro ?? '', oninput: (e) => { m.intro = e.target.value; save(); } }))));

  // ---- toolbar
  const bar = h('div', { class: 'toolbar' });
  const toolBtn = (label, active, onclick, extra = {}) => h('button', { class: `tool ${extra.cls ?? ''}${active ? ' sel' : ''}`, onclick, title: extra.title, style: extra.style }, label);
  for (const [ch, t] of Object.entries(TILE_PALETTE)) {
    bar.append(toolBtn(`${t.glyph === ' ' ? '·' : t.glyph} ${t.name}`, tool.mode === 'paint' && tool.char === ch, () => { tool = { mode: 'paint', char: ch }; render(); }, { cls: 'swatch', style: `color:${t.color === '#000000' ? '#777' : t.color}` }));
  }
  wrap.append(h('div', { class: 'help' }, 'Paint tiles (click and drag):'), bar);
  const things = placeables();
  const bar2 = h('div', { class: 'toolbar' },
    h('span', { class: 'help', style: 'margin:0' }, 'Place:'),
    h('select', { onchange: (e) => { tool = { mode: 'place', ref: e.target.value }; render(); } },
      options([['', things.length ? '(choose what to place)' : '(create characters, enemies or objects first)'], ...things.map((t) => [t.id, t.label])], tool.mode === 'place' ? tool.ref : '')),
    toolBtn('✖ Erase thing', tool.mode === 'erase', () => { tool = { mode: 'erase' }; render(); }),
    toolBtn('> Add exit', tool.mode === 'exit', () => { tool = { mode: 'exit' }; render(); }, { title: 'Click a tile: walking onto it takes the party to another map' }),
    toolBtn('▦ Encounter zone', tool.mode === 'encounter', () => { tool = { mode: 'encounter' }; render(); }, { title: 'Drag a rectangle: random fights while walking inside it' }));
  wrap.append(bar2);

  // ---- canvas
  const canvas = h('canvas', { width: width * TILE, height: height * TILE });
  const coords = h('div', { class: 'coords' }, ' ');
  wrap.append(canvas, coords);
  const ctx = canvas.getContext('2d');
  const look = Object.fromEntries(things.map((t) => [t.id, t]));
  const draw = (dragRect) => {
    ctx.font = `${TILE - 6}px ui-monospace, monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    m.rows.forEach((row, y) => [...row].forEach((ch, x) => {
      const t = TILE_PALETTE[ch] ?? TILE_PALETTE['.'];
      ctx.fillStyle = t.passable ? '#1b1714' : '#0b0908';
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
      ctx.fillStyle = t.color;
      ctx.fillText(t.glyph, x * TILE + TILE / 2, y * TILE + TILE / 2 + 1);
    }));
    for (const enc of m.encounters ?? []) {
      ctx.fillStyle = 'rgba(224,90,74,0.18)'; ctx.fillRect(enc.x * TILE, enc.y * TILE, enc.w * TILE, enc.h * TILE);
      ctx.strokeStyle = '#e05a4a'; ctx.strokeRect(enc.x * TILE + 0.5, enc.y * TILE + 0.5, enc.w * TILE - 1, enc.h * TILE - 1);
    }
    for (const ex of m.exits ?? []) {
      ctx.fillStyle = '#3a2f22'; ctx.fillRect(ex.x * TILE, ex.y * TILE, TILE, TILE);
      ctx.fillStyle = '#f1c40f'; ctx.fillText('>', ex.x * TILE + TILE / 2, ex.y * TILE + TILE / 2 + 1);
    }
    for (const pl of m.placements ?? []) {
      const t = look[pl.ref];
      ctx.fillStyle = '#1b1714'; ctx.fillRect(pl.x * TILE, pl.y * TILE, TILE, TILE);
      ctx.fillStyle = t?.color ?? '#fff';
      ctx.fillText(t?.glyph ?? '?', pl.x * TILE + TILE / 2, pl.y * TILE + TILE / 2 + 1);
      if (P().characters.find((c) => c.id === pl.ref)?.role === 'player') { ctx.strokeStyle = '#e0a040'; ctx.lineWidth = 2; ctx.strokeRect(pl.x * TILE + 1, pl.y * TILE + 1, TILE - 2, TILE - 2); ctx.lineWidth = 1; }
    }
    if (dragRect) { ctx.strokeStyle = '#e0a040'; ctx.strokeRect(dragRect.x * TILE, dragRect.y * TILE, dragRect.w * TILE, dragRect.h * TILE); }
  };
  draw();

  const cell = (ev) => {
    const r = canvas.getBoundingClientRect();
    return { x: Math.floor(((ev.clientX - r.left) * canvas.width / r.width) / TILE), y: Math.floor(((ev.clientY - r.top) * canvas.height / r.height) / TILE) };
  };
  let down = null;
  const paint = ({ x, y }) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const row = [...m.rows[y]]; row[x] = tool.char; m.rows[y] = row.join('');
  };
  const apply = (c) => {
    if (tool.mode === 'paint') paint(c);
    else if (tool.mode === 'place' && tool.ref) {
      m.placements = m.placements.filter((p) => !(p.x === c.x && p.y === c.y));
      // enemies, traps, signs, rest spots and decorations can be placed many times;
      // characters, chests, doors and levers exist once (placing again moves them)
      const many = P().enemies.some((e) => e.id === tool.ref)
        || P().objects.some((o) => o.id === tool.ref && ['trap', 'sign', 'shrine', 'decoration'].includes(o.kind));
      if (!many) for (const mm of P().maps) mm.placements = mm.placements.filter((p) => p.ref !== tool.ref);
      m.placements.push({ ref: tool.ref, x: c.x, y: c.y });
    } else if (tool.mode === 'erase') {
      m.placements = m.placements.filter((p) => !(p.x === c.x && p.y === c.y));
      m.exits = (m.exits ?? []).filter((p) => !(p.x === c.x && p.y === c.y));
      m.encounters = (m.encounters ?? []).filter((e) => !(c.x >= e.x && c.y >= e.y && c.x < e.x + e.w && c.y < e.y + e.h));
    } else if (tool.mode === 'exit') {
      const other = P().maps.find((mm) => mm !== m) ?? m;
      (m.exits ??= []).push({ x: c.x, y: c.y, to: other.id, tx: 1, ty: 1 });
    }
  };
  canvas.addEventListener('pointerdown', (ev) => {
    const c = cell(ev);
    down = c;
    if (tool.mode === 'encounter') return;
    apply(c);
    draw();
    if (tool.mode !== 'paint') { save(); render(); }
  });
  canvas.addEventListener('pointermove', (ev) => {
    const c = cell(ev);
    const here = (m.placements ?? []).find((p) => p.x === c.x && p.y === c.y);
    coords.textContent = `x ${c.x}, y ${c.y} · ${TILE_PALETTE[m.rows[c.y]?.[c.x]]?.name ?? ''}${here ? ` · ${look[here.ref]?.label ?? here.ref}` : ''}`;
    if (!down) return;
    if (tool.mode === 'paint') { paint(c); draw(); }
    if (tool.mode === 'encounter') draw(rectOf(down, c));
  });
  const rectOf = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 });
  canvas.addEventListener('pointerup', (ev) => {
    if (!down) return;
    if (tool.mode === 'encounter') {
      (m.encounters ??= []).push({ ...rectOf(down, cell(ev)), chance: 10, enemies: P().enemies[0] ? [P().enemies[0].id] : [], text: '' });
      down = null; save(); render(); return;
    }
    down = null;
    if (tool.mode === 'paint') save();
  });
  canvas.addEventListener('pointerleave', () => { if (down && tool.mode === 'paint') save(); down = null; });

  // ---- exits & encounters
  if (m.exits?.length) {
    wrap.append(h('h3', {}, 'Exits'), h('div', { class: 'rows' }, m.exits.map((ex, i) => h('div', { class: 'row' },
      `(${ex.x}, ${ex.y}) leads to`,
      h('select', { onchange: (e) => { ex.to = e.target.value; save(); } }, options(mapOptions(), ex.to)),
      'arriving at x', h('input', { type: 'number', min: 0, style: 'width:64px', value: ex.tx, oninput: (e) => { ex.tx = Number(e.target.value); save(); } }),
      'y', h('input', { type: 'number', min: 0, style: 'width:64px', value: ex.ty, oninput: (e) => { ex.ty = Number(e.target.value); save(); } }),
      h('button', { class: 'danger', onclick: () => { m.exits.splice(i, 1); save(); render(); } }, 'Remove')))));
  }
  if (m.encounters?.length) {
    wrap.append(h('h3', {}, 'Random encounter zones'), h('div', { class: 'rows' }, m.encounters.map((enc, i) => h('div', { class: 'row' },
      `(${enc.x}, ${enc.y}) ${enc.w}×${enc.h}: chance per step`,
      h('input', { type: 'number', min: 1, max: 100, style: 'width:64px', value: enc.chance, oninput: (e) => { enc.chance = Number(e.target.value); save(); } }), '%  enemies:',
      ...P().enemies.map((en) => h('label', {}, h('input', { type: 'checkbox', checked: enc.enemies.includes(en.id), onchange: (e) => {
        if (e.target.checked) enc.enemies.push(en.id); else enc.enemies = enc.enemies.filter((x) => x !== en.id); save();
      } }), ` ${en.name}`)),
      h('label', {}, ' ×2 ', h('input', { type: 'checkbox', checked: enc.enemies.length > new Set(enc.enemies).size, onchange: (e) => {
        enc.enemies = e.target.checked ? [...new Set(enc.enemies), ...new Set(enc.enemies)] : [...new Set(enc.enemies)]; save();
      } })),
      h('input', { type: 'text', class: 'grow', placeholder: 'Message (e.g. Wolves attack!)', value: enc.text ?? '', oninput: (e) => { enc.text = e.target.value; save(); } }),
      h('button', { class: 'danger', onclick: () => { m.encounters.splice(i, 1); save(); render(); } }, 'Remove')))));
  }
  wrap.append(h('p', { class: 'help' }, 'Tip: the game starts where your player character is placed (outlined in gold).'),
    h('p', {}, h('button', { class: 'danger', onclick: () => removeEntry('maps', m.id) }, 'Delete map')));
  return wrap;
}

// ======================================================================= validation & header
let validateTimer = null;
function scheduleValidate() {
  clearTimeout(validateTimer);
  validateTimer = setTimeout(validate, 250);
}
function validate() {
  const problems = creator.validate();
  const st = $('status');
  st.className = problems.length ? 'bad' : 'ok';
  st.replaceChildren(problems.length
    ? h('div', {}, `⚠ ${problems.length} thing${problems.length > 1 ? 's' : ''} to fix before playing:`, h('ul', {}, problems.slice(0, 8).map((p) => h('li', {}, p))))
    : h('div', {}, `✔ Ready to play: ${P().characters.length} characters, ${P().enemies.length} enemies, ${P().maps.length} maps (${creator.ruleset.name}).`));
  if (cloud && P().gameId) {
    const url = new URL(`../../examples/web/?game=${encodeURIComponent(P().gameId)}`, location.href).href;
    st.append(h('div', {}, 'Share link (updated each time you press ▶ Play): ', h('a', { href: url, target: '_blank' }, url)));
  }
  return problems;
}

$('projectName').addEventListener('input', (e) => { P().name = e.target.value; save(); });
$('ruleset').addEventListener('change', (e) => {
  if (!confirm('Switch the rules system? Classes, tiers and weapons are re-interpreted by the new rules; your story, maps and characters are kept.')) {
    e.target.value = creator.ruleset.id; return;
  }
  const p = structuredClone(P());
  p.ruleset = e.target.value;
  const next = RULESETS[p.ruleset].create;
  const classes = Object.keys(next.classes);
  const armory = next.armory();
  const custom = new Set([...p.weapons, ...p.armor].map((x) => x.id));
  const keep = (id) => (!id || custom.has(id) || armory[id] ? id : '');
  for (const c of [...p.characters, ...p.enemies]) { c.weapon = keep(c.weapon); c.armor = keep(c.armor); }
  for (const c of p.characters) if (!classes.includes(c.class)) c.class = classes[0];
  load(p);
});
$('btnNew').addEventListener('click', () => {
  const choice = prompt('Start a new project:\n  1 = the example "The Bandit Camp"\n  2 = empty project\n(your current project will be replaced; save it first if you want to keep it)', '1');
  if (choice === null) return;
  const rs = RULESETS[$('ruleset').value];
  load(choice.trim() === '2' ? { ...emptyProject(rs.id), maps: [] } : exampleProject(rs));
});
$('btnSave').addEventListener('click', () => download(`${creator.build().id}.project.json`, P()));
$('btnExport').addEventListener('click', () => {
  const problems = validate();
  if (problems.length && !confirm(`There are ${problems.length} problems. Export anyway?`)) return;
  download(`${creator.build().id}.json`, creator.build());
});
$('btnImport').addEventListener('click', async () => {
  let rows = [];
  try { rows = (await store.list('projects')).filter((r) => r.id !== P().uid); } catch (err) { alert(`Could not list projects: ${err.message}`); }
  if (!rows.length) { $('fileInput').click(); return; }
  const where = cloud ? 'in the cloud' : 'in this browser';
  const pick = prompt(`Open a project saved ${where}:\n\n${rows.map((r, i) => `  ${i + 1}. ${r.name ?? r.id} (${r.ruleset ?? '?'})`).join('\n')}\n\nType its number, or F to open a file.`, '1');
  if (pick === null) return;
  if (pick.trim().toLowerCase() === 'f') { $('fileInput').click(); return; }
  const row = rows[Number(pick) - 1];
  if (!row) return;
  const data = await store.get('projects', row.id).catch(() => null);
  if (data?.characters) load(data); else alert('That project could not be loaded.');
});
$('fileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data.characters || !data.maps) throw new Error('This is not a Creator project (exported games cannot be edited; open the .project.json file).');
    load(data);
  } catch (err) { alert(`Could not open: ${err.message}`); }
  e.target.value = '';
});
$('btnPlay').addEventListener('click', async () => {
  const problems = validate();
  if (problems.length) { alert(`Fix these first:\n\n• ${problems.join('\n• ')}`); return; }
  // open the tab now (popup blockers allow it during the click), point it at the game once published
  const tab = window.open('about:blank', '_blank');
  try {
    P().gameId ??= newId();
    const mod = creator.build();
    await store.put('games', P().gameId, mod, { name: mod.name, ruleset: mod.ruleset });
    save();
    const url = new URL(`../../examples/web/?game=${encodeURIComponent(P().gameId)}`, location.href).href;
    if (tab) tab.location.href = url; else location.href = url;
  } catch (err) {
    tab?.close();
    alert(`Could not publish the game: ${err.message}`);
  }
});

// ======================================================================= start
let saved = null;
try { saved = JSON.parse(localStorage.getItem(STORE) ?? 'null'); } catch { saved = null; }
if (cloud) {
  // prefer the cloud copy of the project that was open last
  const current = (() => { try { return localStorage.getItem(CURRENT); } catch { return null; } })();
  if (current) saved = (await store.get('projects', current).catch(() => null)) ?? saved;
}
load(saved?.characters ? saved : exampleProject(RULESETS.srd5e));
badge();
