// Visual Creator: make characters, enemies, items, objects, quests and maps
// with forms and a map painter, then play or export the game.
// Everything here is a thin UI over src/create/Creator.js.
import { Creator, migrateProject, TILE_PALETTE, OBJECT_KINDS, TOPIC_ACTIONS, ROLES, OBJECTIVE_TYPES, MAP_SIZES, MAP_LIMITS, MAP_FILLS, PROP_PRESETS, exampleProject, emptyProject, createStore, newId, slug } from '../../src/index.js';
import { AsciiRenderer, IsoRenderer, sceneFromMapSpec } from '../../src/render/index.js';
import { storyUI } from './story.js';
import { rulesUI } from './rules.js';
import { lookStudio } from './looks.js';
import { modelStudio } from './objects.js';
import { worldUI } from './world.js';
import { defaultModel } from '../../src/render/model.js';
import { weaponShape } from '../../src/render/look.js';
import { rulesets, rulesetFor, normalizeRules, RULE_PRESETS } from '../../rulesets/index.js';

const RULESETS = { heroic: rulesets.heroic, pool: rulesets.pool };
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
  project = migrateProject(project);
  const rs = rulesetFor(project);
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

const go = (list, id) => { sel = { list, id }; render(); };

/** Rebuild the ruleset after the Rules Studio changed project.rules. */
function rulesChanged(rerender) {
  const p = P();
  creator = new Creator(rulesetFor(p), p);
  save();
  if (rerender) render();
}

/** Switch the project to home-made rules (`spec`), keeping its content. */
function switchRules(next) {
  const p = structuredClone(P());
  if (next === 'custom' || typeof next === 'object') {
    p.ruleset = 'custom';
    p.rules = typeof next === 'object' ? next : (p.rules ?? normalizeRules(RULE_PRESETS.d20_over.rules));
  } else {
    p.ruleset = next;
    delete p.rules;
  }
  const kitNext = rulesetFor(p).create;
  const classes = Object.keys(kitNext.classes);
  const armory = kitNext.armory();
  const custom = new Set([...p.weapons, ...p.armor].map((x) => x.id));
  const keep = (id) => (!id || custom.has(id) || armory[id] ? id : '');
  for (const c of [...p.characters, ...p.enemies]) { c.weapon = keep(c.weapon); c.armor = keep(c.armor); }
  for (const c of p.characters) if (!classes.includes(c.class)) c.class = classes[0];
  const keepSel = sel;
  load(p);
  sel = keepSel;
  rulesPage.reset();
  render();
}

const world = worldUI({ h, options, P, creator: () => creator, render: () => render(), changed: () => save() });

const rulesPage = rulesUI({
  h, options, P,
  creator: () => creator,
  changed: rulesChanged,
  useRules: (spec) => switchRules(spec),
});
const story = storyUI({
  h, options, P, kit, save, itemOptions, go,
  creator: () => creator,
  render: () => render(),
  remove: (list, id) => removeEntry(list, id),
  renameSelected: (name) => { sel.id = creator.rename(sel.id, name); save(); render(); },
});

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
    add: () => creator.object({ name: 'New Chest', kind: 'chest', model: defaultModel('chest') }), sub: (s) => OBJECT_KINDS[s.kind]?.label ?? s.kind,
    glyph: (s) => s.glyph || OBJECT_KINDS[s.kind]?.glyph || 'o' },
  quests: { title: 'Quests', one: 'quest', help: 'Stages with objectives (talk, defeat, collect, use, reach a place), branches on the player\'s choices, and endings with rewards.',
    add: () => creator.quest({ name: 'New Quest', start: { how: 'topic' }, stages: [{ id: 's1', text: 'Do the thing.', objectives: [] }, { id: 's2', text: 'Done!', end: 'complete' }] }),
    sub: (s) => `${s.stages.length} stages`, glyph: () => '?' },
  maps: { title: 'World', one: 'map', help: 'Paint tiles, place characters/enemies/objects, add exits between maps and random encounter zones.',
    form: true, add: () => creator.map({ name: 'New Map', size: 'small' }), sub: (s) => `${(s.rows[0] ?? '').length}×${s.rows.length}`, glyph: () => '#' },
};

