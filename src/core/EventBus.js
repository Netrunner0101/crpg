/**
 * Tiny synchronous publish/subscribe bus.
 *
 * Every interesting thing the engine does is announced here
 * ("combat:start", "effect:damage", "dialogue:line", ...), so a game can
 * react to anything without touching engine code. Handlers may mutate the
 * payload to influence the outcome. For example, a "before" event handler can set
 * `payload.cancel = true` or change `payload.amount`.
 */
export class EventBus {
  constructor() {
    /** @type {Map<string, Array<{fn: Function, priority: number}>>} */
    this.handlers = new Map();
  }

  /**
   * Subscribe to an event. `"*"` receives every event as (name, payload).
   * Higher priority runs first. Returns an unsubscribe function.
   */
  on(name, fn, { priority = 0 } = {}) {
    if (!this.handlers.has(name)) this.handlers.set(name, []);
    const list = this.handlers.get(name);
    list.push({ fn, priority });
    list.sort((a, b) => b.priority - a.priority);
    return () => this.off(name, fn);
  }

  once(name, fn, opts) {
    const off = this.on(name, (...args) => {
      off();
      return fn(...args);
    }, opts);
    return off;
  }

  off(name, fn) {
    const list = this.handlers.get(name);
    if (!list) return;
    const i = list.findIndex((h) => h.fn === fn);
    if (i >= 0) list.splice(i, 1);
  }

  /** Emit an event. Returns the (possibly mutated) payload. */
  emit(name, payload = {}) {
    for (const h of [...(this.handlers.get(name) ?? [])]) h.fn(payload, name);
    for (const h of [...(this.handlers.get('*') ?? [])]) h.fn(payload, name);
    return payload;
  }
}
