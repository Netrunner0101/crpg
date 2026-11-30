/**
 * Creator: build a playable game from simple descriptions.
 *
 * You describe *what* you want ("a level-3 elite goblin with a scimitar", "a
 * chest holding 2 potions", "a companion who joins for 10 gold"), and the
 * active ruleset's creation kit (`ruleset.create`) turns it into real stats.
 * The result is an ordinary content module (JSON) that the engine loads.
 *
 *   import { Creator } from './src/index.js';
 *   import { rulesets } from './rulesets/index.js';
 *
 *   const c = new Creator(rulesets.heroic, { name: 'Bandit Camp' });
 *   c.player({ name: 'Ash', class: 'warrior' });
 *   c.enemy({ name: 'Bandit', tier: 'normal', weapon: 'sabre' });
 *   c.map({ name: 'Camp', rows: ['#####', '#...#', '#####'], placements: [{ ref: 'ash', x: 1, y: 1 }, { ref: 'bandit', x: 3, y: 1 }] });
 *   const module = c.build();           // → engine.loadModule(module); engine.newGame();
 *   const problems = c.validate();      // [] when everything is consistent
 *
 * A Creator wraps a plain "project" object, so it can be saved as JSON and
 * edited again later (the visual Creator in tools/creator does exactly that).
 */
import { Engine } from '../core/Engine.js';
import { validateModule } from '../core/Validate.js';
import { migrateProject } from './migrate.js';
import { rulesProblems } from '../../rulesets/custom.js';
import { customTileDef, FREE_CHARS, TILE_THEMES, TILE_KINDS, heightIn } from '../world/terrain.js';

/** Map paint palette: character → tile. Ruleset-neutral. */
export const TILE_PALETTE = {
  '#': { id: 'wall', name: 'Wall', passable: false, opaque: true, glyph: '#', color: '#8a7f70' },
  '.': { id: 'floor', name: 'Floor', passable: true, glyph: '.', color: '#5a5048' },
  ',': { id: 'grass', name: 'Grass', passable: true, glyph: ',', color: '#4a7a3a' },
  ':': { id: 'road', name: 'Road', passable: true, glyph: ':', color: '#a08060' },
  '~': { id: 'water', name: 'Water (slow)', passable: true, moveCost: 2, glyph: '~', color: '#3a6ea5' },
  W: { id: 'deep_water', name: 'Deep water', passable: false, glyph: '≈', color: '#1f4e85' },
  T: { id: 'tree', name: 'Tree', passable: false, opaque: true, glyph: '♣', color: '#2e7d32' },
  '+': { id: 'door', name: 'Open doorway', passable: true, glyph: '+', color: '#a0703a' },
  '=': { id: 'bridge', name: 'Bridge', passable: true, glyph: '=', color: '#8b6b3e' },
  X: { id: 'rock', name: 'Cave wall', passable: false, opaque: true, glyph: '#', color: '#5d5348' },
  _: { id: 'cave_floor', name: 'Cave floor', passable: true, glyph: '.', color: '#4a4038' },
  ' ': { id: 'void', name: 'Nothing', passable: false, glyph: ' ', color: '#000000' },
};
const EXIT_TILE = { id: 'exit', name: 'Exit', passable: true, glyph: '>', color: '#f1c40f' };

/** Object kinds the Creator understands. */
export const OBJECT_KINDS = {
  chest: { label: 'Chest (loot)', glyph: '=', color: '#d4ac0d' },
  door: { label: 'Door (may need a key)', glyph: '+', color: '#c0392b' },
  sign: { label: 'Sign / note', glyph: '!', color: '#f5cba7' },
  shrine: { label: 'Rest spot: bed, campfire, shrine', glyph: '&', color: '#85c1e9' },
  lever: { label: 'Lever (opens a wall)', glyph: '/', color: '#bdc3c7' },
  trap: { label: 'Trap (hidden)', glyph: '^', color: '#e74c3c' },
  decoration: { label: 'Decoration (statue, barrel...)', glyph: 'o', color: '#aab7b8' },
};

/** What a dialogue topic can do. */
export const TOPIC_ACTIONS = {
  none: 'Just talk',
  startQuest: 'Start a quest',
  setQuestStage: 'Move a quest to a stage',
  completeQuest: 'Complete a quest (gives the reward)',
  giveItem: 'Give the player an item (once)',
  setFlag: 'Set a story flag (a choice the story remembers)',
  rest: 'Let the party rest',
  join: 'Join the party',
  fight: 'Start a fight with this character',
};

export const ROLES = { player: 'Player character', companion: 'Companion (can join)', npc: 'NPC' };

/**
 * Quest objectives: what the player must do to finish a stage. Each one
 * links the quest to a thing in the game (`ref`) or a place (`map` + `area`).
 */
export const OBJECTIVE_TYPES = {
  talk: { label: 'Talk to someone', verb: 'talk to', ref: 'characters' },
  defeat: { label: 'Defeat enemies', verb: 'defeat', ref: 'enemies', qty: true },
  collect: { label: 'Carry an item', verb: 'collect', ref: 'items', qty: true },
  use: { label: 'Use an object', verb: 'use', ref: 'objects' },
  reach: { label: 'Reach a place', verb: 'reach', place: true },
  flag: { label: 'A story flag is set', verb: 'story flag', flag: true },
};

/** Map size presets for new maps (tiles). */
export const MAP_SIZES = {
  tiny: { label: 'Tiny room (12×10)', w: 12, h: 10 },
  small: { label: 'Small (20×14)', w: 20, h: 14 },
  medium: { label: 'Medium (32×24)', w: 32, h: 24 },
  large: { label: 'Large (48×36)', w: 48, h: 36 },
  huge: { label: 'Huge (64×48)', w: 64, h: 48 },
};
export const MAP_LIMITS = { minW: 5, minH: 5, maxW: 128, maxH: 96 };

/** Ground to start a new map with. `border` is the edge tile ('' = none). */
export const MAP_FILLS = {
  room: { label: 'Room: floor with walls', fill: '.', border: '#' },
  outdoors: { label: 'Outdoors: grass with trees around', fill: ',', border: 'T' },
  cave: { label: 'Cave: cave floor with rock', fill: '_', border: 'X' },
  open: { label: 'Open floor (no walls)', fill: '.', border: '' },
  empty: { label: 'Empty (nothing; paint it yourself)', fill: ' ', border: '' },
};

/** Ready-made objects to drop on a map in one click. */
export const PROP_PRESETS = {
  chest: { name: 'Chest', kind: 'chest', gold: 10 },
  door: { name: 'Door', kind: 'door' },
  locked_door: { name: 'Locked Door', kind: 'door', key: '' },
  sign: { name: 'Sign', kind: 'sign', text: 'Welcome, traveller.' },
  campfire: { name: 'Campfire', kind: 'shrine', rest: 'short', text: 'You rest by the fire.' },
  bed: { name: 'Bed', kind: 'shrine', rest: 'long', glyph: '&', color: '#85c1e9', text: 'You sleep soundly.' },
  lever: { name: 'Lever', kind: 'lever' },
  trap: { name: 'Spike Trap', kind: 'trap', damage: '1d6' },
  barrel: { name: 'Barrel', kind: 'decoration', glyph: 'o', color: '#a0703a', text: 'A barrel of something.' },
  statue: { name: 'Statue', kind: 'decoration', glyph: 'o', color: '#aab7b8', text: 'An old weathered statue.' },
};