// ======================================================================= fields
function fieldsFor(list, s) {
  const k = kit();
  const L = k.labels ?? {};
  const has = (f) => k.features?.[f] !== false;
  switch (list) {
    case 'characters': return [
      { key: 'name', label: 'Name' },
      { key: 'role', label: 'Role', type: 'select', options: Object.entries(ROLES), rerender: true },
      { key: 'class', label: L.class ?? 'Class', type: 'select', options: Object.entries(k.classes ?? {}) },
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
      { key: 'armor', label: 'Armor', type: 'select', options: armorOptions(), show: has('enemyArmor') },
      { key: 'aggro', label: 'Notices you within (tiles, 0 = only when bumped)', type: 'number', min: 0, max: 12 },
      { key: 'gold', label: `${Currency()} dropped (number or dice, e.g. 1d6)` },
      { key: 'xp', label: 'XP (blank = automatic)', type: 'number', min: 0 },
      { key: 'loot', label: 'Loot', type: 'itemlist', wide: true },
      { key: 'onDefeat', label: 'When defeated, move a quest to a stage', type: 'questStage', wide: true },
      { key: 'tags', label: `Extra tags (advanced${L.tagsHint ? `: ${L.tagsHint}` : ''})`, wide: true },
    ];
    case 'weapons': return [
      { key: 'name', label: 'Name' },
      { key: 'kind', label: 'Kind', type: 'select', options: Object.entries(k.weaponKinds ?? {}) },
      { key: 'damage', label: 'Damage dice (optional, e.g. 2d6)', show: has('damageDice') },
      { key: 'damageType', label: 'Damage type', type: 'select', options: [['', '(from kind)'], ...(k.damageTypes ?? []).map((d) => [d, d])], show: has('damageDice') && (k.damageTypes ?? []).length > 0 },
      { key: 'range', label: 'Range in tiles (ranged only)', type: 'number', min: 1, show: s.kind === 'ranged' && has('ranges') },
      { key: 'bonus', label: L.weaponBonus ?? 'Bonus', type: 'number', min: 0, max: 3 },
      { key: 'value', label: 'Value', type: 'number', min: 0 },
    ];
    case 'armor': return [
      { key: 'name', label: 'Name' },
      { key: 'weight', label: 'Type', type: 'select', options: Object.entries(k.armorWeights ?? {}) },
      { key: 'bonus', label: L.armorBonus ?? 'Bonus', type: 'number', min: 0, max: 3 },
      { key: 'value', label: 'Value', type: 'number', min: 0 },
    ];
    case 'items': return [
      { key: 'name', label: 'Name' },
      { key: 'kind', label: 'Kind', type: 'select', options: [['potion', 'Healing potion'], ['key', 'Key'], ['treasure', 'Treasure'], ['misc', 'Other']], rerender: true },
      { key: 'heal', label: L.heal ?? 'Heals', show: s.kind === 'potion' },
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
      { key: 'damage', label: L.trapDamage ?? 'Damage', show: s.kind === 'trap' },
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
        t.action === 'setFlag' && h('div', { class: 'field' }, h('label', {}, 'Story flag to set (quests can branch on it)'), story.flagInput(t.flag, (v) => { t.flag = v; onChange(); })),
        h('div', { class: 'field' }, h('label', {}, 'Show this topic'), h('div', { class: 'inline' },
          h('select', { onchange: (e) => { const f = (t.needFlag ?? '').replace(/^!/, ''); t.needFlag = e.target.value === 'always' ? undefined : e.target.value === 'not' ? `!${f}` : f; onChange(); draw(); } },
            options([['always', 'always'], ['set', 'only if flag is set'], ['not', 'only if flag is NOT set']], t.needFlag === undefined ? 'always' : t.needFlag.startsWith('!') ? 'not' : 'set')),
          t.needFlag !== undefined ? story.flagInput((t.needFlag ?? '').replace(/^!/, ''), (v) => { t.needFlag = (t.needFlag ?? '').startsWith('!') ? `!${v}` : v; onChange(); }) : null)),
        h('div', { class: 'full' }, h('button', { class: 'danger', onclick: () => { spec.topics.splice(i, 1); onChange(); draw(); } }, 'Remove topic')));
    }),
    h('div', {}, h('button', { onclick: () => { spec.topics.push({ ask: 'Tell me about yourself.', answer: '', action: 'none' }); onChange(); draw(); } }, '+ Add topic')));
  draw();
  return wrap;
}

// ======================================================================= sidebar
function renderNav() {
  const nav = $('nav');
  nav.replaceChildren(
    h('button', { class: `entry storyentry${sel.list === 'rules' ? ' sel' : ''}`, onclick: () => go('rules', null) },
      h('span', { class: 'g' }, '⚙'), ' Rules ', h('small', {}, `${creator.ruleset.name}: dice, attributes, classes`)),
    h('button', { class: `entry storyentry${sel.list === 'tiles' ? ' sel' : ''}`, onclick: () => go('tiles', null) },
      h('span', { class: 'g' }, '🧱'), ' Tiles ', h('small', {}, `${(P().tiles ?? []).length} of your own: themes, patterns, heights`)),
    h('button', { class: `entry storyentry${sel.list === 'story' ? ' sel' : ''}`, onclick: () => go('story', null) },
      h('span', { class: 'g' }, '📖'), ' Story ', h('small', {}, 'opening, chapters, endings, flags')));
  for (const [list, def] of Object.entries(LISTS)) {
    nav.append(h('h3', {}, `${def.title} (${P()[list].length})`,
      h('button', { title: `Add ${def.one}`, onclick: () => {
        if (def.form) { sel = { list, id: null, creating: true }; render(); return; }
        const s = def.add(); sel = { list, id: s.id }; save(); render();
      } }, '+')));
    for (const s of P()[list]) {
      nav.append(h('button', {
        class: `entry${sel.list === list && sel.id === s.id ? ' sel' : ''}`,
        onclick: () => { sel = { list, id: s.id }; render(); },
      }, h('span', { class: 'g', style: `color:${s.color || 'inherit'}` }, def.glyph(s)), ' ', s.name || s.id, ' ', h('small', {}, def.sub(s))));
    }
  }
}

