/**
 * Built-in effect types.
 *
 * An *effect* is a small piece of data that changes the game:
 *
 *   { "type": "damage", "amount": "1d8 + self.str_mod", "damageType": "fire" }
 *   { "type": "setFlag", "flag": "met_king", "value": true }
 *   { "type": "if", "cond": "target.hp < 5", "then": [...], "else": [...] }
 *
 * Actions, items, conditions, dialogue choices, map triggers and rulesets all
 * speak in effects. To add a new kind, call `engine.effects.define('myType', fn)`.
 * Redefining a built-in (for example 'damage') replaces it everywhere.
 *
 * Handler signature: (engine, effect, ctx) => any
 *   ctx = { self, target, source, outcome, trace, ... }  (self = whoever caused it)
 */

const ev = (engine, expr, ctx) => engine.eval(expr, ctx);

/** Resolve the entity an effect applies to: "self", "target" (default) or an entity id. */
export function pickSubject(engine, effect, ctx, fallback = 'target') {
  const who = effect.on ?? fallback;
  if (who === 'self') return ctx.self;
  if (who === 'target') return ctx.target ?? ctx.self;
  if (who === 'party') return engine.party;
  return engine.entity(who);
}

function each(subject, fn) {
  if (Array.isArray(subject)) subject.forEach(fn);
  else if (subject) fn(subject);
}

