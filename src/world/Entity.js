import { evaluate } from '../core/Expression.js';

let nextId = 1;

/**
 * An Entity is anything with stats: a player character, a monster, an NPC,
 * or even a trap or a door.
 *
 * The engine imposes no stats of its own. Attributes, derived values and
 * resources all come from the active ruleset, and an entity simply answers
 * the question "what is X?" (see `resolveVar`). Expressions can therefore
 * say `self.str_mod` or `target.ac` without the engine knowing what those mean.
 */
export class Entity {
  /**
   * @param {import('../core/Engine.js').Engine} engine
   * @param {object} data  merged template data (see Engine.createEntity)
   */
  constructor(engine, data = {}) {
    this.engine = engine;
    this.id = data.id ?? `e${nextId++}`;
    this.template = data.template ?? null;
    this.name = data.name ?? this.id;
    this.level = data.level ?? 1;
    this.xp = data.xp ?? 0;
    this.tags = new Set(data.tags ?? []);
    this.faction = data.faction ?? 'neutral';
    this.controller = data.controller ?? 'ai'; // 'player' | 'ai'
    this.ai = data.ai ?? engine.ruleset.defaultAI ?? 'basic';
    this.sprite = data.sprite ?? null;
    this.glyph = data.glyph ?? '?';
    this.color = data.color ?? null;
    this.look = data.look ?? null; // optional appearance (see src/render/look.js)
    this.model = data.model ?? null; // optional 3D-shape model for objects (see src/render/model.js)
    this.dialogue = data.dialogue ?? null;
    this.interact = data.interact ?? null; // effects run when the party interacts / bumps
    this.aggro = data.aggro ?? 0; // enemies: notice the party within this many tiles (0 = never)
    this.rewards = data.rewards ?? null; // effects run when this entity is defeated
    this.position = data.position ?? null; // {map, x, y}
    this.meta = { ...(data.meta ?? {}) }; // free-form designer data

    const rules = engine.ruleset;
    // Attributes: ruleset defaults, overridden by the template's values.
    this.attributes = {};
    for (const [key, def] of Object.entries(rules.attributes ?? {})) {
      this.attributes[key] = def.default ?? 0;
    }
    Object.assign(this.attributes, data.attributes ?? {});

    this.actions = [...new Set([...(rules.defaultActions ?? []), ...(data.actions ?? [])])];
    this.inventory = [];
    this.equipment = {};
    this.conditions = []; // [{id, remaining, stacks, source}]
    this.resources = {};

    for (const it of data.items ?? []) {
      if (typeof it === 'string') this.addItem(it, 1);
      else this.addItem(it.id, it.qty ?? 1);
    }
    for (const [slot, itemId] of Object.entries(data.equipment ?? {})) {
      if (!itemId) continue; // a template can clear an inherited slot with null
      if (!this.hasItem(itemId)) this.addItem(itemId, 1);
      this.equip(itemId, slot, { silent: true });
    }

    // Resources start at max unless the ruleset (`start`) or template says otherwise.
    for (const [key, def] of Object.entries(rules.resources ?? {})) {
      if (data.resources?.[key] !== undefined) this.resources[key] = data.resources[key];
      else if (def.start !== undefined) this.resources[key] = Number(evaluate(def.start, this.scope, { rng: this.engine.rng }));
      else this.resources[key] = this.resourceMax(key);
    }
  }

  // ------------------------------------------------------------ stat lookup

  /** Scope used when evaluating this entity's own formulas. */
  get scope() {
    return this.engine.scope({ self: this, resolveVar: (n) => this.resolveVar(n) });
  }

  /**
   * Sum of all modifiers that currently apply to `stat` from equipped items,
   * active conditions and any extra sources a plugin attaches via the
   * "entity:modifiers" event.
   */
  modifierTotal(stat) {
    let total = 0;
    for (const src of this.modifierSources()) {
      const m = src.modifiers?.[stat];
      if (m === undefined) continue;
      const v = evaluate(m, this.engine.scope({ self: this, stacks: src.stacks ?? 1 }), { rng: this.engine.rng });
      total += Number(v) * (src.stacks ?? 1);
    }
    const payload = this.engine.events.emit('entity:modifier', { entity: this, stat, total });
    return payload.total;
  }

  modifierSources() {
    const out = [];
    const items = this.engine.items;
    for (const itemId of Object.values(this.equipment)) {
      const def = items.tryGet(itemId);
      if (def) out.push(def);
    }
    for (const c of this.conditions) {
      const def = this.engine.conditions.tryGet(c.id);
      if (def) out.push({ modifiers: def.modifiers, stacks: c.stacks });
    }
    return out;
  }

  /** Current value of an attribute or derived stat, including modifiers. */
  stat(name) {
    const rules = this.engine.ruleset;
    if (name in this.attributes) return this.attributes[name] + this.modifierTotal(name);
    const formula = rules.derived?.[name];
    if (formula !== undefined) {
      if (this._computing?.has(name)) throw new Error(`Circular derived stat "${name}"`);
      (this._computing ??= new Set()).add(name);
      try {
        return Number(evaluate(formula, this.scope, { rng: this.engine.rng })) + this.modifierTotal(name);
      } finally {
        this._computing.delete(name);
      }
    }
    return undefined;
  }

  resourceMax(key) {
    const rules = this.engine.ruleset;
    const def = rules.resources?.[key];
    if (!def) return undefined;
    let max = Math.max(0, Math.floor(Number(evaluate(def.max, this.scope, { rng: this.engine.rng }))));
    // difficulty: enemies get more or fewer hit points
    if (key === rules.damageResource && !this.engine.isPlayerSide(this) && def.scaleWithDifficulty !== false) {
      max = Math.max(1, Math.round(max * this.engine.difficulty.enemyHp));
    }
    return max;
  }