// ======================================================================= editor
let lastSel = '';
function render() {
  renderNav();
  const ed = $('editor');
  ed.replaceChildren();
  // a different thing was opened: show the top of its form
  const key = `${sel.list}:${sel.id}:${!!sel.creating}`;
  if (key !== lastSel) { lastSel = key; if (ed.getBoundingClientRect().top < 0) scrollTo({ top: 0 }); }
  if (sel.list === 'story') { mapUI.m = null; ed.append(story.storyEditor()); return; }
  if (sel.list !== 'tiles') world.dispose();
  if (sel.list === 'rules') { mapUI.m = null; ed.append(rulesPage.rulesEditor()); return; }
  if (sel.list === 'tiles') { mapUI.m = null; ed.append(world.tilesEditor()); return; }
  const def = LISTS[sel.list];
  const spec = P()[sel.list].find((s) => s.id === sel.id);
  if (sel.list !== 'maps' || !spec) { mapUI.m = null; }
  if (sel.list === 'maps' && (sel.creating || !spec)) { ed.append(newMapForm()); return; }
  if (!spec) {
    ed.append(h('h2', {}, def.title), h('p', { class: 'help' }, def.help),
      h('button', { class: 'primary', onclick: () => { const s = def.add(); sel = { list: sel.list, id: s.id }; save(); render(); } }, `+ New ${def.one}`));
    return;
  }
  ed.append(h('h2', {}, spec.name || spec.id), h('p', { class: 'help' }, def.help, h('br'), h('small', {}, `id: ${spec.id}`)));
  if (sel.list === 'maps') { ed.append(mapEditor(spec)); return; }
  if (sel.list === 'quests') { ed.append(story.questEditor(spec)); return; }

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
  if (sel.list === 'characters' || sel.list === 'enemies') {
    ed.append(h('h3', {}, '🎨 Look'), h('p', { class: 'help' }, 'Build how it looks: pick a preset, then change the body, sizes, colors, clothes and extras. Highlighted choices without a mark are automatic (guessed from the name).'),
      lookStudio({ h, options, spec, kind: sel.list === 'enemies' ? 'enemy' : 'npc', onChange: () => save(), gear: () => gearOf(spec) }));
  }
  if (sel.list === 'objects' && spec.kind !== 'trap') {
    ed.append(h('h3', {}, '🧱 Model'), h('p', { class: 'help' }, 'Build how it looks from 3D shapes: start from the library, add boxes, cylinders, balls, cones, ramps and flames, then size, color and place them. What it does (chest, door, sign…) is set above.'),
      modelStudio({ h, options, spec, onChange: () => { save(); if (mapUI.renderer) redrawMap?.(); } }));
  }
  const uses = creator.usages(spec.id);
  if (uses.length) {
    ed.append(h('h3', {}, 'Used by'), h('div', { class: 'rows usedby' }, uses.map((u) => h('div', { class: 'row' },
      h('span', { class: 'grow' }, h('b', {}, u.where), ` · ${u.what}`), h('button', { onclick: () => go(u.list, u.id) }, 'Open')))));
  } else if (['characters', 'enemies', 'objects'].includes(sel.list)) {
    ed.append(h('p', { class: 'help' }, `Not placed on any map yet: open a map in World and pick "${spec.name}" under Place.`));
  }
  ed.append(h('details', {}, h('summary', {}, 'Preview: what the engine will get'), h('div', { class: 'preview' }, previewOf(sel.list, spec))));
  ed.append(h('p', {}, h('button', { class: 'danger', onclick: () => removeEntry(sel.list, spec.id) }, `Delete ${def.one}`)));
}

/** What a character or enemy holds, for the look preview: the weapon's shape and a shield. */
function gearOf(spec) {
  try {
    const mod = creator.build();
    const eq = mod.templates[spec.id]?.equipment ?? {};
    return { weapon: weaponShape(mod.items[eq.weapon] ? { id: eq.weapon, ...mod.items[eq.weapon] } : null), shield: !!eq.shield };
  } catch { return { weapon: 'none', shield: false }; }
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
  if (list === 'maps') mapUI.selected = null;
  sel = { list, id: P()[list][0]?.id ?? null };
  save();
  render();
}

// ======================================================================= map editor
// The map is drawn by the same renderers as the game: a top-down (ASCII) view
// or the isometric view. Both can be painted on. The canvas and its renderer
// survive re-renders of the form, so the camera stays where you left it.
const VIEW_KEY = 'crpg-creator-view';
let tool = { mode: 'terrain', shape: 'brush', char: '#', ref: null };
let terrainChar = '#'; // last tile chosen, kept while other tools are in use
const mapUI = { canvas: null, renderer: null, view: null, m: null, down: null, cell: null, selected: null };
mapUI.view = (() => { try { return localStorage.getItem(VIEW_KEY) ?? 'top'; } catch { return 'top'; } })();
const undoStack = new Map(); // map id → snapshots

function snapshot(m) {
  const stack = undoStack.get(m.id) ?? [];
  stack.push(JSON.stringify({ rows: m.rows, placements: m.placements, exits: m.exits, encounters: m.encounters, areas: m.areas, heights: m.heights ?? null, decor: m.decor ?? null }));
  if (stack.length > 60) stack.shift();
  undoStack.set(m.id, stack);
}
function undo(m) {
  const snap = undoStack.get(m.id)?.pop();
  if (!snap) return;
  Object.assign(m, JSON.parse(snap));
  if (!m.heights) delete m.heights;
  if (!m.decor) delete m.decor;
  save(); render();
}

