import { EventBus } from './EventBus.js';
import { Random } from './Random.js';
import { Registry } from './Registry.js';
import { evaluate } from './Expression.js';
import { Entity } from '../world/Entity.js';
import { builtinEffects } from '../world/Effects.js';
import { World } from '../world/World.js';
import { Combat, builtinAI } from '../combat/Combat.js';
import { DialogueRunner } from '../narrative/Dialogue.js';
import { Story } from '../narrative/Story.js';

export const SAVE_VERSION = 1;

/**
 * The Engine is the hub. It holds:
 *   - the active **ruleset**: your game system (stats, dice, checks, combat flow)
 *   - **registries** of content: items, actions, conditions, templates, maps...
 *   - the mutable **state**: entities, flags, quests, party, RNG
 *   - the subsystems: world (maps), combat, dialogue
 *
 * The engine core does not know what "strength", "armor class" or "a hit"
 * mean. All of that comes from the ruleset and the content you load.
 */
export class Engine {
  /**
   * @param {object} opts
   * @param {object} opts.ruleset   ruleset definition (see rulesets/*.js)
   * @param {number} [opts.seed]    RNG seed for reproducible games
   * @param {object[]} [opts.plugins]
   */
  constructor({ ruleset, seed, plugins = [], difficulty = 'normal' } = {}) {
    if (!ruleset) throw new Error('Engine needs a ruleset. Try: import d20 from "crpg-engine/rulesets/d20"');
    this.events = new EventBus();
    this.rng = new Random(seed);

    // ---- content registries (definitions: immutable during play)
    this.effects = new Registry('effect');
    this.actions = new Registry('action');
    this.items = new Registry('item');
    this.conditions = new Registry('condition');
    this.templates = new Registry('template');
    this.maps = new Registry('map');
    this.tiles = new Registry('tile');
    this.dialogues = new Registry('dialogue');
    this.quests = new Registry('quest');
    this.checks = new Registry('check');
    this.ai = new Registry('ai');
    this.scripts = new Registry('script');
    this.functions = {}; // extra functions available inside every expression

    for (const [id, fn] of Object.entries(builtinEffects)) this.effects.define(id, fn);
    for (const [id, fn] of Object.entries(builtinAI)) this.ai.define(id, fn);
    this.tiles.defineAll({
      floor: { passable: true, glyph: '.' },
      wall: { passable: false, opaque: true, glyph: '#' },
    });

    // ---- mutable state (everything here is saved)
    this.state = { flags: {}, quests: {}, party: [], clocks: {}, time: 0, settings: { difficulty } };
    this.entities = new Map();

    // ---- subsystems
    this.world = new World(this);
    this.dialogue = new DialogueRunner(this);
    this.story = new Story(this); // quest objectives, branches and story beats
    this.combat = null;
    this.installed = new Set();

    this.useRuleset(ruleset);
    for (const p of plugins) this.use(p);
  }

  // ================================================================ extension

  /**
   * Install a plugin. A plugin is either a function `(engine) => void` or an
   * object `{ id, install(engine) }` and may also carry content keys
   * (items, actions, ...) that are loaded as a module.
   */
  use(plugin) {
    const id = plugin.id ?? plugin.name;
    if (id && this.installed.has(id)) return this;
    if (typeof plugin === 'function') plugin(this);
    else {
      plugin.install?.(this);
      this.loadModule(plugin);
    }
    if (id) this.installed.add(id);
    this.events.emit('plugin:installed', { plugin });
    return this;
  }

  useRuleset(ruleset) {
    this.ruleset = ruleset;
    this.checks.defineAll(ruleset.checks ?? {});
    this.use(ruleset);
  }