  /**
   * The variable protocol used by expressions. Resolution order:
   *   resource ("hp"), resource max ("hp_max"), attribute, derived stat,
   *   then plain fields and helper methods.
   */
  resolveVar(name) {
    if (name in this.resources) return this.resources[name];
    const rules = this.engine.ruleset;
    if (name.endsWith('_max') && !(name in this.attributes) && rules.derived?.[name] === undefined) {
      const key = name.slice(0, -4);
      if (key in this.resources) return this.resourceMax(key);
    }
    const s = this.stat(name);
    if (s !== undefined) return s;
    // plain data fields (level, xp, name, faction...) so formulas can say `level`
    if (name !== 'engine' && Object.hasOwn(this, name) && typeof this[name] !== 'function') return this[name];
    return undefined; // fall through to normal properties & methods
  }

  // ------------------------------------------------------------ tags & conditions

  hasTag(tag) {
    if (this.tags.has(tag)) return true;
    for (const c of this.conditions) {
      if (this.engine.conditions.tryGet(c.id)?.tags?.includes(tag)) return true;
    }
    for (const itemId of Object.values(this.equipment)) {
      if (this.engine.items.tryGet(itemId)?.grantsTags?.includes(tag)) return true;
    }
    return false;
  }

  hasCondition(id) {
    return this.conditions.some((c) => c.id === id);
  }

  get isDefeated() {
    const expr = this.engine.ruleset.defeated ?? 'self.hp <= 0';
    return !!evaluate(expr, this.engine.scope({ self: this }), { rng: this.engine.rng });
  }

  // ------------------------------------------------------------ inventory

  addItem(itemId, qty = 1) {
    const def = this.engine.items.get(itemId);
    const stack = def.stackable !== false && this.inventory.find((s) => s.id === itemId);
    if (stack) stack.qty += qty;
    else if (def.stackable === false) for (let i = 0; i < qty; i++) this.inventory.push({ id: itemId, qty: 1 });
    else this.inventory.push({ id: itemId, qty });
    this.engine.events.emit('inventory:change', { entity: this, item: itemId, qty });
  }

  removeItem(itemId, qty = 1) {
    let left = qty;
    for (let i = this.inventory.length - 1; i >= 0 && left > 0; i--) {
      const s = this.inventory[i];
      if (s.id !== itemId) continue;
      const take = Math.min(s.qty, left);
      s.qty -= take;
      left -= take;
      if (s.qty <= 0) this.inventory.splice(i, 1);
    }
    if (this.count(itemId) === 0) {
      for (const [slot, id] of Object.entries(this.equipment)) if (id === itemId) delete this.equipment[slot];
    }
    if (left < qty) this.engine.events.emit('inventory:change', { entity: this, item: itemId, qty: left - qty });
    return qty - left;
  }

  count(itemId) {
    return this.inventory.filter((s) => s.id === itemId).reduce((n, s) => n + s.qty, 0);
  }

  hasItem(itemId, qty = 1) {
    return this.count(itemId) >= qty;
  }

  equip(itemId, slot, { silent = false } = {}) {
    const def = this.engine.items.get(itemId);
    slot ??= def.slot;
    if (!slot) throw new Error(`Item "${itemId}" has no slot`);
    const slots = this.engine.ruleset.slots;
    if (slots && !slots.includes(slot)) throw new Error(`Ruleset has no equipment slot "${slot}"`);
    if (!this.hasItem(itemId)) throw new Error(`${this.name} does not carry "${itemId}"`);
    this.equipment[slot] = itemId;
    if (!silent) this.engine.events.emit('entity:equip', { entity: this, item: def, slot });
  }

  unequip(slot) {
    const id = this.equipment[slot];
    delete this.equipment[slot];
    if (id) this.engine.events.emit('entity:unequip', { entity: this, item: this.engine.items.get(id), slot });
  }

  /** Definition of the item in `slot` (or undefined), e.g. self.equipped('weapon').damage */
  equipped(slot) {
    const id = this.equipment[slot];
    return id ? this.engine.items.get(id) : undefined;
  }

  /** Every action this entity can use: innate ones plus those granted by gear. */
  allActions() {
    const set = new Set(this.actions);
    for (const itemId of Object.values(this.equipment)) {
      for (const a of this.engine.items.tryGet(itemId)?.actions ?? []) set.add(a);
    }
    return [...set];
  }

  // ------------------------------------------------------------ serialization

  toJSON() {
    return {
      id: this.id,
      template: this.template,
      name: this.name,
      level: this.level,
      xp: this.xp,
      tags: [...this.tags],
      faction: this.faction,
      controller: this.controller,
      ai: this.ai,
      glyph: this.glyph,
      color: this.color,
      sprite: this.sprite,
      look: this.look,
      model: this.model,
      dialogue: this.dialogue,
      interact: this.interact,
      aggro: this.aggro,
      rewards: this.rewards,
      position: this.position,
      meta: this.meta,
      attributes: this.attributes,
      actions: this.actions,
      inventory: this.inventory,
      equipment: this.equipment,
      conditions: this.conditions,
      resources: this.resources,
    };
  }

  static fromJSON(engine, data) {
    const e = new Entity(engine, { ...data, items: [], equipment: {}, resources: data.resources });
    e.inventory = data.inventory.map((s) => ({ ...s }));
    e.equipment = { ...data.equipment };
    e.conditions = data.conditions.map((c) => ({ ...c }));
    e.actions = [...data.actions];
    return e;
  }
}