function placeables() {
  return [
    ...P().characters.map((s) => ({ id: s.id, group: 'characters', label: s.name, sub: ROLES[s.role], glyph: LISTS.characters.glyph(s), color: s.color || '#f5cba7' })),
    ...P().enemies.map((s) => ({ id: s.id, group: 'enemies', label: s.name, sub: 'enemy', glyph: LISTS.enemies.glyph(s), color: s.color || '#e74c3c' })),
    ...P().objects.map((s) => ({ id: s.id, group: 'objects', label: s.name, sub: OBJECT_KINDS[s.kind]?.label.split(' (')[0] ?? s.kind, glyph: LISTS.objects.glyph(s), color: s.color || OBJECT_KINDS[s.kind]?.color })),
  ];
}

function mapScene(m) {
  const scene = sceneFromMapSpec(creator, m, { palette: creator.palette(), objectKinds: OBJECT_KINDS, highlight: tool.mode === 'place' ? tool.ref : null });
  if (mapUI.noLight) scene.light = null; // painting is easier in daylight
  return scene;
}

function ensureRenderer(m) {
  if (!mapUI.canvas) {
    mapUI.canvas = h('canvas', { class: 'mapcanvas' });
    const c = mapUI.canvas;
    c.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || ev.shiftKey) return;
      const cell = mapUI.renderer.pick(ev.clientX, ev.clientY);
      mapUI.down = cell;
      c.setPointerCapture?.(ev.pointerId);
      pointerDown(mapUI.m, cell);
    });
    c.addEventListener('pointermove', (ev) => {
      const cell = mapUI.renderer.pick(ev.clientX, ev.clientY);
      const same = mapUI.cell && mapUI.cell.x === cell.x && mapUI.cell.y === cell.y;
      mapUI.cell = cell;
      if (!same) { pointerMove(mapUI.m, cell); describeCell(mapUI.m, cell); }
    });
    c.addEventListener('pointerup', (ev) => {
      if (!mapUI.down) return;
      const from = mapUI.down;
      mapUI.down = null;
      pointerUp(mapUI.m, from, mapUI.renderer.pick(ev.clientX, ev.clientY));
    });
    c.addEventListener('pointerleave', () => { mapUI.renderer?.setHover(null); });
  }
  if (!mapUI.renderer || mapUI.renderer.kind !== (mapUI.view === 'iso' ? 'iso' : 'ascii')) {
    mapUI.renderer?.destroy();
    mapUI.renderer = mapUI.view === 'iso'
      ? new IsoRenderer(mapUI.canvas, { height: Math.max(380, Math.min(680, innerHeight - 260)), panButton: 'right' })
      : new AsciiRenderer(mapUI.canvas);
  }
  mapUI.m = m;
  mapUI.renderer.setScene(mapScene(m));
}

const redrawMap = (hover = null) => {
  if (!mapUI.m) return;
  mapUI.renderer.setScene(mapScene(mapUI.m));
  mapUI.renderer.setHover(hover);
};

const inMap = (m, { x, y }) => x >= 0 && y >= 0 && y < m.rows.length && x < (m.rows[0] ?? '').length;
const rectOf = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 });
const clampRect = (m, r) => {
  const W = (m.rows[0] ?? '').length; const H = m.rows.length;
  const x = Math.max(0, r.x); const y = Math.max(0, r.y);
  return { x, y, w: Math.min(W, r.x + r.w) - x, h: Math.min(H, r.y + r.h) - y };
};

function setTile(m, x, y, ch) {
  if (!inMap(m, { x, y }) || typeof ch !== 'string' || ch.length !== 1) return;
  const row = [...m.rows[y]]; row[x] = ch; m.rows[y] = row.join('');
}

function floodFill(m, start, ch) {
  const from = m.rows[start.y]?.[start.x];
  if (from === undefined || from === ch) return;
  const todo = [start];
  const W = m.rows[0].length; const H = m.rows.length;
  const grid = m.rows.map((r) => [...r]);
  while (todo.length) {
    const { x, y } = todo.pop();
    if (x < 0 || y < 0 || x >= W || y >= H || grid[y][x] !== from) continue;
    grid[y][x] = ch;
    todo.push({ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 });
  }
  m.rows = grid.map((r) => r.join(''));
}

/** The wall that goes with a floor, for the Room tool. */
const wallFor = (ch) => ({ _: 'X', ',': 'T', ':': 'T' }[ch] ?? '#');

function pointerDown(m, c) {
  if (!inMap(m, c)) return;
  const t = tool;
  if (t.mode === 'select') { mapUI.selected = c; render(); return; }
  if (['encounter', 'area'].includes(t.mode) || (t.mode === 'terrain' && ['rect', 'room'].includes(t.shape))) return; // drag a rectangle
  snapshot(m);
  if (t.mode === 'terrain' && t.shape === 'brush') { setTile(m, c.x, c.y, t.char); redrawMap(c); return; }
  if (t.mode === 'height' || t.mode === 'decor') { world.applyBrush(m, c, t); redrawMap(c); return; }
  if (t.mode === 'terrain' && t.shape === 'fill') { floodFill(m, c, t.char); }
  else if (t.mode === 'place' && t.ref) {
    m.placements = m.placements.filter((p) => !(p.x === c.x && p.y === c.y));
    // enemies, traps, signs, rest spots and decorations can be placed many times;
    // characters, chests, doors and levers exist once (placing again moves them)
    const many = P().enemies.some((e) => e.id === t.ref)
      || P().objects.some((o) => o.id === t.ref && ['trap', 'sign', 'shrine', 'decoration'].includes(o.kind));
    if (!many) for (const mm of P().maps) mm.placements = mm.placements.filter((p) => p.ref !== t.ref);
    m.placements.push({ ref: t.ref, x: c.x, y: c.y });
    mapUI.selected = c;
  } else if (t.mode === 'erase') {
    m.placements = m.placements.filter((p) => !(p.x === c.x && p.y === c.y));
    m.exits = (m.exits ?? []).filter((p) => !(p.x === c.x && p.y === c.y));
    const hit = (r) => c.x >= r.x && c.y >= r.y && c.x < r.x + r.w && c.y < r.y + r.h;
    m.encounters = (m.encounters ?? []).filter((e) => !hit(e));
    m.areas = (m.areas ?? []).filter((a) => !hit(a));
  } else if (t.mode === 'exit') {
    const other = P().maps.find((mm) => mm !== m) ?? m;
    (m.exits ??= []).push({ x: c.x, y: c.y, to: other.id, tx: 1, ty: 1 });
  }
  save(); render();
}