  /**
   * Load a content module: plain JSON-compatible data. Keys:
   * items, actions, conditions, templates, maps, tiles, dialogues, quests, checks.
   * With `"patch": true` every definition is deep-merged into an existing one
   * (objects merge, arrays append) instead of replacing it.
   */
  loadModule(mod) {
    const keys = ['items', 'actions', 'conditions', 'templates', 'maps', 'tiles', 'dialogues', 'quests', 'checks'];
    for (const key of keys) {
      if (!mod[key]) continue;
      if (mod.patch) {
        // patch modules deep-merge into existing definitions, so a "stat pack"
        // can add rules data to a ruleset-neutral story module
        for (const [id, def] of Object.entries(mod[key])) {
          const prev = this[key].tryGet(id);
          this[key].define(id, prev ? mergeTemplates(prev, def) : { id, ...def });
        }
      } else this[key].defineAll(mod[key]);
    }
    if (mod.effects) this.effects.defineAll(mod.effects);
    if (mod.scripts) this.scripts.defineAll(mod.scripts);
    if (mod.ai) for (const [id, fn] of Object.entries(mod.ai)) this.ai.define(id, fn);
    if (mod.functions) Object.assign(this.functions, mod.functions);
    if (mod.flags) Object.assign(this.state.flags, mod.flags);
    if (mod.start) this.startInfo = mod.start;
    if (mod.story) this.story.load(mod.story);
    return this;
  }

  /**
   * Start a new game from the loaded module's `start` block:
   *   "start": { "party": ["hero"], "map": "village", "x": 3, "y": 4 }
   * Party entries are template ids (the entity gets the same id).
   */
  newGame(start = this.startInfo) {
    if (!start) throw new Error('No start block: pass one or load a module with "start"');
    for (const t of start.party ?? []) {
      const spec = typeof t === 'string' ? { template: t, id: t } : t;
      const e = this.createEntity(spec.template, { id: spec.id ?? spec.template, ...(spec.overrides ?? {}) });
      this.addToParty(e);
    }
    this.runEffects(start.do, { self: this.leader });
    if (start.map) this.world.enter(start.map, start.x, start.y);
    this.events.emit('game:start', {});
    return this;
  }

  // ================================================================ expressions

  /** Build the variable scope expressions see. */
  scope(extra = {}) {
    const engine = this;
    return {
      ...this.functions,
      flags: this.state.flags,
      quests: this.questView(),
      party: this.party,
      combat: this.combat,
      round: this.combat?.round ?? 0,
      clocks: this.clockView(),
      difficulty: this.difficulty,
      has: (itemId, qty = 1) => engine.party.some((p) => p.hasItem(itemId, qty)),
      inParty: (entity) => !!entity && engine.state.party.includes(entity.id),
      chance: (pct) => engine.rng.next() * 100 < pct,
      ...extra,
    };
  }

  /** Evaluate an expression in a context ({self, target, ...}). */
  eval(expr, ctx = {}) {
    return evaluate(expr, this.scope(ctx), { rng: this.rng, trace: ctx.trace });
  }

  /**
   * Evaluate a check parameter. A bare word that is not a known variable
   * (e.g. stat: 'might') is passed through as a string, so content can
   * write `{ stat: 'dex', dc: 'target.ac' }` without extra quoting.
   */
  evalParam(value, ctx = {}) {
    if (typeof value === 'string' && /^[A-Za-z_]\w*$/.test(value)) {
      const scope = this.scope(ctx);
      if (!(value in scope) && !['true', 'false', 'null'].includes(value)) return value;
    }
    return this.eval(value, ctx);
  }

  /** Replace {expr} placeholders in text: "Hello {self.name}". */
  interpolate(text, ctx = {}) {
    return String(text ?? '').replace(/\{([^{}]+)\}/g, (_, e) => {
      try {
        return String(this.eval(e, ctx));
      } catch {
        return `{${e}}`;
      }
    });
  }

  // ================================================================ entities

