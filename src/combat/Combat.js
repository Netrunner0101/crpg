/**
 * Turn-based combat, driven entirely by the ruleset.
 *
 * ruleset.combat = {
 *   initiative: '1d20 + self.dex_mod',        // expression, rolled per combatant
 *   initiativeMode: 'individual' | 'side',     // 'side' means the whole party acts, then all enemies
 *   turn: { action: 1, bonus: 1, move: 'self.speed' },  // pools refilled each turn
 *   movePool: 'move',                          // which pool pays for movement (null: free movement)
 *   canAct: "!self.hasTag('incapacitated')",   // optional
 *   onTurnStart: [effects], onRoundStart: [effects],
 *   onDefeatedTurn: [effects],                 // runs when a downed combatant's turn comes up (death saves)
 *   afterCombat: [effects],                    // runs for each party member when the fight ends
 *   targetPriority: 'target.hp'                // AI attacks the lowest score first
 * }
 *
 * An action definition (engine.actions) looks like:
 *
 *   { id:'slash', name:'Slash', target:'enemy', range: 1,
 *     cost: { action: 1, mp: 0 },                // turn pools and/or resources
 *     requires: "self.hasItem('sword')",          // optional usability expression
 *     check: { id:'attack', bonus:'self.str_mod + self.prof', dc:'target.ac' },
 *     on: { success:[{type:'damage', amount:'1d8+self.str_mod'}],
 *           critical:[{type:'damage', amount:'2d8+self.str_mod'}] },
 *     effects: [ ...always run... ],
 *     area: { radius: 1 }, ai: { priority: 1 } }
 */
export class Combat {
  constructor(engine, { sides, onVictory, onDefeat, ctx = {} }) {
    this.engine = engine;
    this.rules = engine.ruleset.combat ?? {};
    this.sides = sides; // { party: Entity[], enemy: Entity[] }
    this.onVictory = onVictory;
    this.onDefeat = onDefeat;
    this.ctx = ctx;
    this.round = 0;
    this.order = [];
    this.index = -1;
    this.pools = new Map();
    this.over = false;
    this.winner = null;
  }

  get combatants() {
    return Object.values(this.sides).flat();
  }

  get current() {
    return this.order[this.index] ?? null;
  }

  sideOf(entity) {
    return Object.keys(this.sides).find((s) => this.sides[s].includes(entity));
  }

  isHostile(a, b) {
    return this.sideOf(a) !== this.sideOf(b);
  }

  alive(side) {
    return this.sides[side].filter((e) => !e.isDefeated);
  }

  // ------------------------------------------------------------ flow

  start() {
    const engine = this.engine;
    const rolls = this.combatants.map((e) => ({
      e,
      init: Number(engine.eval(this.rules.initiative ?? '0', { self: e })),
      tie: engine.rng.next(),
    }));
    if (this.rules.initiativeMode === 'side') {
      const first = this.rules.firstSide ?? 'party';
      rolls.sort((a, b) => (this.sideOf(a.e) === first ? 0 : 1) - (this.sideOf(b.e) === first ? 0 : 1) || b.init - a.init || b.tie - a.tie);
    } else {
      rolls.sort((a, b) => b.init - a.init || b.tie - a.tie);
    }
    this.order = rolls.map((r) => r.e);
    this.initiative = Object.fromEntries(rolls.map((r) => [r.e.id, r.init]));
    // everyone starts with full pools so reactions work before their first turn
    for (const e of this.combatants) this.refillPools(e);
    engine.log(`Combat! Order: ${rolls.map((r) => `${r.e.name} (${r.init})`).join(', ')}`, 'combat');
    engine.events.emit('combat:start', { combat: this });
    this.nextTurn();
  }

  nextTurn() {
    if (this.checkEnd()) return;
    for (let guard = 0; guard < this.order.length * 2 + 2; guard++) {
      this.index += 1;
      if (this.index >= this.order.length || this.round === 0) {
        this.index = 0;
        this.round += 1;
        this.engine.events.emit('combat:round', { combat: this, round: this.round });
        this.engine.runEffects(this.rules.onRoundStart, { combat: this });
      }
      const actor = this.current;
      if (actor.isDefeated) {
        // e.g. 5e death saving throws for downed characters
        if (this.rules.onDefeatedTurn) {
          this.engine.runEffects(this.rules.onDefeatedTurn, { self: actor, target: actor, combat: this });
          if (this.checkEnd()) return;
          if (!actor.isDefeated) { this.beginTurn(actor); if (this.over) return; return; }
        }
        continue;
      }
      this.beginTurn(actor);
      if (this.over) return;
      if (actor.isDefeated || !this.canAct(actor)) {
        this.engine.log(`${actor.name} cannot act.`, 'combat');
        this.finishTurn(actor);
        if (this.checkEnd()) return;
        continue;
      }
      return;
    }
  }