/** Rows for a new w×h map filled with `fill`, edged with `border`. */
export function blankRows(w, h, { fill = '.', border = '#' } = {}) {
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) =>
    (border && (x === 0 || y === 0 || x === w - 1 || y === h - 1) ? border : fill)).join(''));
}

/** "Old Chest #2" → "old_chest_2" */
export function slug(text, fallback = 'thing') {
  let s = String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!s) s = fallback;
  if (/^[0-9]/.test(s)) s = `x_${s}`;
  return s;
}

export function emptyProject(rulesetId = 'heroic', name = 'My Adventure') {
  return { name, ruleset: rulesetId, tiles: [], characters: [], enemies: [], weapons: [], armor: [], items: [], objects: [], quests: [], maps: [], story: emptyStory() };
}

/** The story outline: an opening, chapters, endings and named story flags. */
export function emptyStory() {
  return { intro: { title: '', text: '' }, chapters: [], endings: [], flags: [] };
}

/** When a chapter or ending happens. */
export const STORY_MOMENTS = {
  questStarted: 'when a quest starts',
  questDone: 'when a quest is completed',
  questFailed: 'when a quest fails',
  enterMap: 'when the party first enters a map',
  flag: 'when a story flag is set',
};

/** How a quest begins. */
export const QUEST_STARTS = {
  topic: 'Someone gives it (a conversation topic)',
  gameStart: 'At the start of the game',
  enterMap: 'When the party enters a map',
  afterQuest: 'When another quest is completed',
  flag: 'When a story flag is set',
};

/** Conditions a branch can test. */
export const BRANCH_CONDITIONS = {
  flag: 'story flag is set',
  notFlag: 'story flag is NOT set',
  has: 'party has item',
  questDone: 'quest is completed',
  expr: 'custom expression',
};

/** A safe flag name: "Spared the chief" → "spared_the_chief". */
export const flagId = (name) => slug(name, 'flag');

const LISTS = ['characters', 'enemies', 'weapons', 'armor', 'items', 'objects', 'quests', 'maps'];
const list = (v) => (Array.isArray(v) ? v : v ? String(v).split(',').map((x) => x.trim()).filter(Boolean) : []);
const hasReward = (r) => !!r && (num(r.xp) > 0 || num(r.gold) > 0 || !!r.item);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, d = 0) => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? d : Number(v));

export class Creator {
  /**
   * @param {object} ruleset  e.g. rulesets.heroic (should have a `create` kit)
   * @param {object} [project] an existing project, or partial settings like { name }
   */
  constructor(ruleset, project = {}) {
    this.ruleset = ruleset;
    this.kit = ruleset.create ?? {};
    this.project = { ...emptyProject(ruleset.id), ...migrateProject(structuredClone(project)), ruleset: ruleset.id };
    // a home-made rules system travels inside the project (and the exported game)
    if (ruleset.rules) this.project.rules = structuredClone(ruleset.rules);
    else delete this.project.rules;
    for (const k of LISTS) this.project[k] ??= [];
    this.project.tiles ??= [];
    this.project.story = { ...emptyStory(), ...(this.project.story ?? {}) };
  }

  // ------------------------------------------------------------ adding things
  // Each adder fills in an id (from the name) and returns the stored spec.

  add(listName, spec) {
    const arr = this.project[listName];
    const base = slug(spec.id ?? spec.name, listName.replace(/s$/, ''));
    let id = base;
    for (let n = 2; arr.some((x) => x.id === id) || this.allIds().has(id); n++) id = `${base}_${n}`;
    const stored = { ...spec, id };
    arr.push(stored);
    return stored;
  }

  allIds() {
    return new Set(LISTS.flatMap((k) => this.project[k].map((x) => x.id)));
  }

  find(id) {
    for (const k of LISTS) {
      const hit = this.project[k].find((x) => x.id === id);
      if (hit) return { list: k, spec: hit };
    }
    return null;
  }

  /**
   * Give an entry a new id (normally from its new name) and update every
   * reference to it: map placements, exits, encounters, gear, loot, keys,
   * quest links. Returns the new id.
   */
  rename(oldId, newName) {
    const hit = this.find(oldId);
    if (!hit) return oldId;
    const base = slug(newName, hit.list.replace(/s$/, ''));
    if (base === oldId) return oldId;
    let id = base;
    for (let n = 2; this.allIds().has(id); n++) id = `${base}_${n}`;
    hit.spec.id = id;
    const fix = (v) => (v === oldId ? id : v);
    const p = this.project;
    for (const m of p.maps) {
      for (const pl of m.placements ?? []) pl.ref = fix(pl.ref);
      for (const ex of m.exits ?? []) ex.to = fix(ex.to);
      for (const enc of m.encounters ?? []) enc.enemies = (enc.enemies ?? []).map(fix);
    }
    for (const c of [...p.characters, ...p.enemies]) {
      c.weapon = fix(c.weapon);
      c.armor = fix(c.armor);
      for (const it of [...(c.items ?? []), ...(c.loot ?? [])]) { it.item = fix(it.item); if (it.id) it.id = fix(it.id); }
      for (const t of c.topics ?? []) { t.item = fix(t.item); t.quest = fix(t.quest); }
      if (c.onDefeat) c.onDefeat.quest = fix(c.onDefeat.quest);
    }
    for (const o of p.objects) { o.key = fix(o.key); for (const l of o.loot ?? []) l.item = fix(l.item); }
    for (const q of p.quests) {
      if (q.reward) q.reward.item = fix(q.reward.item);
      if (q.start) { q.start.npc = fix(q.start.npc); q.start.map = fix(q.start.map); q.start.quest = fix(q.start.quest); }
      for (const st of q.stages ?? []) {
        if (typeof st !== 'object') continue;
        if (st.reward) st.reward.item = fix(st.reward.item);
        for (const ob of st.objectives ?? []) { ob.ref = fix(ob.ref); ob.map = fix(ob.map); }
        for (const b of st.branches ?? []) if (b.cond?.kind === 'has' || b.cond?.kind === 'questDone') b.cond.value = fix(b.cond.value);
      }
    }
    for (const part of [...(p.story?.chapters ?? []), ...(p.story?.endings ?? [])]) {
      if (part.when) { part.when.quest = fix(part.when.quest); part.when.map = fix(part.when.map); }
    }
    return id;
  }