  /**
   * Create an entity from a template id (or inline data). Templates may
   * `extends` other templates, e.g. a race plus a class:
   *   { id:'dwarf_fighter', extends:['dwarf','fighter'], name:'Brokk' }
   */
  createEntity(templateOrData, overrides = {}) {
    const base = typeof templateOrData === 'string' ? this.resolveTemplate(templateOrData) : this.resolveTemplate(templateOrData);
    const data = mergeTemplates(base, overrides);
    if (typeof templateOrData === 'string') data.template = templateOrData;
    if (data.id && this.entities.has(data.id)) data.id = undefined;
    const entity = new Entity(this, data);
    this.entities.set(entity.id, entity);
    this.events.emit('entity:created', { entity });
    return entity;
  }

  resolveTemplate(t, seen = new Set()) {
    const def = typeof t === 'string' ? this.templates.get(t) : t;
    if (def.id && seen.has(def.id)) throw new Error(`Template cycle at "${def.id}"`);
    if (def.id) seen.add(def.id);
    const parents = [].concat(def.extends ?? []);
    let merged = {};
    for (const p of parents) merged = mergeTemplates(merged, this.resolveTemplate(p, seen));
    const { extends: _x, id: _id, ...own } = def;
    return mergeTemplates(merged, own);
  }

  entity(id) {
    const e = this.entities.get(id);
    if (!e) throw new Error(`No entity "${id}"`);
    return e;
  }

  removeEntity(entity) {
    this.world.remove(entity);
    this.entities.delete(entity.id);
    this.state.party = this.state.party.filter((id) => id !== entity.id);
  }

  get party() {
    return this.state.party.map((id) => this.entities.get(id)).filter(Boolean);
  }

  /** The first party member still standing (or the first member if all are down). */
  get leader() {
    const party = this.party;
    return party.find((p) => !p.isDefeated) ?? party[0];
  }

  addToParty(entity) {
    if (!this.state.party.includes(entity.id)) this.state.party.push(entity.id);
    entity.controller = 'player';
    entity.faction = this.ruleset.playerFaction ?? 'party';
    // monsters may use a special default AI (ruleset.defaultAI); party members use partyAI
    if (entity.ai === this.ruleset.defaultAI) entity.ai = this.ruleset.partyAI ?? 'basic';
    this.events.emit('party:join', { entity });
  }

  // ================================================================ rules

  /**
   * Perform a check (attack roll, saving throw, skill check, 2d6 move ...).
   * The definition comes from the ruleset's `checks` or `engine.checks`:
   *
   *   { roll: '1d20 + bonus', target: 'dc', compare: '>=',
   *     critical: 'natural == 20', fumble: 'natural == 1' }
   *   or
   *   { roll: '2d6 + bonus', bands: [{min:10, outcome:'strong', success:true}, ...] }
   *   or, for pools that count hits (total = dice showing 5+):
   *   { roll: "roll(pool + 'd10')", successes: '5', target: 'need' }
   *
   * Everything in `params` (self, target, stat, dc, bonus...) is visible to the expressions.
   */
  check(id, params = {}) {
    const def = this.checks.get(id);
    const trace = { rolls: [] };
    const ctx = { ...(def.defaults ?? {}), ...params, trace };
    // pre-compute named values so formulas can reference each other
    for (const [k, expr] of Object.entries(def.let ?? {})) ctx[k] = this.eval(expr, ctx);
    const firstRoll = trace.rolls.length;
    let total = Number(this.eval(def.roll, ctx));
    const natural = trace.rolls[firstRoll]?.total ?? total;
    // dice pools that count hits: { successes: '5' } → total = dice showing 5 or more
    if (def.successes !== undefined) {
      const at = Number(this.eval(def.successes, ctx));
      total = (trace.rolls[firstRoll]?.kept ?? trace.rolls[firstRoll]?.dice ?? []).filter((d) => d >= at).length;
    }
    ctx.total = total;
    ctx.natural = natural;
    ctx.dice = trace.rolls[firstRoll]?.dice ?? []; // every die of the main roll, e.g. for count(dice, 6)
    ctx.kept = trace.rolls[firstRoll]?.kept ?? [];

    let outcome;
    let success;
    let margin = 0;
    if (def.bands) {
      const band = def.bands.find((b) => b.min === undefined || total >= Number(this.eval(b.min, ctx)));
      outcome = band.outcome;
      success = band.success ?? false;
    } else {
      const target = Number(this.eval(def.target ?? 'dc', ctx));
      ctx.vs = target;
      const cmp = def.compare ?? '>=';
      success = cmp === '>=' ? total >= target : cmp === '>' ? total > target : cmp === '<=' ? total <= target : total < target;
      margin = cmp.startsWith('>') ? total - target : target - total;
      ctx.margin = margin;
      outcome = success ? 'success' : 'failure';
      if (def.critical && this.eval(def.critical, ctx)) { outcome = 'critical'; success = true; }
      else if (def.fumble && this.eval(def.fumble, ctx)) { outcome = 'fumble'; success = false; }
    }
    if (def.outcome) outcome = this.eval(def.outcome, { ...ctx, outcome, success }) ?? outcome;

    const vars = Object.fromEntries(Object.keys(def.let ?? {}).map((k) => [k, ctx[k]]));
    const result = { check: id, total, natural, outcome, success, margin, rolls: trace.rolls, dice: ctx.dice, params, vars };
    this.events.emit('check', result);
    return result;
  }