export const builtinEffects = {
  // ---------------------------------------------------------------- resources
  damage(engine, fx, ctx) {
    each(pickSubject(engine, fx, ctx), (target) => {
      const rules = engine.ruleset;
      let amount = Math.floor(Number(ev(engine, fx.amount, { ...ctx, target })));
      if (fx.multiplier) amount = Math.floor(amount * Number(ev(engine, fx.multiplier, { ...ctx, target })));
      const damageType = fx.damageType !== undefined ? engine.evalParam(fx.damageType, { ...ctx, target }) : null;
      const before = target.resources[rules.damageResource ?? 'hp'];
      const payload = engine.events.emit('damage:before', {
        ...ctx, target, amount, damageType, cancel: false,
      });
      if (payload.cancel) return;
      amount = payload.amount;
      if (rules.damageFormula) {
        amount = Math.floor(Number(ev(engine, rules.damageFormula, { ...ctx, target, amount, damageType: payload.damageType })));
      }
      // difficulty: scale damage the party takes from non-party sources
      const mult = engine.difficulty.enemyDamage ?? 1;
      if (mult !== 1 && amount > 0 && engine.isPlayerSide(target) && !(ctx.self && engine.isPlayerSide(ctx.self))) {
        amount = Math.max(1, Math.round(amount * mult));
      }
      amount = Math.max(0, amount);
      const res = fx.resource ?? rules.damageResource ?? 'hp';
      target.resources[res] = Math.max(rules.resources?.[res]?.min ?? 0, target.resources[res] - amount);
      engine.log(`${target.name} takes ${amount}${payload.damageType ? ` ${payload.damageType}` : ''} damage.`, 'damage');
      engine.events.emit('damage:after', { ...ctx, target, amount, before, damageType: payload.damageType });
      if (target.isDefeated) engine.events.emit('entity:defeated', { entity: target, by: ctx.self });
    });
  },

  heal(engine, fx, ctx) {
    each(pickSubject(engine, fx, ctx), (target) => {
      const res = fx.resource ?? engine.ruleset.damageResource ?? 'hp';
      const amount = Math.max(0, Math.floor(Number(ev(engine, fx.amount, { ...ctx, target }))));
      const before = target.resources[res];
      target.resources[res] = Math.min(target.resourceMax(res), before + amount);
      engine.log(`${target.name} recovers ${target.resources[res] - before} ${res}.`, 'heal');
      engine.events.emit('heal', { ...ctx, target, amount, before, resource: res });
    });
  },

  /** Generic resource change: { type:'resource', resource:'mp', amount:'-3' } */
  resource(engine, fx, ctx) {
    each(pickSubject(engine, fx, ctx, 'self'), (t) => {
      const def = engine.ruleset.resources?.[fx.resource];
      if (!def) throw new Error(`Unknown resource "${fx.resource}"`);
      const v = Math.floor(Number(ev(engine, fx.amount, { ...ctx, target: t })));
      const max = t.resourceMax(fx.resource);
      t.resources[fx.resource] = Math.min(max, Math.max(def.min ?? 0, (fx.set ? 0 : t.resources[fx.resource]) + v));
    });
  },

  /** Permanently change an attribute: { type:'attribute', attribute:'str', amount: 1 } */
  attribute(engine, fx, ctx) {
    each(pickSubject(engine, fx, ctx, 'self'), (t) => {
      t.attributes[fx.attribute] = (fx.set ? 0 : t.attributes[fx.attribute] ?? 0) + Number(ev(engine, fx.amount, { ...ctx, target: t }));
    });
  },

  // ---------------------------------------------------------------- conditions
  applyCondition(engine, fx, ctx) {
    each(pickSubject(engine, fx, ctx), (t) => engine.applyCondition(t, fx.condition, {
      duration: fx.duration !== undefined ? ev(engine, fx.duration, { ...ctx, target: t }) : undefined,
      source: ctx.self,
    }));
  },

  removeCondition(engine, fx, ctx) {
    each(pickSubject(engine, fx, ctx), (t) => engine.removeCondition(t, fx.condition));
  },

  addTag(engine, fx, ctx) { each(pickSubject(engine, fx, ctx, 'self'), (t) => t.tags.add(fx.tag)); },
  removeTag(engine, fx, ctx) { each(pickSubject(engine, fx, ctx, 'self'), (t) => t.tags.delete(fx.tag)); },

  // ---------------------------------------------------------------- items & progression
  giveItem(engine, fx, ctx) {
    each(pickSubject(engine, fx, ctx, 'self'), (t) => {
      const qty = Number(ev(engine, fx.qty ?? 1, ctx));
      t.addItem(fx.item, qty);
      engine.log(`${t.name} receives ${qty > 1 ? `${qty}× ` : ''}${engine.items.get(fx.item).name}.`, 'loot');
    });
  },

  takeItem(engine, fx, ctx) {
    each(pickSubject(engine, fx, ctx, 'self'), (t) => t.removeItem(fx.item, Number(ev(engine, fx.qty ?? 1, ctx))));
  },

  giveXP(engine, fx, ctx) {
    const subject = pickSubject(engine, fx, ctx, 'party');
    let amount = Number(ev(engine, fx.amount, ctx));
    // ruleset.xpShare = 'split' divides XP among the party (5e style); default: everyone gets it all
    if (Array.isArray(subject) && engine.ruleset.xpShare === 'split') {
      const alive = subject.filter((p) => !p.hasTag('dead'));
      amount = Math.floor(amount / Math.max(1, alive.length));
      return each(alive, (t) => engine.grantXP(t, amount));
    }
    each(subject, (t) => engine.grantXP(t, amount));
  },

  /** Progress clock: { type:'clock', clock:'alarm', label:'Alarm', segments:4, tick:1, onComplete:[...] } */
  clock(engine, fx, ctx) {
    engine.tickClock(fx.clock, Number(ev(engine, fx.tick ?? 1, ctx)), { segments: fx.segments, label: fx.label, onComplete: fx.onComplete });
  },

  /** { type:'rest', rest:'long' }: e.g. on an inn keeper's dialogue option or a campfire trigger. */
  rest(engine, fx) {
    engine.rest(fx.rest ?? 'long');
  },

  /** Change a combat turn pool: { type:'pool', pool:'move', amount:'self.speed' } (Dash, Action Surge...). */
  pool(engine, fx, ctx) {
    const combat = ctx.combat ?? engine.combat;
    if (!combat) return;
    each(pickSubject(engine, fx, ctx, 'self'), (t) => {
      const pools = combat.pool(t);
      pools[fx.pool] = (pools[fx.pool] ?? 0) + Number(ev(engine, fx.amount ?? 1, { ...ctx, target: t }));
    });
  },

  // ---------------------------------------------------------------- world state
  setFlag(engine, fx, ctx) {
    engine.state.flags[fx.flag] = fx.value === undefined ? true : ev(engine, fx.value, ctx);
  },

  incFlag(engine, fx, ctx) {
    engine.state.flags[fx.flag] = (engine.state.flags[fx.flag] ?? 0) + Number(ev(engine, fx.amount ?? 1, ctx));
  },

  quest(engine, fx) {
    engine.setQuestStage(fx.quest, fx.stage);
  },

  log(engine, fx, ctx) {
    engine.log(engine.interpolate(fx.text, ctx), fx.kind ?? 'info');
  },

  emit(engine, fx, ctx) {
    engine.events.emit(fx.event, { ...ctx, ...(fx.data ?? {}) });
  },

  /** Run a named JavaScript function registered with engine.scripts.define(). */
  script(engine, fx, ctx) {
    return engine.scripts.get(fx.script)(engine, ctx, fx.args ?? {});
  },

  // ---------------------------------------------------------------- flow control
  if(engine, fx, ctx) {
    const branch = ev(engine, fx.cond, ctx) ? fx.then : fx.else;
    if (branch) engine.runEffects(branch, ctx);
  },

  /** { type:'chance', chance: 25, do:[...] } : percent chance (an expression is allowed). */
  chance(engine, fx, ctx) {
    if (engine.rng.next() * 100 < Number(ev(engine, fx.chance, ctx))) engine.runEffects(fx.do, ctx);
    else if (fx.else) engine.runEffects(fx.else, ctx);
  },

  /** Weighted random table: { type:'random', table:[{weight:3, do:[...]}, ...] } */
  random(engine, fx, ctx) {
    const row = engine.rng.weighted(fx.table);
    if (row?.do) engine.runEffects(row.do, ctx);
  },

  /** Make a check mid-effect: { type:'check', check:'save', params:{stat:'con', dc:12}, on:{success:[..], failure:[..]} } */
  check(engine, fx, ctx) {
    const subject = fx.who === 'self' ? ctx.self : ctx.target ?? ctx.self;
    const params = Object.fromEntries(Object.entries(fx.params ?? {}).map(([k, v]) => [k, engine.evalParam(v, ctx)]));
    const result = engine.check(fx.check ?? 'default', { ...ctx, self: subject, target: ctx.self, ...params });
    engine.runOutcome(fx.outcomes ?? fx.on, result.outcome, { ...ctx, check: result });
  },

  // ---------------------------------------------------------------- scene changes
  /** `nearby: 4` also pulls in hostile creatures within 4 tiles of the target/party. */
  startCombat(engine, fx, ctx) {
    engine.startCombat({ enemies: fx.enemies, allies: fx.allies, nearby: fx.nearby, onVictory: fx.onVictory, onDefeat: fx.onDefeat, ctx });
  },

  /** Remove an entity from the map (an opened door, a picked-up object). Default: the target. */
  despawn(engine, fx, ctx) {
    const e = fx.entity ? engine.entity(fx.entity) : ctx.target;
    if (e) engine.world.remove(e);
  },

  startDialogue(engine, fx, ctx) {
    engine.dialogue.start(fx.dialogue, { ...ctx, speaker: fx.speaker ? engine.entity(fx.speaker) : ctx.target });
  },

  teleport(engine, fx) {
    engine.world.enter(fx.map ?? engine.world.map.id, fx.x, fx.y);
  },

  setTile(engine, fx, ctx) {
    engine.world.setTile(Number(engine.eval(fx.x ?? 'x', ctx)), Number(engine.eval(fx.y ?? 'y', ctx)), fx.tile);
  },

  joinParty(engine, fx, ctx) {
    engine.addToParty(fx.entity ? engine.entity(fx.entity) : ctx.target);
  },

  spawn(engine, fx) {
    const e = engine.createEntity(fx.template, { id: fx.id });
    if (engine.world.map) engine.world.place(e, fx.x, fx.y);
    return e;
  },
};
