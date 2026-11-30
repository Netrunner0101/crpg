/**
 * Travel between locations by bus: a simple menu, no random encounters.
 * Destinations come from content/travel.json; each has an `unlock` expression.
 * Every bus stop opens the `bus_stop` dialogue, generated from the same list.
 *
 *   effect:   { "type": "travel", "to": "podium" }
 *   formulas: here()               the current map id
 *             clues()              how many scientist clue items the party carries
 *             dead('rex'), alive('rex'), survivors(), survivorNames()   for the epilogue
 *   JS:       engine.eotw.travel.destinations() → [{ id, name, unlocked, here }], .go(id)
 */
import { api } from './state.js';

export function plugin(data) {
  const list = data['travel.json']?.destinations ?? [];
  return {
    id: 'eotw.travel',
    install(engine) {
      const here = () => engine.world.map?.id ?? null;
      const travel = {
        destinations() {
          return list.map((d) => ({ id: d.id, name: d.name, unlocked: !!engine.eval(d.unlock ?? 'true', { self: engine.leader }), here: here() === d.map, locked: d.locked ?? null }));
        },
        canGo(id) {
          const d = travel.destinations().find((x) => x.id === id);
          return !!d && d.unlocked && !d.here && !engine.combat && !engine.dialogue.active;
        },
        go(id) {
          const d = list.find((x) => x.id === id);
          if (!d) throw new Error(`No destination "${id}"`);
          if (!engine.eval(d.unlock ?? 'true', { self: engine.leader })) return false;
          if (engine.combat) return false;
          if (engine.dialogue.active) engine.dialogue.end();
          engine.log(`You take the bus to ${d.name}.`, 'travel');
          engine.world.enter(d.map, d.x, d.y);
          engine.events.emit('travel:go', { to: id });
          return true;
        },
      };
      api(engine).travel = travel;
      engine.effects.define('travel', (eng, fx) => {
        // the dialogue that asked for the trip closes first, then the bus leaves
        const go = () => travel.go(fx.to);
        if (eng.dialogue.active) eng.events.once('dialogue:end', go);
        else go();
      });

      const ent = (id) => engine.entities.get(id);
      const companions = () => engine.party.slice(1);
      engine.functions.here = here;
      engine.functions.clues = () => {
        const ids = new Set();
        for (const p of engine.party) for (const s of p.inventory) if (engine.items.tryGet(s.id)?.clue) ids.add(s.id);
        return ids.size;
      };
      engine.functions.dead = (id) => !!ent(id)?.hasTag('dead');
      engine.functions.alive = (id) => !!ent(id) && !ent(id).hasTag('dead');
      engine.functions.survivors = () => companions().filter((m) => !m.hasTag('dead')).length;
      engine.functions.survivorNames = () => {
        const names = companions().filter((m) => !m.hasTag('dead')).map((m) => m.name);
        return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? 'nobody';
      };
    },
  };
}