  /**
   * Run outcome-keyed effects. Missing keys fall back so content stays short:
   *   critical → success, fumble → failure, strong → success, weak → success, miss → failure
   */
  runOutcome(map, outcome, ctx) {
    const key = this.outcomeKey(map, outcome);
    if (key) this.runEffects(map[key], { ...ctx, outcome });
  }

  /** Find which key of `map` handles `outcome`, following the fallback chain. */
  outcomeKey(map, outcome) {
    if (!map) return null;
    const fallback = { critical: 'success', fumble: 'failure', strong: 'success', weak: 'success', miss: 'failure', ...(this.ruleset.outcomeFallbacks ?? {}) };
    let key = outcome;
    const seen = new Set();
    while (key && map[key] === undefined && !seen.has(key)) {
      seen.add(key);
      key = fallback[key];
    }
    return key && map[key] !== undefined ? key : null;
  }

  /** Execute a list of effect objects. */
  runEffects(effects, ctx = {}) {
    const results = [];
    for (const fx of [].concat(effects ?? [])) {
      if (fx.if !== undefined && !this.eval(fx.if, ctx)) continue;
      const handler = this.effects.get(fx.type);
      const payload = this.events.emit(`effect:${fx.type}`, { effect: fx, ctx, cancel: false });
      if (payload.cancel) continue;
      results.push(handler(this, fx, ctx));
    }
    if (results.length) this.events.emit('effects:after', { effects, ctx });
    return results;
  }

  applyCondition(entity, conditionId, { duration, source } = {}) {
    const def = this.conditions.get(conditionId);
    const existing = entity.conditions.find((c) => c.id === conditionId);
    const dur = duration ?? def.duration ?? null; // null = until removed
    if (def.immunity && this.eval(def.immunity, { self: entity })) return;
    if (existing) {
      const mode = def.stacking ?? 'refresh';
      if (mode === 'ignore') return;
      if (mode === 'stack') existing.stacks = Math.min((existing.stacks ?? 1) + 1, def.maxStacks ?? Infinity);
      if (dur !== null) existing.remaining = Math.max(existing.remaining ?? 0, dur);
    } else {
      entity.conditions.push({ id: conditionId, remaining: dur, stacks: 1, source: source?.id ?? null });
      this.log(`${entity.name} is ${def.name ?? conditionId}.`, 'condition');
      this.runEffects(def.onApply, { self: entity, target: entity, source });
    }
    this.events.emit('condition:applied', { entity, condition: def });
  }