  refillPools(actor) {
    const pools = {};
    for (const [k, v] of Object.entries(this.rules.turn ?? { action: 1 })) {
      pools[k] = Number(this.engine.eval(v, { self: actor }));
    }
    this.pools.set(actor.id, pools);
    return pools;
  }

  beginTurn(actor) {
    this.refillPools(actor);
    this.engine.tickConditions(actor, 'turnStart');
    this.engine.runEffects(this.rules.onTurnStart, { self: actor, combat: this });
    this.engine.events.emit('combat:turn', { combat: this, actor });
    this.checkEnd();
  }

  canAct(actor) {
    return this.rules.canAct ? !!this.engine.eval(this.rules.canAct, { self: actor }) : true;
  }

  finishTurn(actor) {
    this.engine.tickConditions(actor, 'turnEnd');
    this.engine.events.emit('combat:turnEnd', { combat: this, actor });
  }

  /** End the current combatant's turn and advance. */
  endTurn() {
    if (this.over) return;
    this.finishTurn(this.current);
    this.nextTurn();
  }

  checkEnd() {
    if (this.over) return true;
    if (this.alive('enemy').length === 0) this.end('party');
    else if (this.alive('party').length === 0) this.end('enemy');
    return this.over;
  }

  end(winner) {
    const engine = this.engine;
    this.over = true;
    this.winner = winner;
    engine.combat = null;
    const ctx = { ...this.ctx, self: engine.leader, combat: this };
    if (winner === 'party') {
      engine.log('Victory!', 'combat');
      for (const foe of this.sides.enemy) {
        if (foe.rewards) engine.runEffects(foe.rewards, { ...ctx, target: foe });
        if (this.engine.ruleset.combat?.removeDefeated !== false) engine.world.remove(foe);
      }
      engine.runEffects(this.onVictory, ctx);
    } else {
      engine.log('Defeat...', 'combat');
      engine.runEffects(this.onDefeat, ctx);
    }
    // ruleset clean-up for each party member (e.g. wake downed characters, clear combat-only conditions)
    for (const m of this.sides.party) engine.runEffects(this.rules.afterCombat, { self: m, target: m, combat: this, winner });
    for (const e of this.combatants) {
      for (const c of [...e.conditions]) if (engine.conditions.get(c.id).endsWithCombat) engine.removeCondition(e, c.id);
    }
    engine.events.emit('combat:end', { combat: this, winner });
  }

  // ------------------------------------------------------------ actions

  pool(actor) {
    if (!this.pools.has(actor.id)) this.pools.set(actor.id, {});
    return this.pools.get(actor.id);
  }

  canAfford(actor, cost = {}) {
    const pools = this.pool(actor);
    for (const [k, v] of Object.entries(cost)) {
      const need = Number(this.engine.eval(v, { self: actor }));
      if (k in pools) { if (pools[k] < need) return false; }
      else if (k in actor.resources) { if (actor.resources[k] < need) return false; }
      else return false;
    }
    return true;
  }

  pay(actor, cost = {}) {
    const pools = this.pool(actor);
    for (const [k, v] of Object.entries(cost)) {
      const need = Number(this.engine.eval(v, { self: actor }));
      if (k in pools) pools[k] -= need;
      else actor.resources[k] -= need;
    }
  }

  /** Actions the actor could use right now, each with `usable` and a `reason` if not. */
  actionsFor(actor) {
    return actor.allActions().map((id) => {
      const def = this.engine.actions.get(id);
      let reason = null;
      if (actor !== this.current) reason = 'not your turn';
      else if (!this.canAfford(actor, def.cost)) reason = 'cannot afford';
      else if (def.requires && !this.engine.eval(def.requires, { self: actor })) reason = 'requirements not met';
      else if (needsTarget(def) && this.targetsFor(actor, def).length === 0) reason = 'no valid target';
      return { id, def, usable: !reason, reason };
    });
  }

  inRange(actor, target, def) {
    const world = this.engine.world;
    if (!actor.position || !target.position || !world.map) return true; // abstract combat: no range
    const range = Number(this.engine.eval(def.range ?? 1, { self: actor, target }));
    if (world.distance(actor.position, target.position) > range) return false;
    if (def.los !== false && range > 1 && !world.lineOfSight(actor.position, target.position)) return false;
    return true;
  }

