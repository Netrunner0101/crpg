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
 *   const c = new Creator(rulesets.srd5e, { name: 'Bandit Camp' });
 *   c.player({ name: 'Ash', class: 'fighter' });
 *   c.enemy({ name: 'Bandit', tier: 'normal', weapon: 'scimitar' });
 *   c.map({ name: 'Camp', rows: ['#####', '#...#', '#####'], placements: [{ ref: 'ash', x: 1, y: 1 }, { ref: 'bandit', x: 3, y: 1 }] });
 *   const module = c.build();           // → engine.loadModule(module); engine.newGame();
 *   const problems = c.validate();      // [] when everything is consistent
 *
 * A Creator wraps a plain "project" object, so it can be saved as JSON and
 * edited again later (the visual Creator in tools/creator does exactly that).
 */
import { Engine } from '../core/Engine.js';
import { validateModule } from '../core/Validate.js';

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
  rest: 'Let the party rest',
  join: 'Join the party',
  fight: 'Start a fight with this character',
};

export const ROLES = { player: 'Player character', companion: 'Companion (can join)', npc: 'NPC' };

/** "Old Chest #2" → "old_chest_2" */
export function slug(text, fallback = 'thing') {
  let s = String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!s) s = fallback;
  if (/^[0-9]/.test(s)) s = `x_${s}`;
  return s;
}

export function emptyProject(rulesetId = 'srd5e', name = 'My Adventure') {
  return { name, ruleset: rulesetId, characters: [], enemies: [], weapons: [], armor: [], items: [], objects: [], quests: [], maps: [] };
}

const LISTS = ['characters', 'enemies', 'weapons', 'armor', 'items', 'objects', 'quests', 'maps'];
const list = (v) => (Array.isArray(v) ? v : v ? String(v).split(',').map((x) => x.trim()).filter(Boolean) : []);
const num = (v, d = 0) => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? d : Number(v));

export class Creator {
  /**
   * @param {object} ruleset  e.g. rulesets.srd5e (should have a `create` kit)
   * @param {object} [project] an existing project, or partial settings like { name }
   */
  constructor(ruleset, project = {}) {
    this.ruleset = ruleset;
    this.kit = ruleset.create ?? {};
    this.project = { ...emptyProject(ruleset.id), ...structuredClone(project), ruleset: ruleset.id };
    for (const k of LISTS) this.project[k] ??= [];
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
    for (const q of p.quests) if (q.reward) q.reward.item = fix(q.reward.item);
    return id;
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
  /** { name, rows: [...], placements: [{ref, x, y}], exits: [{x, y, to, tx, ty}], encounters: [{x,y,w,h,chance,enemies}], intro } */
  map(spec) { return this.add('maps', { rows: [], placements: [], exits: [], encounters: [], ...spec }); }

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

    // tiles
    for (const t of [...Object.values(TILE_PALETTE), EXIT_TILE]) {
      const { id, name, ...rest } = t;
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
    for (const q of p.quests) {
      const stages = {};
      const ids = q.stages.map((s, i) => (typeof s === 'object' && s.id ? s.id : `s${i + 1}`));
      q.stages.forEach((s, i) => {
        stages[ids[i]] = { text: typeof s === 'object' ? s.text : s };
      });
      if (ids.length) {
        const last = stages[ids.at(-1)];
        last.complete = true;
        last.do = this.rewardEffects(q.reward ?? {});
      }
      mod.quests[q.id] = { name: q.name, stages };
    }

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
      if (c.role !== 'player' && (c.greeting || c.topics?.length || c.role === 'companion')) {
        t.dialogue = c.id;
        mod.dialogues[c.id] = this.dialogueFor(c);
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
    const q = this.project.quests.find((x) => x.id === questId);
    const ids = (q?.stages ?? []).map((s, i) => (typeof s === 'object' && s.id ? s.id : `s${i + 1}`));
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
      const condition = [topic.if, cond].filter(Boolean).map((x) => `(${x})`).join(' && ') || undefined;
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
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) if (TILE_PALETTE[rows[y][x]]?.passable) return { x, y };
    return { x: 0, y: 0 };
  }

  buildMap(m) {
    const rows = this.normalizeRows(m).map((r) => [...r]);
    const legend = {};
    for (const [ch, t] of Object.entries(TILE_PALETTE)) legend[ch] = t.id;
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
    const map = {
      name: m.name, layout: rows.map((r) => r.join('')), legend, spawns, triggers,
      onEnter: m.intro ? [{ type: 'if', cond: `!flags.visited_${m.id}`, then: [{ type: 'setFlag', flag: `visited_${m.id}` }, { type: 'log', text: m.intro }] }] : undefined,
    };
    return { map, players };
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

  toJSON() {
    return structuredClone(this.project);
  }
}