  removeCondition(entity, conditionId) {
    const i = entity.conditions.findIndex((c) => c.id === conditionId);
    if (i < 0) return;
    entity.conditions.splice(i, 1);
    const def = this.conditions.get(conditionId);
    this.runEffects(def.onRemove, { self: entity, target: entity });
    this.log(`${entity.name} is no longer ${def.name ?? conditionId}.`, 'condition');
    this.events.emit('condition:removed', { entity, condition: def });
  }

  /** Advance an entity's conditions by one tick ('turnStart' | 'turnEnd' | 'rest' ...). */
  tickConditions(entity, phase) {
    for (const c of [...entity.conditions]) {
      const def = this.conditions.get(c.id);
      const hook = phase === 'turnStart' ? def.onTurnStart : phase === 'turnEnd' ? def.onTurnEnd : def[`on${phase[0].toUpperCase()}${phase.slice(1)}`];
      if (hook) this.runEffects(hook, { self: entity, target: entity, stacks: c.stacks });
      if (def.saveEnds && phase === (def.saveAt ?? 'turnEnd')) {
        const r = this.check(def.saveEnds.check ?? 'save', { self: entity, ...def.saveEnds });
        if (r.success) { this.removeCondition(entity, c.id); continue; }
      }
      if (phase === (def.tickOn ?? 'turnEnd') && c.remaining !== null && c.remaining !== undefined) {
        c.remaining -= 1;
        if (c.remaining <= 0) this.removeCondition(entity, c.id);
      }
    }
  }

  grantXP(entity, amount) {
    entity.xp += amount;
    this.log(`${entity.name} gains ${amount} XP.`, 'xp');
    const prog = this.ruleset.progression;
    if (!prog) return;
    for (;;) {
      const needed = prog.xpForLevel
        ? Number(this.eval(prog.xpForLevel, { self: entity, level: entity.level + 1 }))
        : prog.xpTable?.[entity.level];
      if (needed === undefined || entity.xp < needed || (prog.maxLevel && entity.level >= prog.maxLevel)) break;
      entity.level += 1;
      this.runEffects(prog.onLevelUp, { self: entity, target: entity });
      for (const key of Object.keys(this.ruleset.resources ?? {})) {
        if (this.ruleset.resources[key].refillOnLevel !== false) entity.resources[key] = entity.resourceMax(key);
      }
      this.log(`${entity.name} reached level ${entity.level}!`, 'level');
      this.events.emit('entity:levelup', { entity });
    }
  }

  /**
   * Use an item (potion, scroll, key...). Runs the item's `use` effects and
   * consumes one if `consumable`. In combat, prefer combat.useItem so the
   * action economy is paid.
   */
  useItem(user, itemId, target = user, extra = {}) {
    const def = this.items.get(itemId);
    if (!user.hasItem(itemId)) throw new Error(`${user.name} has no ${def.name}`);
    if (!def.use) throw new Error(`${def.name} cannot be used`);
    if (def.useIf && !this.eval(def.useIf, { self: user, target })) throw new Error(`${def.name} cannot be used now`);
    this.log(`${user.name} uses ${def.name}${target !== user ? ` on ${target.name}` : ''}.`, 'action');
    this.runEffects(def.use, { ...extra, self: user, target, item: def });
    if (def.consumable) user.removeItem(itemId, 1);
    this.events.emit('item:used', { user, item: def, target });
  }

  // ================================================================ difficulty

  /**
   * The active difficulty preset. Built-in presets scale enemy hit points
   * (`enemyHp`) and damage dealt to the party (`enemyDamage`). A ruleset can
   * add or override presets and fields with `ruleset.difficulty`.
   */
  get difficulty() {
    const base = {
      story: { label: 'Story', enemyHp: 0.6, enemyDamage: 0.5 },
      easy: { label: 'Easy', enemyHp: 0.8, enemyDamage: 0.75 },
      normal: { label: 'Normal', enemyHp: 1, enemyDamage: 1 },
      hard: { label: 'Hard', enemyHp: 1.3, enemyDamage: 1.25 },
    };
    const id = this.state.settings?.difficulty ?? 'normal';
    return { id, ...base.normal, ...(base[id] ?? {}), ...(this.ruleset.difficulty?.[id] ?? {}) };
  }