  /**
   * Where is this thing used? Returns [{ where, what, list, id }] so editors
   * can show "Used by: Goblin Cave, stage 2 (defeat ×3)" and link back.
   */
  usages(id) {
    const p = this.project;
    const out = [];
    const add = (list, owner, what) => out.push({ list, id: owner.id, where: owner.name || owner.id, what });
    for (const m of p.maps) {
      const n = (m.placements ?? []).filter((pl) => pl.ref === id).length;
      if (n) add('maps', m, n > 1 ? `placed ×${n}` : 'placed');
      if ((m.exits ?? []).some((ex) => ex.to === id)) add('maps', m, 'exit leads here');
      if ((m.encounters ?? []).some((enc) => (enc.enemies ?? []).includes(id))) add('maps', m, 'random encounter');
    }
    for (const c of [...p.characters, ...p.enemies]) {
      if (c.weapon === id || c.armor === id) add(p.characters.includes(c) ? 'characters' : 'enemies', c, 'equipped');
      if ([...(c.items ?? []), ...(c.loot ?? [])].some((it) => (it.item ?? it.id) === id)) add(p.characters.includes(c) ? 'characters' : 'enemies', c, 'carries / drops it');
      for (const t of c.topics ?? []) {
        if (t.quest === id) add('characters', c, `topic "${t.ask}": ${TOPIC_ACTIONS[t.action] ?? t.action}`);
        if (t.item === id) add('characters', c, `topic "${t.ask}": gives it`);
      }
      if (c.onDefeat?.quest === id) add('enemies', c, `defeating it moves the quest to stage ${c.onDefeat.stage || 1}`);
    }
    for (const o of p.objects) {
      if (o.key === id) add('objects', o, 'needs it as a key');
      if ((o.loot ?? []).some((l) => l.item === id)) add('objects', o, 'contains it');
    }
    for (const q of p.quests) {
      if (q.reward?.item === id) add('quests', q, 'reward');
      if (q.giver === id) add('quests', q, 'gives this quest');
      (q.stages ?? []).forEach((st, i) => {
        if (typeof st !== 'object') return;
        for (const ob of st.objectives ?? []) {
          if (ob.ref === id || ob.map === id) add('quests', q, `stage ${i + 1}: ${OBJECTIVE_TYPES[ob.type]?.verb ?? ob.type}${num(ob.qty, 1) > 1 ? ` ×${ob.qty}` : ''}`);
        }
        if (st.reward?.item === id) add('quests', q, `stage ${i + 1}: reward`);
      });
    }
    return out;
  }

  /** { name, class, level, glyph, color, weapon, armor, gold, items, greeting, topics } */
  player(spec) { return this.add('characters', { role: 'player', level: 1, glyph: '@', color: '#ffffff', ...spec }); }
  /** like player, plus { cost } gold to recruit (0 = joins for free) */
  companion(spec) { return this.add('characters', { role: 'companion', level: 1, cost: 0, ...spec }); }
  /** { name, class, greeting, topics: [{ ask, answer, action, quest, stage, item, qty }] } */
  npc(spec) { return this.add('characters', { role: 'npc', level: 1, class: Object.keys(this.kit.classes ?? {}).at(-1), ...spec }); }
  /** { name, tier: minion|normal|elite|boss, level, weapon, armor, gold, loot, aggro, xp, onDefeat: {quest, stage} } */
  enemy(spec) { return this.add('enemies', { tier: 'normal', level: 1, ...spec }); }
  /** { name, kind: light|medium|heavy|ranged, damage, damageType, range, bonus, value } */
  weapon(spec) { return this.add('weapons', { kind: 'medium', ...spec }); }
  /** { name, weight: light|medium|heavy|shield, bonus, value } */
  armor(spec) { return this.add('armor', { weight: 'light', ...spec }); }
  /** { name, heal, value } */
  potion(spec) { return this.add('items', { kind: 'potion', ...spec }); }
  /** { name, kind: key|treasure|misc, value } */
  item(spec) { return this.add('items', { kind: 'misc', ...spec }); }
  /** { name, kind: chest|door|sign|shrine|lever|trap|decoration, loot, gold, key, text, rest: short|long, opensX, opensY, damage } */
  object(spec) { return this.add('objects', { kind: 'chest', ...spec }); }
  /** { name, stages: ['Find the bandits', 'Return to the mayor'], reward: { xp, gold, item } } */
  quest(spec) { return this.add('quests', { stages: [], reward: {}, ...spec }); }
  /**
   * { name, rows: [...], placements: [{ref, x, y}], exits: [{x, y, to, tx, ty}], encounters: [{x,y,w,h,chance,enemies}],
   *   areas: [{id, name, x, y, w, h}], intro }
   * Instead of rows you may give { size: 'medium' | {w, h}, ground: 'room' | 'outdoors' | 'cave' | 'open' | 'empty' }.
   */
  map(spec) {
    let rows = spec.rows;
    if (!rows?.length) {
      const size = typeof spec.size === 'object' ? spec.size : MAP_SIZES[spec.size ?? 'small'] ?? MAP_SIZES.small;
      rows = blankRows(clamp(num(size.w, 20), MAP_LIMITS.minW, MAP_LIMITS.maxW), clamp(num(size.h, 14), MAP_LIMITS.minH, MAP_LIMITS.maxH),
        MAP_FILLS[spec.ground ?? 'room'] ?? MAP_FILLS.room);
    }
    const { size, ground, ...rest } = spec;
    return this.add('maps', { placements: [], exits: [], encounters: [], areas: [], ...rest, rows });
  }

  // ------------------------------------------------------------ custom tiles

  /** Map character → tile: the built-in palette plus the project's own tiles. */
  palette() {
    const out = { ...TILE_PALETTE };
    for (const t of this.project.tiles ?? []) {
      if (!t?.char || t.char.length !== 1 || TILE_PALETTE[t.char]) continue;
      out[t.char] = { id: t.id, ...customTileDef(t), custom: true };
    }
    return out;
  }

  /** Add a custom tile: { name, kind, color, pattern, height }. It gets a free map character. */
  tile(spec = {}) {
    const tiles = (this.project.tiles ??= []);
    const usedChars = new Set([...Object.keys(TILE_PALETTE), '>', ...tiles.map((t) => t.char)]);
    const char = spec.char && !usedChars.has(spec.char) && spec.char.length === 1 ? spec.char : FREE_CHARS.find((c) => !usedChars.has(c));
    if (!char) throw new Error('No free map characters left for another tile.');
    const builtinIds = new Set([...Object.values(TILE_PALETTE).map((t) => t.id), 'exit']);
    const base = slug(spec.id ?? spec.name, 'tile');
    let id = base;
    for (let n = 2; builtinIds.has(id) || tiles.some((t) => t.id === id); n++) id = `${base}_${n}`;
    const stored = { kind: 'floor', color: '#7a7268', pattern: 'plain', ...spec, id, char, name: spec.name || id };
    tiles.push(stored);
    return stored;
  }

  /** Add every tile of a theme (see TILE_THEMES) that the project does not have yet. */
  addTheme(themeId) {
    const theme = TILE_THEMES[themeId];
    if (!theme) throw new Error(`Unknown tile theme "${themeId}"`);
    return theme.tiles.filter((t) => !(this.project.tiles ?? []).some((x) => x.name === t.name)).map((t) => this.tile(t));
  }

  /** Drop a ready-made object (see PROP_PRESETS) into the project; returns its spec. */
  prop(preset, extra = {}) {
    const p = PROP_PRESETS[preset];
    if (!p) throw new Error(`Unknown prop "${preset}"`);
    return this.object({ ...structuredClone(p), ...extra });
  }