function pointerMove(m, c) {
  const t = tool;
  if (mapUI.down && t.mode === 'terrain' && t.shape === 'brush') { setTile(m, c.x, c.y, t.char); redrawMap(c); return; }
  if (mapUI.down && (t.mode === 'height' || t.mode === 'decor')) { world.applyBrush(m, c, t); redrawMap(c); return; }
  if (mapUI.down && (['encounter', 'area'].includes(t.mode) || (t.mode === 'terrain' && ['rect', 'room'].includes(t.shape)))) {
    redrawMap({ ...c, rect: rectOf(mapUI.down, c) }); return;
  }
  redrawMap(c);
}

function pointerUp(m, from, to) {
  const t = tool;
  if ((t.mode === 'terrain' && t.shape === 'brush') || t.mode === 'height' || t.mode === 'decor') { save(); return; }
  const r = clampRect(m, rectOf(from, to));
  if (r.w <= 0 || r.h <= 0) return;
  if (t.mode === 'terrain' && (t.shape === 'rect' || t.shape === 'room')) {
    snapshot(m);
    // Room: a floor tile gets matching walls; a wall tile gets a plain floor inside
    const solid = creator.palette()[t.char]?.passable === false && t.char !== ' ';
    const floor = solid ? (t.char === 'X' ? '_' : '.') : t.char;
    const wall = solid ? t.char : wallFor(t.char);
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const edge = x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1;
      setTile(m, x, y, t.shape === 'room' ? (edge && r.w > 2 && r.h > 2 ? wall : floor) : t.char);
    }
  } else if (t.mode === 'encounter') {
    snapshot(m);
    (m.encounters ??= []).push({ ...r, chance: 10, enemies: P().enemies[0] ? [P().enemies[0].id] : [], text: '' });
  } else if (t.mode === 'area') {
    const name = prompt('Name this area (quests can send the player here, e.g. "Old Well"):', `Area ${(m.areas?.length ?? 0) + 1}`);
    if (!name) { redrawMap(); return; }
    snapshot(m);
    const base = slug(name, 'area');
    let id = base;
    for (let n = 2; (m.areas ?? []).some((a) => a.id === id); n++) id = `${base}_${n}`;
    (m.areas ??= []).push({ id, name, ...r });
  } else return;
  save(); render();
}

function describeCell(m, c) {
  const el = document.getElementById('mapCoords');
  if (!el) return;
  if (!inMap(m, c)) { el.textContent = ' '; return; }
  const look = Object.fromEntries(placeables().map((t) => [t.id, t]));
  const here = (m.placements ?? []).filter((p) => p.x === c.x && p.y === c.y).map((p) => look[p.ref]?.label ?? p.ref);
  const areas = (m.areas ?? []).filter((a) => c.x >= a.x && c.y >= a.y && c.x < a.x + a.w && c.y < a.y + a.h).map((a) => `area "${a.name}"`);
  const lvl = m.heights?.[c.y]?.[c.x];
  el.textContent = [`x ${c.x}, y ${c.y}`, creator.palette()[m.rows[c.y]?.[c.x]]?.name ?? '', lvl && lvl !== '0' ? `height ${lvl}` : '', ...here, ...areas].filter(Boolean).join(' · ');
}

/** "+ New map" form: name, size and starting ground. */
function newMapForm() {
  const f = { name: `Map ${P().maps.length + 1}`, size: 'small', w: 20, h: 14, ground: 'room' };
  const custom = h('div', { class: 'row', style: 'display:none' },
    'Width', h('input', { type: 'number', min: MAP_LIMITS.minW, max: MAP_LIMITS.maxW, value: f.w, style: 'width:80px', oninput: (e) => { f.w = Number(e.target.value); } }),
    'Height', h('input', { type: 'number', min: MAP_LIMITS.minH, max: MAP_LIMITS.maxH, value: f.h, style: 'width:80px', oninput: (e) => { f.h = Number(e.target.value); } }),
    h('small', { class: 'help', style: 'margin:0' }, `up to ${MAP_LIMITS.maxW}×${MAP_LIMITS.maxH}`));
  return h('div', {},
    h('h2', {}, 'New map'),
    h('p', { class: 'help' }, 'Choose a size and what the ground starts as. You can resize later, paint terrain, and place characters, enemies and objects.'),
    h('div', { class: 'grid' },
      h('div', { class: 'field' }, h('label', {}, 'Name'), h('input', { type: 'text', value: f.name, oninput: (e) => { f.name = e.target.value; } })),
      h('div', { class: 'field' }, h('label', {}, 'Size'), h('select', { onchange: (e) => { f.size = e.target.value; custom.style.display = f.size === 'custom' ? '' : 'none'; } },
        options([...Object.entries(MAP_SIZES).map(([k, v]) => [k, v.label]), ['custom', 'Custom size…']], f.size))),
      h('div', { class: 'field' }, h('label', {}, 'Ground'), h('select', { onchange: (e) => { f.ground = e.target.value; } }, options(Object.entries(MAP_FILLS).map(([k, v]) => [k, v.label]), f.ground))),
      h('div', { class: 'field wide' }, custom)),
    h('p', {},
      h('button', { class: 'primary', onclick: () => {
        const m = creator.map({ name: f.name || 'New Map', size: f.size === 'custom' ? { w: f.w, h: f.h } : f.size, ground: f.ground });
        sel = { list: 'maps', id: m.id }; save(); render();
      } }, 'Create map'), ' ',
      P().maps.length ? h('button', { onclick: () => { sel = { list: 'maps', id: P().maps[0].id }; render(); } }, 'Cancel') : null));
}