  setDifficulty(id) {
    (this.state.settings ??= {}).difficulty = id;
    this.events.emit('settings:difficulty', { difficulty: this.difficulty });
  }

  isPlayerSide(entity) {
    return entity.controller === 'player' || entity.faction === (this.ruleset.playerFaction ?? 'party');
  }

  // ================================================================ clocks

  /**
   * Progress clocks (as in many modern tabletop games): a named counter with
   * N segments. Tick them from effects and read them in expressions:
   *   {type:'clock', clock:'alarm', segments: 4, tick: 1, onComplete:[...]}
   *   "clocks.alarm.filled >= 2", "clocks.alarm.done"
   */
  tickClock(id, amount = 1, { segments, label, onComplete } = {}) {
    const c = (this.state.clocks[id] ??= { label: label ?? id, segments: segments ?? 4, filled: 0, done: false });
    if (segments) c.segments = segments;
    if (label) c.label = label;
    if (onComplete) c.onComplete = onComplete; // remembered, so any later tick can complete it
    if (c.done && amount > 0) return c;
    c.filled = Math.max(0, Math.min(c.segments, c.filled + amount));
    this.log(`Clock "${c.label}": ${c.filled}/${c.segments}`, 'clock');
    this.events.emit('clock:tick', { id, clock: c });
    if (c.filled >= c.segments && !c.done) {
      c.done = true;
      this.events.emit('clock:complete', { id, clock: c });
      this.runEffects(c.onComplete, { self: this.leader });
    }
    return c;
  }

  clockView() {
    const out = {};
    for (const [id, c] of Object.entries(this.state.clocks ?? {})) out[id] = { ...c };
    return out;
  }

  // ================================================================ rests

  /**
   * Rest the party. The ruleset decides what a rest is:
   *   rests: { short: { label, effects:[...] }, long: { includes:['short'], effects:[...] } }
   * Resources with `refresh: 'short' | 'long'` refill, and conditions with
   * `removeOnRest: 'short' | 'long'` end.
   */
  rest(kind = 'long') {
    const def = this.ruleset.rests?.[kind];
    if (!def) throw new Error(`Ruleset "${this.ruleset.id}" has no "${kind}" rest`);
    if (this.combat) throw new Error('You cannot rest during combat');
    const kinds = new Set([kind, ...(def.includes ?? [])]);
    for (const m of this.party) {
      if (m.hasTag('dead')) continue;
      for (const [key, r] of Object.entries(this.ruleset.resources ?? {})) {
        if (r.refresh && kinds.has(r.refresh)) m.resources[key] = m.resourceMax(key);
      }
      for (const c of [...m.conditions]) {
        const cd = this.conditions.get(c.id);
        if (cd.removeOnRest && kinds.has(cd.removeOnRest)) this.removeCondition(m, c.id);
      }
      this.runEffects(def.effects, { self: m, target: m, rest: kind });
    }
    this.log(`The party takes a ${def.label ?? kind} rest.`, 'rest');
    this.events.emit('rest', { kind });
  }

  // ================================================================ quests

  setQuestStage(questId, stage) {
    const def = this.quests.get(questId);
    const st = def.stages?.[stage];
    if (!st) throw new Error(`Quest "${questId}" has no stage "${stage}"`);
    const q = (this.state.quests[questId] ??= { stage: null, history: [] });
    q.stage = stage;
    q.history.push(stage);
    if (st.complete) q.done = true;
    if (st.failed) q.failed = true;
    this.log(`Quest updated: ${def.name}: ${this.interpolate(st.text)}`, 'quest');
    this.runEffects(st.do, { self: this.leader }); // rewards go to the party leader
    this.events.emit('quest:stage', { quest: def, stage, state: q });
  }