  /**
   * Change a map's size. `anchor` says which part stays put: 'top-left' (grow
   * right/down) or 'center' (grow on all sides). New tiles use `fill`.
   * Placements, exits, encounter zones and areas move with the map and
   * anything that falls outside is dropped.
   */
  resizeMap(mapId, w, h, { anchor = 'top-left', fill = '.' } = {}) {
    const m = this.project.maps.find((x) => x.id === mapId);
    if (!m) throw new Error(`Unknown map "${mapId}"`);
    w = clamp(num(w, 20), MAP_LIMITS.minW, MAP_LIMITS.maxW);
    h = clamp(num(h, 14), MAP_LIMITS.minH, MAP_LIMITS.maxH);
    const old = this.normalizeRows(m);
    const ow = old[0]?.length ?? 0; const oh = old.length;
    const dx = anchor === 'center' ? Math.floor((w - ow) / 2) : 0;
    const dy = anchor === 'center' ? Math.floor((h - oh) / 2) : 0;
    m.rows = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => {
      const ch = old[y - dy]?.[x - dx];
      return ch === undefined ? fill : ch;
    }).join(''));
    const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
    const shift = (o) => { o.x = num(o.x) + dx; o.y = num(o.y) + dy; return o; };
    m.placements = (m.placements ?? []).map(shift).filter((p) => inside(p.x, p.y));
    if (Array.isArray(m.heights)) {
      const oldH = m.heights;
      m.heights = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => heightIn(oldH, x - dx, y - dy)).join(''));
    }
    if (Array.isArray(m.decor)) m.decor = m.decor.map(shift).filter((d) => inside(d.x, d.y));
    m.exits = (m.exits ?? []).map(shift).filter((p) => inside(p.x, p.y));
    for (const key of ['encounters', 'areas']) {
      m[key] = (m[key] ?? []).map(shift).map((r) => {
        const x2 = Math.min(w, r.x + num(r.w, 1)); const y2 = Math.min(h, r.y + num(r.h, 1));
        r.x = Math.max(0, r.x); r.y = Math.max(0, r.y); r.w = x2 - r.x; r.h = y2 - r.y;
        return r;
      }).filter((r) => r.w > 0 && r.h > 0);
    }
    // exits on other maps that arrive here move too
    for (const other of this.project.maps) {
      for (const ex of other.exits ?? []) {
        if (ex.to !== m.id) continue;
        ex.tx = clamp(num(ex.tx) + dx, 0, w - 1); ex.ty = clamp(num(ex.ty) + dy, 0, h - 1);
      }
    }
    return m;
  }

  // ------------------------------------------------------------ build

  /** Produce an engine content module (plain JSON). */
  build() {
    const p = this.project;
    const kit = this.kit;
    const currency = kit.currency ?? 'gold';
    const mod = {
      id: slug(p.name, 'adventure'), name: p.name, ruleset: this.ruleset.id,
      description: p.description ?? `Made with the Creator for ${this.ruleset.name ?? this.ruleset.id}.`,
      tiles: {}, items: {}, templates: {}, dialogues: {}, quests: {}, maps: {}, checks: {},
    };
    if (this.ruleset.rules) mod.rules = structuredClone(this.ruleset.rules);

    // tiles
    for (const t of [...Object.values(this.palette()), EXIT_TILE]) {
      const { id, name, custom, ...rest } = t;
      mod.tiles[id] = { name, ...rest };
    }

    // items: currency, the ruleset's armory, then everything the author made
    mod.items.gold = { name: currency[0].toUpperCase() + currency.slice(1), stackable: true, value: 1 };
    Object.assign(mod.items, kit.armory?.() ?? {});
    for (const w of p.weapons) mod.items[w.id] = { name: w.name, value: num(w.value, 10), ...(kit.weapon?.(w) ?? { slot: 'weapon', damage: w.damage }) };
    for (const a of p.armor) mod.items[a.id] = { name: a.name, value: num(a.value, 10), ...(kit.armor?.(a) ?? { slot: 'armor' }) };
    for (const it of p.items) {
      const base = { name: it.name, value: num(it.value, 1) };
      if (it.kind === 'potion') Object.assign(base, kit.potion?.(it) ?? { consumable: true, use: [{ type: 'heal', amount: String(it.heal || 1) }] });
      mod.items[it.id] = base;
    }
    if (kit.persuadeCheck) mod.checks.persuade = kit.persuadeCheck;

    // quests
    for (const q of p.quests) mod.quests[q.id] = this.buildQuest(q);
    const story = this.buildStory();
    if (story.beats.length) mod.story = story;

    // characters
    for (const c of p.characters) {
      const base = kit.character?.(c) ?? { attributes: c.stats ?? {} };
      const t = {
        ...base,
        name: c.name, glyph: c.glyph || c.name?.[0] || '@', color: c.color || '#f5cba7',
        faction: 'neutral', tags: [...(base.tags ?? []), ...list(c.tags)],
        items: [...(base.items ?? []), ...this.itemList(c)],
        equipment: { ...(base.equipment ?? {}) },
      };
      if (c.weapon) t.equipment.weapon = c.weapon;
      if (c.armor) t.equipment.armor = c.armor;
      if (hasLook(c.look)) t.look = cleanLook(c.look);
      const topics = this.topicsFor(c);
      if (c.role !== 'player' && (c.greeting || topics.length || c.role === 'companion')) {
        t.dialogue = c.id;
        mod.dialogues[c.id] = this.dialogueFor({ ...c, topics });
      }
      mod.templates[c.id] = t;
    }

    // enemies
    for (const e of p.enemies) {
      const base = kit.enemy?.(e) ?? { attributes: e.stats ?? {} };
      let rewards = [...(base.rewards ?? [])];
      if (e.xp !== undefined && e.xp !== '') rewards = rewards.filter((r) => r.type !== 'giveXP').concat(num(e.xp) ? [{ type: 'giveXP', amount: num(e.xp) }] : []);
      if (e.gold) rewards.push({ type: 'giveItem', item: 'gold', qty: String(e.gold) });
      for (const l of e.loot ?? []) rewards.push({ type: 'giveItem', item: l.item, qty: l.qty ?? 1 });
      if (e.onDefeat?.quest) rewards.push({ type: 'quest', quest: e.onDefeat.quest, stage: this.stageId(e.onDefeat.quest, e.onDefeat.stage) });
      const t = {
        ...base,
        name: e.name, glyph: e.glyph || e.name?.[0]?.toLowerCase() || 'e', color: e.color || '#e74c3c',
        faction: 'enemy', aggro: num(e.aggro, 3), tags: [...(base.tags ?? []), ...list(e.tags)],
        equipment: { ...(base.equipment ?? {}) },
        interact: [{ type: 'startCombat', enemies: ['target'], nearby: 3 }],
        rewards,
      };
      if (e.weapon) t.equipment.weapon = e.weapon;
      if (e.armor) t.equipment.armor = e.armor;
      if (hasLook(e.look)) t.look = cleanLook(e.look);
      mod.templates[e.id] = t;
    }

    // objects (traps become map triggers instead)
    for (const o of p.objects) {
      if (o.kind === 'trap') continue;
      mod.templates[o.id] = this.objectTemplate(o);
    }

    // maps
    const placedPlayers = [];
    for (const m of p.maps) {
      const built = this.buildMap(m);
      mod.maps[m.id] = built.map;
      placedPlayers.push(...built.players.map((pl) => ({ ...pl, map: m.id })));
    }

    // start: party = player characters; position = where the first one is placed
    const players = p.characters.filter((c) => c.role === 'player').map((c) => c.id);
    const first = placedPlayers[0] ?? (p.maps[0] ? { map: p.maps[0].id, ...this.firstFloor(p.maps[0]) } : null);
    mod.start = { party: players, ...(first ? { map: first.map, x: first.x, y: first.y } : {}) };
    return mod;
  }

  /** Stage ids of a quest, in order (strings get s1, s2...). */
  stageIds(q) {
    return (q?.stages ?? []).map((s, i) => (typeof s === 'object' && s.id ? s.id : `s${i + 1}`));
  }

  /** Normalise a stage to an object. */
  stageSpec(st) {
    return typeof st === 'object' && st ? st : { text: String(st ?? '') };
  }

  /**
   * A quest → engine quest. Stages may be plain text (the old style: the last
   * stage completes the quest) or objects:
   *   { id, text, objectives: [{type, ref, qty, map, area, flag, optional, text}],
   *     branches: [{ cond: {kind, value}, to }], next, end: '' | 'complete' | 'fail', reward }
   */
  buildQuest(q) {
    const ids = this.stageIds(q);
    const specs = (q.stages ?? []).map((st) => this.stageSpec(st));
    const anyEnd = specs.some((st) => st.end);
    const stages = {};
    specs.forEach((st, i) => {
      const out = { text: st.text ?? '' };
      const end = st.end || (!anyEnd && i === specs.length - 1 ? 'complete' : '');
      if (end === 'complete') { out.complete = true; out.do = this.rewardEffects(hasReward(st.reward) ? st.reward : q.reward ?? {}); }
      if (end === 'fail') { out.failed = true; if (hasReward(st.reward)) out.do = this.rewardEffects(st.reward); }
      if (!end) {
        const obs = (st.objectives ?? []).map((ob) => this.buildObjective(ob)).filter(Boolean);
        if (obs.length) out.objectives = obs;
        const branches = (st.branches ?? []).filter((b) => b.to && ids.includes(b.to)).map((b) => ({ if: this.branchCondition(b.cond), to: b.to }));
        if (branches.length) out.branches = branches;
        const next = st.next && ids.includes(st.next) ? st.next : ids[i + 1];
        if (next) out.next = next;
      }
      stages[ids[i]] = out;
    });
    return { name: q.name, description: q.description, stages };
  }

  buildObjective(ob) {
    const out = { type: ob.type };
    if (ob.optional) out.optional = true;
    if (ob.text) out.text = ob.text;
    switch (ob.type) {
      case 'defeat': case 'collect': case 'talk': case 'use':
        if (!ob.ref) return null;
        out.ref = ob.ref;
        if (num(ob.qty, 1) > 1) out.qty = num(ob.qty, 1);
        return out;
      case 'reach':
        if (!ob.map) return null;
        out.map = ob.map;
        if (ob.area) out.area = ob.area;
        else { const m = this.project.maps.find((x) => x.id === ob.map); const rows = m ? this.normalizeRows(m) : []; out.area = { x: 0, y: 0, w: rows[0]?.length ?? 1, h: rows.length || 1 }; }
        return out;
      case 'flag':
        if (!ob.flag) return null;
        out.flag = flagId(ob.flag);
        return out;
      default: return null;
    }
  }

  /** A branch condition from the editor → an expression. */
  branchCondition(cond) {
    if (!cond || !cond.kind) return undefined;
    const v = String(cond.value ?? '');
    switch (cond.kind) {
      case 'flag': return `flags.${flagId(v)}`;
      case 'notFlag': return `!flags.${flagId(v)}`;
      case 'has': return `has('${v.replace(/'/g, '')}')`;
      case 'questDone': return `quests.${slug(v)}.done`;
      case 'expr': return v || undefined;
      default: return undefined;
    }
  }

  /** A character's conversation topics, plus "quest giver" topics from quests that start by talking to them. */
  topicsFor(c) {
    const extra = this.project.quests.filter((q) => (q.start?.how ?? 'topic') === 'topic' && q.start?.npc === c.id).map((q) => ({
      ask: q.start.ask || `About "${q.name}"...`, answer: q.start.answer || q.description || q.name, action: 'startQuest', quest: q.id,
    }));
    return [...(c.topics ?? []), ...extra];
  }

  /** The story outline (+ quests that start by themselves) → story beats. */
  buildStory() {
    const st = this.project.story ?? emptyStory();
    const beats = [];
    const whenOf = (w = {}) => {
      const out = { event: w.event ?? 'questDone' };
      if (w.quest) out.quest = w.quest;
      if (w.map) out.map = w.map;
      if (w.flag) out.flag = flagId(w.flag);
      return out;
    };
    if (st.intro?.text || st.intro?.title) beats.push({ id: 'intro', when: { event: 'start' }, title: st.intro.title || undefined, text: st.intro.text || undefined });
    for (const ch of st.chapters ?? []) {
      beats.push({ id: `chapter_${ch.id}`, when: whenOf(ch.when), title: ch.title || undefined, text: ch.text || undefined,
        do: [{ type: 'setFlag', flag: `chapter_${ch.id}` }] });
    }
    for (const en of st.endings ?? []) {
      beats.push({ id: `ending_${en.id}`, when: whenOf(en.when), title: en.title || 'The End', text: en.text || undefined, ending: true });
    }
    for (const q of this.project.quests) {
      const how = q.start?.how ?? 'topic';
      if (how === 'topic') continue;
      const when = { gameStart: { event: 'start' }, enterMap: { event: 'enterMap', map: q.start.map }, afterQuest: { event: 'questDone', quest: q.start.quest },
        flag: { event: 'flag', flag: flagId(q.start.flag ?? '') } }[how];
      if (!when) continue;
      const first = this.stageIds(q)[0];
      if (!first) continue;
      beats.push({ id: `start_${q.id}`, when, if: `!quests.${q.id}.started`, do: [{ type: 'quest', quest: q.id, stage: first }] });
    }
    return { beats };
  }

  /** Effects for a quest reward { xp, gold, item }. */
  rewardEffects(r) {
    const fx = [];
    if (num(r.xp)) fx.push({ type: 'giveXP', amount: num(r.xp) });
    if (num(r.gold)) fx.push({ type: 'giveItem', item: 'gold', qty: num(r.gold) });
    if (r.item) fx.push({ type: 'giveItem', item: r.item, qty: num(r.qty, 1) });
    return fx;
  }

  itemList(spec) {
    const out = [];
    if (num(spec.gold)) out.push({ id: 'gold', qty: num(spec.gold) });
    for (const it of spec.items ?? []) out.push(typeof it === 'string' ? { id: it, qty: 1 } : { id: it.item ?? it.id, qty: num(it.qty, 1) });
    return out;
  }

  /** Resolve a stage reference (an id, a 1-based number, or 'first' / 'last'). */
  stageId(questId, stage) {
    const ids = this.stageIds(this.project.quests.find((x) => x.id === questId));
    if (stage === undefined || stage === '' || stage === 'first') return ids[0];
    if (stage === 'last') return ids.at(-1);
    if (/^\d+$/.test(String(stage))) return ids[Number(stage) - 1] ?? ids[0];
    return stage;
  }

  // ------------------------------------------------------------ dialogue generation

  dialogueFor(c) {
    const nodes = {};
    const hello = {
      speaker: c.name,
      text: c.greeting || (c.role === 'companion' ? 'Need a hand?' : 'Hello.'),
      options: [],
    };
    nodes.hello = hello;
    (c.topics ?? []).forEach((topic, i) => {
      const id = `t${i + 1}`;
      const { effects, cond } = this.topicAction(c, topic, i);
      const needFlag = topic.needFlag && topic.needFlag.replace(/^!/, '') ? (topic.needFlag.startsWith('!') ? `!flags.${flagId(topic.needFlag.slice(1))}` : `flags.${flagId(topic.needFlag)}`) : null;
      const condition = [topic.if, cond, needFlag].filter(Boolean).map((x) => `(${x})`).join(' && ') || undefined;
      if (topic.action === 'fight') {
        nodes[id] = { text: topic.answer || 'Then we fight!', options: [{ text: '(Fight!)', do: effects, end: true }] };
      } else if (topic.action === 'join') {
        nodes[id] = { text: topic.answer || "I'm with you.", do: effects, options: [{ text: 'Welcome aboard.', end: true }] };
      } else {
        nodes[id] = { text: topic.answer || '...', do: effects, next: 'hello' };
      }
      const opt = { text: topic.ask || `Topic ${i + 1}`, goto: id };
      if (condition) opt.if = condition;
      hello.options.push(opt);
    });
    if (c.role === 'companion') {
      const cost = num(c.cost);
      const joinCond = '!inParty(target)';
      nodes.join = { text: c.joinText || "Lead the way.", do: [{ type: 'joinParty' }], options: [{ text: 'Glad to have you.', end: true }] };
      if (cost > 0) {
        hello.options.push({
          text: `Join me. (pay ${cost} ${this.kit.currency ?? 'gold'})`, goto: 'join', showDisabled: true,
          if: joinCond, disabledIf: `!self.hasItem('gold', ${cost})`,
          do: [{ type: 'takeItem', item: 'gold', qty: cost }],
        });
        if (this.kit.persuadeCheck) {
          hello.options.push({
            text: '[Persuade] Join me for free.', if: `${joinCond} && !flags.refused_${c.id}`,
            check: { id: 'persuade', dc: num(c.persuadeDC, 13) }, outcomes: { success: 'join', failure: 'refuse' },
          });
          nodes.refuse = { text: 'Nice try. Pay up or move on.', do: [{ type: 'setFlag', flag: `refused_${c.id}` }], next: 'hello' };
        }
      } else {
        hello.options.push({ text: 'Join me.', goto: 'join', if: joinCond });
      }
    }
    hello.options.push({ text: 'Goodbye.', end: true });
    return { start: 'hello', nodes };
  }

  topicAction(c, t, i) {
    const q = t.quest;
    switch (t.action) {
      case 'startQuest':
        return { effects: [{ type: 'quest', quest: q, stage: this.stageId(q, 'first') }], cond: `!quests.${q}.started` };
      case 'setQuestStage': {
        const need = t.needStage ? `quests.${q}.stage == '${this.stageId(q, t.needStage)}'` : `quests.${q}.started && !quests.${q}.done`;
        return { effects: [{ type: 'quest', quest: q, stage: this.stageId(q, t.stage) }], cond: need };
      }
      case 'completeQuest': {
        const need = t.needStage ? `quests.${q}.stage == '${this.stageId(q, t.needStage)}'` : `quests.${q}.started && !quests.${q}.done`;
        return { effects: [{ type: 'quest', quest: q, stage: this.stageId(q, 'last') }], cond: need };
      }
      case 'giveItem': {
        const flag = `gave_${c.id}_${i + 1}`;
        return { effects: [{ type: 'giveItem', item: t.item, qty: num(t.qty, 1) }, { type: 'setFlag', flag }], cond: `!flags.${flag}` };
      }
      case 'setFlag': {
        const f = flagId(t.flag || `${c.id}_${i + 1}`);
        return { effects: [{ type: 'setFlag', flag: f }], cond: `!flags.${f}` };
      }
      case 'rest': return { effects: [{ type: 'rest', rest: 'long' }] };
      case 'join': return { effects: [{ type: 'joinParty' }], cond: '!inParty(target)' };
      case 'fight': return { effects: [{ type: 'startCombat', enemies: ['target'], nearby: 3 }] };
      default: return { effects: [] };
    }
  }

  // ------------------------------------------------------------ objects

  objectTemplate(o) {
    const look = OBJECT_KINDS[o.kind] ?? OBJECT_KINDS.decoration;
    const t = {
      name: o.name, glyph: o.glyph || look.glyph, color: o.color || look.color,
      faction: 'neutral', ai: 'passive', tags: ['object', ...list(o.tags)],
    };
    if (Array.isArray(o.model) && o.model.length) t.model = structuredClone(o.model);
    const flag = `opened_${o.id}`;
    switch (o.kind) {
      case 'chest': {
        const loot = [...(num(o.gold) ? [{ type: 'giveItem', item: 'gold', qty: String(o.gold) }] : []),
          ...(o.loot ?? []).map((l) => ({ type: 'giveItem', item: l.item, qty: l.qty ?? 1 }))];
        t.interact = [{ type: 'if', cond: `!flags.${flag}`,
          then: [{ type: 'setFlag', flag }, { type: 'log', text: o.text || `You open the ${o.name}.` }, ...loot],
          else: [{ type: 'log', text: `The ${o.name} is empty.` }] }];
        break;
      }
      case 'door':
        t.interact = o.key
          ? [{ type: 'if', cond: `has('${o.key}')`,
              then: [{ type: 'log', text: o.text || `You unlock the ${o.name}.` }, { type: 'despawn' }],
              else: [{ type: 'log', text: o.lockedText || `The ${o.name} is locked.` }] }]
          : [{ type: 'log', text: o.text || `The ${o.name} opens.` }, { type: 'despawn' }];
        break;
      case 'sign':
        t.interact = [{ type: 'log', text: o.text || '(The writing has faded.)' }];
        break;
      case 'shrine':
        t.interact = [{ type: 'log', text: o.text || 'You rest here and recover.' }, { type: 'rest', rest: o.rest === 'short' ? 'short' : 'long' }];
        break;
      case 'lever':
        t.interact = [{ type: 'if', cond: `!flags.${flag}`,
          then: [{ type: 'setFlag', flag }, { type: 'log', text: o.text || 'Click! Something rumbles open.' },
            { type: 'setTile', tile: 'floor', x: num(o.opensX), y: num(o.opensY) }],
          else: [{ type: 'log', text: 'The lever is stuck.' }] }];
        break;
      default:
        t.interact = [{ type: 'log', text: o.text || `A ${o.name}.` }];
    }
    return t;
  }

  // ------------------------------------------------------------ maps

  normalizeRows(m) {
    const rows = (m.rows ?? []).map(String);
    const width = num(m.width, Math.max(1, ...rows.map((r) => r.length)));
    const height = num(m.height, Math.max(1, rows.length));
    const out = [];
    for (let y = 0; y < height; y++) out.push((rows[y] ?? '').padEnd(width, ' ').slice(0, width));
    return out;
  }

  firstFloor(m) {
    const rows = this.normalizeRows(m);
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) if (this.palette()[rows[y][x]]?.passable) return { x, y };
    return { x: 0, y: 0 };
  }

  buildMap(m) {
    const rows = this.normalizeRows(m).map((r) => [...r]);
    const legend = {};
    for (const [ch, t] of Object.entries(this.palette())) legend[ch] = t.id;
    legend['>'] = 'exit';
    const triggers = [];
    for (const [i, ex] of (m.exits ?? []).entries()) {
      if (rows[ex.y]?.[ex.x] !== undefined) rows[ex.y][ex.x] = '>';
      triggers.push({ id: `exit_${i + 1}`, on: 'enter', at: [num(ex.x), num(ex.y)],
        do: [{ type: 'teleport', map: ex.to, x: num(ex.tx), y: num(ex.ty) }] });
    }
    const spawns = [];
    const players = [];
    const count = {};
    for (const pl of m.placements ?? []) {
      const hit = this.find(pl.ref);
      if (!hit) continue;
      const { list: kind, spec } = hit;
      if (kind === 'characters' && spec.role === 'player') { players.push({ x: pl.x, y: pl.y }); continue; }
      if (kind === 'objects' && spec.kind === 'trap') {
        const n = (count[spec.id] = (count[spec.id] ?? 0) + 1);
        triggers.push({ id: `trap_${spec.id}_${n}`, on: 'enter', at: [pl.x, pl.y], once: spec.once !== false,
          do: [{ type: 'log', text: spec.text || `A trap! (${spec.name})` }, ...(this.kit.trap?.(spec) ?? [{ type: 'damage', amount: String(spec.damage || 1), on: 'self' }])] });
        continue;
      }
      const n = (count[spec.id] = (count[spec.id] ?? 0) + 1);
      const id = kind === 'enemies' ? `${spec.id}_${m.id}_${n}` : n === 1 ? spec.id : `${spec.id}_${n}`;
      spawns.push({ template: spec.id, id, x: pl.x, y: pl.y });
    }
    for (const [i, enc] of (m.encounters ?? []).entries()) {
      if (!enc.enemies?.length) continue;
      triggers.push({ id: `encounter_${i + 1}`, on: 'step', area: { x: num(enc.x), y: num(enc.y), w: num(enc.w, 1), h: num(enc.h, 1) },
        chance: num(enc.chance, 10), once: !!enc.once,
        do: [{ type: 'log', text: enc.text || 'You are ambushed!' }, { type: 'startCombat', enemies: enc.enemies }] });
    }
    const areas = {};
    for (const a of m.areas ?? []) areas[a.id] = { name: a.name || a.id, x: num(a.x), y: num(a.y), w: num(a.w, 1), h: num(a.h, 1) };
    const map = {
      name: m.name, layout: rows.map((r) => r.join('')), legend, spawns, triggers, areas,
      ...this.terrainOf(m),
      onEnter: m.intro ? [{ type: 'if', cond: `!flags.visited_${m.id}`, then: [{ type: 'setFlag', flag: `visited_${m.id}` }, { type: 'log', text: m.intro }] }] : undefined,
    };
    return { map, players };
  }

  /** Heights, decor and light of a map spec, cleaned up for the engine. */
  terrainOf(m) {
    const rows = this.normalizeRows(m);
    const W = rows[0]?.length ?? 0; const H = rows.length;
    const out = {};
    if (Array.isArray(m.heights) && m.heights.some((r) => /[1-9]/.test(r))) {
      out.heights = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => heightIn(m.heights, x, y)).join(''));
    }
    const decor = (m.decor ?? []).filter((d) => d && d.x >= 0 && d.y >= 0 && d.x < W && d.y < H && d.k);
    if (decor.length) out.decor = decor.map(({ x, y, k }) => ({ x, y, k }));
    if (m.light && m.light !== 'day') out.light = m.light;
    return out;
  }

  // ------------------------------------------------------------ checking

  /**
   * Build the module, load it into a scratch engine and report problems:
   * missing player, unknown references, broken exits, and the engine's own
   * content validation. Returns an array of strings ([] = ready to play).
   */
  validate() {
    const problems = [];
    const p = this.project;
    if (!p.characters.some((c) => c.role === 'player')) problems.push('Create at least one player character.');
    if (!p.maps.length) problems.push('Create at least one map.');
    const known = this.allIds();
    for (const m of p.maps) {
      for (const pl of m.placements ?? []) if (!known.has(pl.ref)) problems.push(`Map "${m.name}": placed "${pl.ref}" no longer exists.`);
      for (const ex of m.exits ?? []) if (!p.maps.some((x) => x.id === ex.to)) problems.push(`Map "${m.name}": exit leads to unknown map "${ex.to}".`);
      for (const enc of m.encounters ?? []) for (const id of enc.enemies ?? []) if (!p.enemies.some((x) => x.id === id)) problems.push(`Map "${m.name}": encounter uses unknown enemy "${id}".`);
    }
    if (p.maps.length && p.characters.some((c) => c.role === 'player') && !p.maps.some((m) => (m.placements ?? []).some((pl) => this.find(pl.ref)?.spec.role === 'player'))) {
      problems.push('Place your player character on a map (that is where the game starts).');
    }
    for (const c of p.characters) {
      for (const t of c.topics ?? []) {
        if (['startQuest', 'setQuestStage', 'completeQuest'].includes(t.action) && !p.quests.some((q) => q.id === t.quest)) problems.push(`${c.name}: topic "${t.ask}" needs a quest.`);
        if (t.action === 'giveItem' && !t.item) problems.push(`${c.name}: topic "${t.ask}" needs an item.`);
      }
    }
    problems.push(...this.storyProblems());
    const chars = new Set();
    for (const t of p.tiles ?? []) {
      if (!t.char || t.char.length !== 1 || TILE_PALETTE[t.char] || t.char === '>') problems.push(`Tile "${t.name}" needs its own map character.`);
      else if (chars.has(t.char)) problems.push(`Tiles share the map character "${t.char}".`);
      chars.add(t.char);
      if (!TILE_KINDS[t.kind]) problems.push(`Tile "${t.name}": unknown kind "${t.kind}".`);
    }
    if (this.ruleset.rules) problems.push(...rulesProblems(this.ruleset.rules, Engine).map((x) => `Rules: ${x}`));
    let mod;
    try {
      mod = this.build();
      const engine = new Engine({ ruleset: this.ruleset, seed: 1 });
      engine.loadModule(mod);
      problems.push(...validateModule(engine));
      if (!problems.length) engine.newGame();
    } catch (err) {
      problems.push(`Build error: ${err.message}`);
    }
    return problems;
  }

  /** Mistakes in quests and the story outline that would break the game. */
  storyProblems() {
    const p = this.project;
    const out = [];
    const has = (list, id) => p[list].some((x) => x.id === id);
    for (const q of p.quests) {
      const ids = this.stageIds(q);
      if (!ids.length) out.push(`Quest "${q.name}" has no stages.`);
      const start = q.start ?? {};
      if (start.how === 'enterMap' && !has('maps', start.map)) out.push(`Quest "${q.name}": choose the map that starts it.`);
      if (start.how === 'afterQuest' && !has('quests', start.quest)) out.push(`Quest "${q.name}": choose the quest that comes before it.`);
      if (start.how === 'flag' && !start.flag) out.push(`Quest "${q.name}": choose the story flag that starts it.`);
      if ((start.how ?? 'topic') === 'topic' && start.npc && !has('characters', start.npc)) out.push(`Quest "${q.name}": the quest giver no longer exists.`);
      (q.stages ?? []).forEach((raw, i) => {
        const st = this.stageSpec(raw);
        const where = `Quest "${q.name}", stage ${i + 1}`;
        for (const ob of st.objectives ?? []) {
          const def = OBJECTIVE_TYPES[ob.type];
          if (!def) { out.push(`${where}: unknown objective "${ob.type}".`); continue; }
          if (def.ref && !ob.ref) out.push(`${where}: "${def.label}" needs something to ${def.verb}.`);
          else if (def.ref && ob.ref && !has(def.ref, ob.ref) && !(def.ref === 'items' && (has('weapons', ob.ref) || has('armor', ob.ref) || this.kit.armory?.()?.[ob.ref]))) out.push(`${where}: "${ob.ref}" no longer exists.`);
          if (def.place) {
            const m = p.maps.find((x) => x.id === ob.map);
            if (!m) out.push(`${where}: choose the map to reach.`);
            else if (ob.area && !(m.areas ?? []).some((a) => a.id === ob.area)) out.push(`${where}: map "${m.name}" has no story area "${ob.area}".`);
          }
          if (def.flag && !ob.flag) out.push(`${where}: choose a story flag.`);
        }
        for (const b of st.branches ?? []) if (b.to && !ids.includes(b.to)) out.push(`${where}: a branch goes to a stage that no longer exists.`);
        if (st.next && !ids.includes(st.next)) out.push(`${where}: "then go to" points at a stage that no longer exists.`);
      });
    }
    for (const part of [...(p.story?.chapters ?? []).map((c) => ['Chapter', c]), ...(p.story?.endings ?? []).map((e) => ['Ending', e])]) {
      const [kind, x] = part;
      const w = x.when ?? {};
      const label = `${kind} "${x.title || x.id}"`;
      if (['questStarted', 'questDone', 'questFailed'].includes(w.event ?? 'questDone') && !has('quests', w.quest)) out.push(`${label}: choose its quest.`);
      if (w.event === 'enterMap' && !has('maps', w.map)) out.push(`${label}: choose its map.`);
      if (w.event === 'flag' && !w.flag) out.push(`${label}: choose its story flag.`);
    }
    return out;
  }

  /**
   * Hints that don't stop the game from running but probably are mistakes:
   * a quest nobody can start, an enemy to defeat that isn't on any map, an
   * item nobody can get, a stage that can't be reached.
   */
  warnings() {
    const p = this.project;
    const out = [];
    const placed = new Set(p.maps.flatMap((m) => (m.placements ?? []).map((pl) => pl.ref)));
    const inEncounter = new Set(p.maps.flatMap((m) => (m.encounters ?? []).flatMap((e) => e.enemies ?? [])));
    const obtainable = new Set([
      ...p.characters.flatMap((c) => [...(c.items ?? []).map((i) => i.item), c.weapon, c.armor, ...(c.topics ?? []).filter((t) => t.action === 'giveItem').map((t) => t.item)]),
      ...p.enemies.flatMap((e) => (e.loot ?? []).map((l) => l.item)),
      ...p.objects.flatMap((o) => (o.loot ?? []).map((l) => l.item)),
      ...p.quests.flatMap((q) => [q.reward?.item, ...(q.stages ?? []).map((st) => st?.reward?.item)]),
    ].filter(Boolean));
    const startedBy = new Set([
      ...p.characters.flatMap((c) => this.topicsFor(c).filter((t) => t.action === 'startQuest' || t.action === 'setQuestStage').map((t) => t.quest)),
      ...p.enemies.map((e) => e.onDefeat?.quest),
      ...p.quests.filter((q) => (q.start?.how ?? 'topic') !== 'topic').map((q) => q.id),
    ]);
    for (const q of p.quests) {
      if (!startedBy.has(q.id)) out.push(`Quest "${q.name}" never starts: give it a quest giver, or choose when it begins.`);
      let built;
      try { built = this.buildQuest(q); } catch { continue; }
      const ids = this.stageIds(q);
      const reach = new Set([ids[0]]);
      for (const st of Object.values(built.stages)) { if (st.next) reach.add(st.next); for (const b of st.branches ?? []) reach.add(b.to); }
      for (const c of p.characters) for (const t of this.topicsFor(c)) if (t.quest === q.id && t.action === 'setQuestStage') reach.add(this.stageId(q.id, t.stage));
      for (const c of p.characters) for (const t of this.topicsFor(c)) if (t.quest === q.id && t.action === 'completeQuest') reach.add(ids.at(-1));
      for (const e of p.enemies) if (e.onDefeat?.quest === q.id) reach.add(this.stageId(q.id, e.onDefeat.stage));
      ids.forEach((id, i) => { if (!reach.has(id)) out.push(`Quest "${q.name}": stage ${i + 1} can never be reached.`); });
      (q.stages ?? []).forEach((raw, i) => {
        for (const ob of this.stageSpec(raw).objectives ?? []) {
          const where = `Quest "${q.name}", stage ${i + 1}`;
          const name = this.find(ob.ref)?.spec.name ?? ob.ref;
          if (['talk', 'use'].includes(ob.type) && ob.ref && !placed.has(ob.ref)) out.push(`${where}: ${name} is not placed on any map yet.`);
          if (ob.type === 'defeat' && ob.ref && !placed.has(ob.ref) && !inEncounter.has(ob.ref)) out.push(`${where}: ${name} is not on any map or encounter yet.`);
          if (ob.type === 'collect' && ob.ref && !obtainable.has(ob.ref)) out.push(`${where}: nobody gives or drops "${name}" yet (put it in a chest, loot or a topic).`);
          if (ob.type === 'flag' && ob.flag && !this.flagSetters(ob.flag).length) out.push(`${where}: nothing sets the story flag "${ob.flag}" yet.`);
        }
      });
    }
    return out;
  }

  /** Who sets a story flag (topics with "Set a story flag"). */
  flagSetters(flag) {
    const f = flagId(flag);
    return this.project.characters.flatMap((c) => (c.topics ?? []).filter((t) => t.action === 'setFlag' && flagId(t.flag || '') === f).map((t) => ({ character: c, topic: t })));
  }

  /** Every story flag mentioned anywhere in the project (for pickers). */
  allFlags() {
    const p = this.project;
    const set = new Set((p.story?.flags ?? []).map((f) => flagId(f.id ?? f.name ?? f)));
    for (const c of p.characters) for (const t of c.topics ?? []) { if (t.action === 'setFlag' && t.flag) set.add(flagId(t.flag)); if (t.needFlag?.replace(/^!/, '')) set.add(flagId(t.needFlag.replace(/^!/, ''))); }
    for (const q of p.quests) {
      if (q.start?.flag) set.add(flagId(q.start.flag));
      for (const st of q.stages ?? []) {
        if (typeof st !== 'object') continue;
        for (const ob of st.objectives ?? []) if (ob.flag) set.add(flagId(ob.flag));
        for (const b of st.branches ?? []) if (['flag', 'notFlag'].includes(b.cond?.kind) && b.cond.value) set.add(flagId(b.cond.value));
      }
    }
    for (const part of [...(p.story?.chapters ?? []), ...(p.story?.endings ?? [])]) if (part.when?.flag) set.add(flagId(part.when.flag));
    return [...set].sort();
  }

  toJSON() {
    return structuredClone(this.project);
  }
}

/** A look with at least one field chosen (blank fields mean "automatic"). */
function hasLook(look) { return !!look && Object.values(look).some((v) => v !== '' && v !== undefined && v !== null); }
function cleanLook(look) {
  const out = {};
  for (const [k, v] of Object.entries(look)) if (v !== '' && v !== undefined && v !== null) out[k] = v === 'yes' ? true : v === 'no' ? false : v;
  return out;
}
