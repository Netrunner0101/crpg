/**
 * A named collection of definitions (effects, items, conditions, ...).
 *
 * This is how the engine stays open to customization: nothing is hard-coded,
 * and everything is looked up by id from a registry that games and plugins
 * can add to or override.
 */
export class Registry {
  constructor(kind) {
    this.kind = kind;
    this.items = new Map();
  }

  /** Register (or override) a definition. Returns the definition. */
  define(id, def) {
    if (typeof id === 'object' && id !== null) {
      def = id;
      id = def.id;
    }
    if (!id) throw new Error(`${this.kind}: definition needs an id`);
    this.items.set(id, def);
    return def;
  }

  /** Register many definitions from an object map or an array of {id}. */
  defineAll(defs) {
    if (Array.isArray(defs)) defs.forEach((d) => this.define(d));
    else for (const [id, d] of Object.entries(defs ?? {})) this.define(id, { id, ...d });
    return this;
  }

  has(id) {
    return this.items.has(id);
  }

  get(id) {
    const def = this.items.get(id);
    if (!def) throw new Error(`Unknown ${this.kind}: "${id}"`);
    return def;
  }

  tryGet(id) {
    return this.items.get(id);
  }

  all() {
    return [...this.items.values()];
  }

  ids() {
    return [...this.items.keys()];
  }
}