  questView() {
    const out = {};
    for (const id of this.quests.ids()) {
      const q = this.state.quests[id];
      out[id] = { stage: q?.stage ?? null, started: !!q, done: !!q?.done, failed: !!q?.failed };
    }
    return out;
  }

  // ================================================================ combat

  /**
   * Begin an encounter. `enemies` may be template ids, {template, x, y}
   * objects or existing entities. The party fights on their side.
   */
  startCombat({ enemies = [], allies = [], nearby = 0, onVictory, onDefeat, ctx = {} } = {}) {
    const spawn = (spec, faction) => {
      if (spec instanceof Entity) return spec;
      if (spec === 'target' && ctx.target) return ctx.target;
      if (typeof spec === 'string' && this.entities.has(spec)) return this.entities.get(spec);
      const tpl = typeof spec === 'string' ? spec : spec.template;
      const e = this.createEntity(tpl, { faction, ...(typeof spec === 'object' ? spec.overrides : {}) });
      if (this.world.map) {
        const pos = typeof spec === 'object' && spec.x !== undefined ? spec : this.world.freeSpotNear(this.leader?.position ?? { x: 0, y: 0 }, 2);
        if (pos) this.world.place(e, pos.x, pos.y);
      }
      return e;
    };
    const foes = enemies.map((s) => spawn(s, 'enemy'));
    // pull in other hostile creatures standing close by (a goblin's friends join in)
    if (nearby > 0 && this.world.map) {
      const centers = [...foes, this.leader].filter((e) => e?.position);
      for (const e of this.world.entitiesOnMap()) {
        if (foes.includes(e) || e.isDefeated || e.faction !== 'enemy') continue;
        if (centers.some((c) => this.world.distance(c.position, e.position) <= nearby)) foes.push(e);
      }
    }
    const friends = [...this.party, ...allies.map((s) => spawn(s, this.ruleset.playerFaction ?? 'party'))];
    this.combat = new Combat(this, { sides: { party: friends, enemy: foes }, onVictory, onDefeat, ctx });
    this.combat.start();
    return this.combat;
  }

  // ================================================================ misc

  log(text, kind = 'info') {
    this.events.emit('log', { text, kind, time: this.state.time });
  }

  // ================================================================ save / load

  /** Snapshot all mutable state as JSON-safe data. Content is not saved. */
  save() {
    return {
      version: SAVE_VERSION,
      ruleset: this.ruleset.id,
      rng: this.rng.toJSON(),
      state: structuredClone(this.state),
      entities: [...this.entities.values()].map((e) => structuredClone(e.toJSON())),
      world: this.world.toJSON(),
    };
  }

  /** Restore a snapshot made by save(). Content modules must already be loaded. */
  load(data) {
    if (data.version !== SAVE_VERSION) throw new Error(`Unsupported save version ${data.version}`);
    if (data.ruleset !== this.ruleset.id) throw new Error(`Save is for ruleset "${data.ruleset}", engine runs "${this.ruleset.id}"`);
    this.rng = Random.fromJSON(data.rng);
    this.state = structuredClone(data.state);
    this.entities.clear();
    for (const e of data.entities) this.entities.set(e.id, Entity.fromJSON(this, e));
    this.combat = null;
    this.dialogue.active = null;
    this.world.fromJSON(data.world);
    this.events.emit('game:loaded', {});
  }
}

/**
 * Merge template data. Objects merge deeply, arrays concatenate
 * (deduplicated), and scalars are overridden by later layers.
 */
export function mergeTemplates(a = {}, b = {}) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (v === undefined) continue;
    const prev = out[k];
    if (Array.isArray(v) && Array.isArray(prev)) {
      out[k] = [...prev, ...v.filter((x) => typeof x === 'object' || !prev.includes(x))];
    } else if (isPlain(v) && isPlain(prev)) out[k] = mergeTemplates(prev, v);
    else out[k] = v;
  }
  return out;
}

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