  targetsFor(actor, def) {
    const kind = def.target ?? 'enemy';
    // targetDefeated: true = only downed targets, 'also' = downed or standing (e.g. healing)
    const pool = this.combatants.filter((e) => (def.targetDefeated === 'also' ? true : def.targetDefeated ? e.isDefeated : !e.isDefeated));
    let list;
    switch (kind) {
      case 'self': return [actor];
      case 'none': return [];
      case 'ally': list = pool.filter((e) => !this.isHostile(actor, e)); break;
      case 'enemy': case 'area': list = pool.filter((e) => this.isHostile(actor, e)); break;
      default: list = pool;
    }
    list = list.filter((e) => this.inRange(actor, e, def));
    if (def.targetIf) list = list.filter((e) => this.engine.eval(def.targetIf, { self: actor, target: e }));
    return list;
  }

  /** Perform an action on the current turn. Returns the resolution result. */
  perform(actor, actionId, target = null) {
    if (this.over) throw new Error('Combat is over');
    if (actor !== this.current) throw new Error(`It is not ${actor.name}'s turn`);
    const def = this.engine.actions.get(actionId);
    if (!actor.allActions().includes(actionId)) throw new Error(`${actor.name} does not know "${actionId}"`);
    if (!this.canAfford(actor, def.cost)) throw new Error(`${actor.name} cannot afford ${def.name ?? actionId}`);
    if (def.requires && !this.engine.eval(def.requires, { self: actor })) throw new Error(`Requirements not met for ${def.name ?? actionId}`);
    if (def.target === 'self') target = actor;
    if (needsTarget(def)) {
      if (!target) throw new Error(`${def.name ?? actionId} needs a target`);
      if (!this.targetsFor(actor, def).includes(target)) throw new Error(`${target.name} is not a valid target`);
    }
    this.pay(actor, def.cost);
    const result = resolveAction(this.engine, actor, def, target, { combat: this });
    this.checkEnd();
    return result;
  }

  /**
   * Act outside your own turn (an opportunity attack, a parry...). Pays from
   * the reactor's pools; `cost` defaults to { reaction: 1 }.
   */
  react(reactor, actionId, target, { cost = { reaction: 1 } } = {}) {
    if (this.over || reactor.isDefeated) return null;
    const def = this.engine.actions.get(actionId);
    if (!this.canAfford(reactor, cost)) return null;
    if (!this.inRange(reactor, target, def)) return null;
    this.pay(reactor, cost);
    this.engine.log(`${reactor.name} reacts!`, 'combat');
    const result = resolveAction(this.engine, reactor, def, target, { combat: this, reaction: true });
    this.checkEnd();
    return result;
  }

  /** Lower is attacked first by the AI; ruleset.combat.targetPriority can redefine it. */
  targetScore(actor, target) {
    if (this.rules.targetPriority) return Number(this.engine.eval(this.rules.targetPriority, { self: actor, target }));
    const res = this.engine.ruleset.damageResource ?? 'hp';
    return target.resources[res] ?? 0;
  }

  /** Use an item during your turn; costs item.useCost (default one action). */
  useItem(actor, itemId, target = actor) {
    if (actor !== this.current) throw new Error(`It is not ${actor.name}'s turn`);
    const def = this.engine.items.get(itemId);
    const cost = def.useCost ?? { action: 1 };
    if (!this.canAfford(actor, cost)) throw new Error(`${actor.name} cannot afford to use ${def.name}`);
    this.pay(actor, cost);
    this.engine.useItem(actor, itemId, target, { combat: this });
    this.checkEnd();
  }

  /** Move the current actor toward (x, y) along a path, paying from the move pool. */
  moveTo(actor, x, y) {
    const world = this.engine.world;
    if (actor !== this.current) throw new Error(`It is not ${actor.name}'s turn`);
    if (!world.map || !actor.position) return 0;
    const path = world.findPath(actor.position, { x, y }, { mover: actor });
    if (!path) return 0;
    return this.followPath(actor, path);
  }

  followPath(actor, path) {
    const world = this.engine.world;
    const poolKey = this.rules.movePool === undefined ? 'move' : this.rules.movePool;
    const pools = this.pool(actor);
    let steps = 0;
    for (const step of path) {
      const cost = world.moveCost(step.x, step.y);
      if (poolKey && (pools[poolKey] ?? 0) < cost) break;
      if (!world.move(actor, step.x - actor.position.x, step.y - actor.position.y)) break;
      if (poolKey) pools[poolKey] -= cost;
      steps++;
      if (this.over || actor.isDefeated) break;
    }
    return steps;
  }

  /** Let the AI play every non-player turn until a player must decide or combat ends. */
  runAI({ maxTurns = 200, includePlayers = false } = {}) {
    let turns = 0;
    while (!this.over && this.current && (includePlayers || this.current.controller !== 'player') && turns++ < maxTurns) {
      const actor = this.current;
      const brain = this.engine.ai.get(actor.ai ?? 'basic');
      brain(this.engine, this, actor);
      if (!this.over && this.current === actor) this.endTurn();
    }
    return this;
  }
}