function mapEditor(m) {
  if (mapUI.lastMap !== m.id) { mapUI.selected = null; mapUI.lastMap = m.id; }
  m.placements ??= []; m.exits ??= []; m.encounters ??= []; m.areas ??= [];
  const wrap = h('div', {});
  const width = (m.rows[0] ?? '').length;
  const height = m.rows.length;
  const size = { w: width, h: height, anchor: 'top-left' };
  wrap.append(h('div', { class: 'grid' },
    h('div', { class: 'field' }, h('label', {}, 'Name'), h('input', { type: 'text', value: m.name, oninput: (e) => { m.name = e.target.value; save(); renderNav(); },
      onchange: () => { sel.id = creator.rename(m.id, m.name); save(); render(); } })),
    world.lightField(m, () => { save(); redrawMap(); }),
    h('div', { class: 'field wide' }, h('label', {}, 'Message the first time the party arrives'), h('input', { type: 'text', value: m.intro ?? '', oninput: (e) => { m.intro = e.target.value; save(); } }))));

  // ---- size
  const doResize = (w, hh) => {
    if ((w < width || hh < height) && !confirm('Shrinking cuts off the edge of the map (and anything placed there). Continue?')) return;
    snapshot(m);
    creator.resizeMap(m.id, w, hh, { anchor: size.anchor, fill: m.rows[1]?.[1] && creator.palette()[m.rows[1][1]]?.passable ? m.rows[1][1] : '.' });
    save(); render();
  };
  wrap.append(h('details', { class: 'sizebox' }, h('summary', {}, `Size: ${width} × ${height} tiles (change…)`),
    h('div', { class: 'row' },
      'Width', h('input', { type: 'number', min: MAP_LIMITS.minW, max: MAP_LIMITS.maxW, value: width, style: 'width:76px', oninput: (e) => { size.w = Number(e.target.value); } }),
      'Height', h('input', { type: 'number', min: MAP_LIMITS.minH, max: MAP_LIMITS.maxH, value: height, style: 'width:76px', oninput: (e) => { size.h = Number(e.target.value); } }),
      'grow from', h('select', { onchange: (e) => { size.anchor = e.target.value; } }, options([['top-left', 'top-left corner (add right / bottom)'], ['center', 'center (add on all sides)']], size.anchor)),
      h('button', { class: 'primary', onclick: () => doResize(size.w, size.h) }, 'Resize')),
    h('div', { class: 'row' }, 'Presets:', ...Object.values(MAP_SIZES).map((p) => h('button', { onclick: () => doResize(p.w, p.h) }, p.label)))));

  // ---- view + undo
  const viewBtn = (v, label) => h('button', { class: `tool${mapUI.view === v ? ' sel' : ''}`, onclick: () => {
    mapUI.view = v; try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } render();
  } }, label);
  wrap.append(h('div', { class: 'toolbar' },
    viewBtn('top', '▦ Top-down'), viewBtn('iso', '◇ Isometric'),
    h('button', { title: 'Undo (Ctrl+Z)', onclick: () => undo(m), disabled: !(undoStack.get(m.id)?.length) }, '↶ Undo'),
    mapUI.view === 'iso' ? h('button', { onclick: () => mapUI.renderer?.fit?.() }, '⤢ Fit') : null,
    mapUI.view === 'iso' && m.light ? h('button', { class: `tool${mapUI.noLight ? '' : ' sel'}`, title: 'Show the map\'s lighting while you paint', onclick: () => { mapUI.noLight = !mapUI.noLight; render(); } }, '💡 Lighting') : null,
    h('span', { class: 'help', style: 'margin:0' }, mapUI.view === 'iso' ? 'Right-drag (or Shift-drag) to pan, wheel to zoom.' : '')));

  const toolBtn = (label, active, onclick, extra = {}) => h('button', { class: `tool ${extra.cls ?? ''}${active ? ' sel' : ''}`, onclick, title: extra.title, style: extra.style }, label);
  const setTool = (t) => { tool = t; render(); };

  // ---- terrain
  const terrain = h('div', { class: 'toolbar' }, h('b', { class: 'tlabel' }, 'Terrain'));
  for (const [shape, label, title] of [['brush', '✎ Brush', 'Click and drag to paint'], ['rect', '▭ Rectangle', 'Drag a filled rectangle'], ['room', '⌂ Room', 'Drag a room: floor inside, walls around'], ['fill', '▨ Fill', 'Fill an area of the same tile']]) {
    terrain.append(toolBtn(label, tool.mode === 'terrain' && tool.shape === shape, () => setTool({ mode: 'terrain', shape, char: terrainChar }), { title }));
  }
  terrain.append(h('span', { class: 'sep' }));
  for (const [ch, t] of Object.entries(creator.palette())) {
    if (t.custom && !terrain.querySelector('.customsep')) terrain.append(h('span', { class: 'sep customsep', title: 'Your own tiles (Tiles page)' }));
    terrain.append(toolBtn(`${t.glyph === ' ' ? '·' : t.glyph} ${t.name}`, tool.mode === 'terrain' && tool.char === ch,
      () => { terrainChar = ch; setTool({ mode: 'terrain', shape: tool.mode === 'terrain' ? tool.shape : 'brush', char: ch }); }, { cls: 'swatch', style: `color:${t.color === '#000000' ? '#777' : t.color}` }));
  }
  terrain.append(h('button', { class: 'chip add', title: 'Make your own tiles, or add a theme (dungeon, forest, wasteland, city, snow, volcanic)', onclick: () => go('tiles', null) }, '+ Tiles…'));
  wrap.append(terrain, ...world.mapToolbars(tool, setTool, toolBtn));

  // ---- what to place
  const things = placeables();
  const chip = (t) => h('button', { class: `chip${tool.mode === 'place' && tool.ref === t.id ? ' sel' : ''}`, title: `Place ${t.label} (${t.sub})`, onclick: () => setTool({ mode: 'place', ref: t.id }) },
    h('span', { class: 'g', style: `color:${t.color}` }, t.glyph), ' ', t.label);
  const quick = (label, make, title) => h('button', { class: 'chip add', title, onclick: () => { const s2 = make(); setTool({ mode: 'place', ref: s2.id }); save(); } }, label);
  const group = (title, list, adders) => h('div', { class: 'placegroup' }, h('b', { class: 'tlabel' }, title),
    ...things.filter((t) => t.group === list).map(chip), ...adders);
  wrap.append(h('div', { class: 'placebox' },
    h('div', { class: 'help', style: 'margin:0 0 4px' }, 'Place: pick something, then click the map. ', h('small', {}, 'New things appear in the list on the left, where you can edit them.')),
    group('Characters', 'characters', [
      P().characters.some((c) => c.role === 'player') ? null : quick('+ Player', () => creator.player({ name: 'Hero', class: Object.keys(kit().classes ?? {})[0] }), 'Create a player character'),
      quick('+ NPC', () => creator.npc({ name: 'Villager', greeting: 'Hello there.' }), 'Create a new NPC'),
      quick('+ Companion', () => creator.companion({ name: 'Companion', class: Object.keys(kit().classes ?? {})[0], greeting: 'Need a hand?' }), 'Create a companion who can join'),
    ]),
    group('Enemies', 'enemies', [
      quick('+ Minion', () => creator.enemy({ name: 'Minion', tier: 'minion', aggro: 4 }), 'A weak enemy'),
      quick('+ Enemy', () => creator.enemy({ name: 'Enemy', tier: 'normal', aggro: 4 }), 'A normal enemy'),
      quick('+ Boss', () => creator.enemy({ name: 'Boss', tier: 'boss', level: 2, aggro: 5 }), 'A boss'),
    ]),
    group('Objects', 'objects', Object.entries(PROP_PRESETS).map(([k, p]) => quick(`+ ${p.name}`, () => creator.prop(k), `Create a new ${p.name.toLowerCase()}`)))));

  // ---- markers
  wrap.append(h('div', { class: 'toolbar' }, h('b', { class: 'tlabel' }, 'Mark'),
    toolBtn('☝ Inspect', tool.mode === 'select', () => setTool({ mode: 'select' }), { title: 'Click a tile to see what is there' }),
    toolBtn('✖ Erase thing', tool.mode === 'erase', () => setTool({ mode: 'erase' })),
    toolBtn('> Exit', tool.mode === 'exit', () => setTool({ mode: 'exit' }), { title: 'Click a tile: walking onto it takes the party to another map' }),
    toolBtn('▦ Encounter zone', tool.mode === 'encounter', () => setTool({ mode: 'encounter' }), { title: 'Drag a rectangle: random fights while walking inside it' }),
    toolBtn('▣ Story area', tool.mode === 'area', () => setTool({ mode: 'area' }), { title: 'Drag a rectangle and name it: quests can send the player there' })));

  // ---- canvas
  ensureRenderer(m);
  const holder = h('div', { class: `canvasbox ${mapUI.view}` });
  holder.append(mapUI.canvas);
  wrap.append(holder, h('div', { class: 'coords', id: 'mapCoords' }, ' '));

  // ---- inspector
  if (mapUI.selected && inMap(m, mapUI.selected)) wrap.append(inspector(m, mapUI.selected));

  // ---- exits, encounters & areas
  if (m.exits.length) {
    wrap.append(h('h3', {}, 'Exits'), h('div', { class: 'rows' }, m.exits.map((ex, i) => h('div', { class: 'row' },
      `(${ex.x}, ${ex.y}) leads to`,
      h('select', { onchange: (e) => { ex.to = e.target.value; save(); } }, options(mapOptions(), ex.to)),
      'arriving at x', h('input', { type: 'number', min: 0, style: 'width:64px', value: ex.tx, oninput: (e) => { ex.tx = Number(e.target.value); save(); } }),
      'y', h('input', { type: 'number', min: 0, style: 'width:64px', value: ex.ty, oninput: (e) => { ex.ty = Number(e.target.value); save(); } }),
      h('button', { class: 'danger', onclick: () => { m.exits.splice(i, 1); save(); render(); } }, 'Remove')))));
  }
  if (m.encounters.length) {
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
  if (m.areas.length) {
    wrap.append(h('h3', {}, 'Story areas'), h('p', { class: 'help' }, 'Named places quests can point at ("Reach the Old Well").'),
      h('div', { class: 'rows' }, m.areas.map((a, i) => {
        const used = P().quests.filter((q) => (q.stages ?? []).some((st) => (st.objectives ?? []).some((o) => o.type === 'reach' && o.map === m.id && o.area === a.id)));
        return h('div', { class: 'row' },
          h('input', { type: 'text', value: a.name, style: 'width:180px', oninput: (e) => { a.name = e.target.value; save(); redrawMap(); } }),
          `(${a.x}, ${a.y}) ${a.w}×${a.h}`,
          used.length ? h('small', { class: 'help', style: 'margin:0' }, `used by: ${used.map((q) => q.name).join(', ')}`) : h('small', { class: 'help', style: 'margin:0' }, 'not used by a quest yet'),
          h('span', { class: 'grow' }),
          h('button', { class: 'danger', onclick: () => { m.areas.splice(i, 1); save(); render(); } }, 'Remove'));
      })));
  }
  wrap.append(h('p', { class: 'help' }, 'Tip: the game starts where your player character is placed (outlined in gold).'),
    h('p', {}, h('button', { class: 'danger', onclick: () => removeEntry('maps', m.id) }, 'Delete map')));
  return wrap;
}

