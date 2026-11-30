/**
 * Recruitment: up to 8 party members; the first 4 are active (they walk the
 * map and fight), the rest wait in reserve and skip combat.
 *
 * Companions join with the ordinary { "type": "joinParty" } effect; when the
 * party is full the effect is refused (event party:full). Newcomers go to the
 * reserve when 4 are already active. The hero is always active.
 *
 *   formulas: partySize(), activeCount()
 *   JS:       engine.eotw.party.active(), .reserve(), .activate(id), .bench(id), .swap(a, b)
 */
import { api } from './state.js';

export const MAX_PARTY = 8;
export const MAX_ACTIVE = 4;

export function plugin() {
  return {
    id: 'eotw.recruitment',
    install(engine) {
      const ids = () => engine.state.party;
      const ent = (x) => (typeof x === 'string' ? engine.entity(x) : x);
      const party = {
        max: MAX_PARTY,
        maxActive: MAX_ACTIVE,
        active: () => engine.party.slice(0, MAX_ACTIVE),
        reserve: () => engine.party.slice(MAX_ACTIVE),
        isActive: (e) => ids().indexOf(ent(e).id) > -1 && ids().indexOf(ent(e).id) < MAX_ACTIVE,
        /** Move a reserve member into the active group, benching the last active companion if needed. */
        activate(who) {
          const e = ent(who);
          const list = ids();
          const i = list.indexOf(e.id);
          if (i < 0) throw new Error(`${e.name} is not in the party`);
          if (i < MAX_ACTIVE) return true;
          // take the last active slot; whoever had it moves to the front of the reserve
          list.splice(i, 1);
          list.splice(MAX_ACTIVE - 1, 0, e.id);
          sync();
          engine.events.emit('party:change', { activated: e });
          return true;
        },
        /** Send a companion to the reserve (the hero cannot be benched). */
        bench(who) {
          const e = ent(who);
          const list = ids();
          const i = list.indexOf(e.id);
          if (i <= 0) return false;
          list.splice(i, 1);
          list.push(e.id);
          sync();
          engine.events.emit('party:change', { benched: e });
          return true;
        },
        /** Swap an active member with a reserve member. */
        swap(a, b) {
          const list = ids();
          const i = list.indexOf(ent(a).id);
          const j = list.indexOf(ent(b).id);
          if (i <= 0 || j <= 0) return false;
          [list[i], list[j]] = [list[j], list[i]];
          sync();
          engine.events.emit('party:change', {});
          return true;
        },
      };
      api(engine).party = party;
      engine.functions.partySize = () => ids().length;
      engine.functions.activeCount = () => party.active().length;

      /** Reserves are off the map; active members are on it, near the leader. */
      function sync() {
        if (!engine.world.map) return;
        const lead = engine.party[0];
        for (const m of party.reserve()) if (m.position) engine.world.remove(m);
        for (const m of party.active()) {
          if (m.position || !lead?.position || m === lead) continue;
          const spot = engine.world.freeSpotNear(lead.position, 3, m);
          if (spot) engine.world.place(m, spot.x, spot.y);
        }
      }

      // full party: refuse joinParty
      engine.events.on('effect:joinParty', (p) => {
        const who = p.effect.entity ? engine.entities.get(p.effect.entity) : p.ctx.target;
        if (who && !ids().includes(who.id) && ids().length >= MAX_PARTY) {
          p.cancel = true;
          engine.log(`The party is full (${MAX_PARTY}). ${who.name} will wait.`, 'party');
          engine.events.emit('party:full', { entity: who });
        }
      });
      // newcomers past the 4th wait in reserve
      engine.events.on('party:join', () => sync());
      engine.events.on('map:enter', () => sync());
      // reserves sit out the fight
      engine.events.on('combat:start', ({ combat }) => {
        const out = new Set(party.reserve());
        if (!out.size) return;
        combat.sides.party = combat.sides.party.filter((e) => !out.has(e));
        combat.order = combat.order.filter((e) => !out.has(e));
      }, { priority: 100 });
      // the dead go to the back of the line, and a reserve steps up
      engine.events.on('combat:end', () => {
        const dead = engine.party.filter((m, i) => i > 0 && m.hasTag('dead') && i < MAX_ACTIVE);
        for (const d of dead) party.bench(d);
      });
    },
  };
}