function needsTarget(def) {
  return !['none', 'self'].includes(def.target ?? 'enemy');
}

/**
 * Resolve an action's check and effects. Works in and out of combat
 * (for example, casting a heal while exploring).
 */
export function resolveAction(engine, actor, def, target, extra = {}) {
  const pre = engine.events.emit('action:before', { actor, action: def, target, cancel: false, ...extra });
  if (pre.cancel) return { cancelled: true };

  let targets = target ? [target] : [];
  if (def.area && target?.position && engine.world.map) {
    const r = Number(engine.eval(def.area.radius ?? 1, { self: actor }));
    const pool = extra.combat ? extra.combat.combatants : engine.world.entitiesOnMap();
    const wantsAllies = def.target === 'ally';
    targets = pool.filter((e) => !e.isDefeated && e.position && engine.world.distance(e.position, target.position) <= r
      && (def.area.friendlyFire || !extra.combat || extra.combat.isHostile(actor, e) !== wantsAllies));
  }

  engine.log(`${actor.name} uses ${def.name ?? def.id}${target && target !== actor ? ` on ${target.name}` : ''}.`, 'action');
  engine.runEffects(def.pre, { ...extra, self: actor, target, action: def }); // costs paid before rolling (e.g. push yourself)
  const results = [];
  if (!targets.length) targets = [null];
  for (const t of targets) {
    const ctx = { ...extra, self: actor, target: t, action: def };
    let check = null;
    if (def.check) {
      const { id = engine.ruleset.defaultCheck ?? 'default', ...rawParams } = def.check;
      const params = {};
      for (const [k, v] of Object.entries(rawParams)) params[k] = engine.evalParam(v, ctx);
      // saving-throw style: the target rolls against the actor
      const roller = def.check.roller === 'target' ? { self: t, target: actor } : { self: actor, target: t };
      check = engine.check(id, { ...ctx, ...roller, ...params });
      const rollText = check.rolls.map((r) => `${r.expr}=${r.total}`).join(', ');
      engine.log(`  ${check.check}: ${check.total} (${rollText}) → ${check.outcome}`, 'roll');
      engine.runOutcome(def.on, check.outcome, { ...ctx, check });
    }
    engine.runEffects(def.effects, { ...ctx, check });
    results.push({ target: t, check });
  }
  engine.events.emit('action:after', { actor, action: def, targets, results, ...extra });
  return { results };
}

/** Built-in AI behaviours. Add your own with engine.ai.define('id', fn). */
export const builtinAI = {
  /** Do nothing; end the turn. */
  passive() {},

  /**
   * Basic aggressive AI: use the highest-priority affordable hostile action on
   * the weakest target in range; otherwise walk toward the nearest foe.
   */
  basic(engine, combat, actor) {
    // drink a potion (or use any item whose `ai.when` says so) first
    for (const stack of actor.inventory) {
      const item = engine.items.get(stack.id);
      if (!item.use || !item.ai?.when || combat.over) continue;
      if (!combat.canAfford(actor, item.useCost ?? { action: 1 })) continue;
      if (item.useIf && !engine.eval(item.useIf, { self: actor, target: actor })) continue;
      if (engine.eval(item.ai.when, { self: actor })) { combat.useItem(actor, stack.id, actor); break; }
    }
    for (let guard = 0; guard < 10 && !combat.over && combat.current === actor; guard++) {
      const options = combat.actionsFor(actor)
        .filter((a) => a.usable && (a.def.ai?.use ?? true) && ['enemy', 'area', 'self', 'ally'].includes(a.def.target ?? 'enemy'))
        .filter((a) => !a.def.ai?.when || engine.eval(a.def.ai.when, { self: actor }))
        .sort((a, b) => (b.def.ai?.priority ?? 0) - (a.def.ai?.priority ?? 0));
      let acted = false;
      for (const opt of options) {
        const targets = combat.targetsFor(actor, opt.def);
        if (!targets.length) continue;
        const target = targets.sort((a, b) => combat.targetScore(actor, a) - combat.targetScore(actor, b))[0];
        combat.perform(actor, opt.id, opt.def.target === 'self' ? actor : target);
        acted = true;
        break;
      }
      if (acted) continue;
      // nothing in range: approach the nearest hostile
      const foes = combat.combatants.filter((e) => !e.isDefeated && combat.isHostile(actor, e) && e.position);
      if (!foes.length || !actor.position || !engine.world.map) return;
      const nearest = foes.sort((a, b) => engine.world.distance(actor.position, a.position) - engine.world.distance(actor.position, b.position))[0];
      const path = engine.world.findPath(actor.position, nearest.position, { mover: actor, adjacent: true });
      if (!path || !path.length || combat.followPath(actor, path) === 0) return;
    }
  },
};