/** What is on the selected tile, with links to edit it and where it is used. */
function inspector(m, c) {
  const box = h('div', { class: 'inspector' }, h('b', {}, `Tile (${c.x}, ${c.y}): ${creator.palette()[m.rows[c.y]?.[c.x]]?.name ?? ''}${m.heights?.[c.y]?.[c.x] > '0' ? `, height ${m.heights[c.y][c.x]}` : ''}`));
  const here = (m.placements ?? []).filter((p) => p.x === c.x && p.y === c.y);
  for (const pl of here) {
    const hit = creator.find(pl.ref);
    if (!hit) continue;
    const uses = creator.usages(pl.ref).filter((u) => u.list !== 'maps');
    box.append(h('div', { class: 'row' },
      h('span', { class: 'grow' }, `${hit.spec.name} `, h('small', { class: 'help' }, LISTS[hit.list].one)),
      h('button', { onclick: () => { sel = { list: hit.list, id: hit.spec.id }; render(); } }, 'Edit'),
      h('button', { class: 'danger', onclick: () => { snapshot(m); m.placements = m.placements.filter((p) => p !== pl); save(); render(); } }, 'Remove from map')),
    ...(uses.length ? [h('div', { class: 'help', style: 'margin:0 0 6px 8px' }, 'Used by: ', uses.map((u) => `${u.where} (${u.what})`).join('; '))] : []));
  }
  if (!here.length) box.append(h('div', { class: 'help', style: 'margin:4px 0 0' }, 'Nothing placed here.'));
  return box;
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
    : h('div', {}, `✔ Ready to play: ${P().characters.length} characters, ${P().enemies.length} enemies, ${P().quests.length} quests, ${P().maps.length} maps (${creator.ruleset.name}).`));
  const hints = problems.length ? [] : creator.warnings();
  if (hints.length) st.append(h('details', { class: 'warn' }, h('summary', {}, `💡 ${hints.length} hint${hints.length > 1 ? 's' : ''} (the game runs, but check these)`), h('ul', {}, hints.slice(0, 12).map((p) => h('li', {}, p)))));
  if (cloud && P().gameId) {
    const url = new URL(`../../examples/web/?game=${encodeURIComponent(P().gameId)}`, location.href).href;
    st.append(h('div', {}, 'Share link (updated each time you press ▶ Play): ', h('a', { href: url, target: '_blank' }, url)));
  }
  return problems;
}

addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && mapUI.m && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
    e.preventDefault(); undo(mapUI.m);
  }
});
$('projectName').addEventListener('input', (e) => { P().name = e.target.value; save(); });
$('ruleset').addEventListener('change', (e) => {
  if (!confirm('Switch the rules system? Classes, tiers and weapons are re-interpreted by the new rules; your story, maps and characters are kept.')) {
    e.target.value = creator.ruleset.id; return;
  }
  switchRules(e.target.value);
  if (e.target.value === 'custom') go('rules', null);
});
$('btnNew').addEventListener('click', () => {
  const choice = prompt('Start a new project:\n  1 = the example "The Bandit Camp"\n  2 = empty project\n(your current project will be replaced; save it first if you want to keep it)', '1');
  if (choice === null) return;
  const rs = rulesetFor(P());
  const fresh = choice.trim() === '2' ? { ...emptyProject(rs.id), maps: [] } : exampleProject(rs);
  if (rs.rules) { fresh.ruleset = 'custom'; fresh.rules = structuredClone(rs.rules); }
  load(fresh);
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
load(saved?.characters ? saved : exampleProject(RULESETS.heroic));
badge();
