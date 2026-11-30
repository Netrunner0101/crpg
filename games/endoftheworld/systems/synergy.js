/**
 * Party synergy (Fire Emblem-style).
 *
 * Every companion template carries meta.synergyTags (two tags) and
 * meta.supportPartner (another companion's id).
 *   - Partners: party members who share a synergy tag. Standing next to one
 *     gives +1 to hit (attacks and powers).
 *   - Bonded pairs: a companion and their support partner. Next to each other
 *     they also attack with edge.
 *   - Support ranks C, B, A rise as a bonded pair wins fights together; rank A
 *     unlocks the Combo Strike action. Ranks are saved.
 *
 *   formulas: supportRank(a, b) → 'C' | 'B' | 'A' | null, comboReady(self)
 *   JS:       engine.eotw.synergy.rank('dex', 'rex'), .pairs(), .addSupport(a, b, n)
 */
import { gameState, api } from './state.js';

/** Shared fights a bonded pair needs for each rank. */
export const RANKS = [['A', 6], ['B', 3], ['C', 1]];
export const HIT_BONUS = 1;

export function plugin() {
  return {
    id: 'eotw.synergy',
    install(engine) {
      const st = () => (gameState(engine).support ??= {});
      const key = (a, b) => [a, b].sort().join('+');
      const tagsOf = (e) => e?.meta?.synergyTags ?? [];
      const partnerOf = (e) => e?.meta?.supportPartner ?? null;
      // pairs are keyed by template id (a companion's template id is also its entity id)
      const id = (x) => (typeof x === 'string' ? x : x?.template ?? x?.id);
      const adjacent = (a, b) => a.position && b.position && a.position.map === b.position.map
        && engine.world.map && engine.world.distance(a.position, b.position) <= 1;
      const standing = (e) => !e.isDefeated && !e.hasTag('dead');
      const bonded = (a, b) => partnerOf(a) === id(b) || partnerOf(b) === id(a);

      const synergy = {
        points: (a, b) => st()[key(id(a), id(b))] ?? 0,
        rank(a, b) {
          const p = synergy.points(a, b);
          return RANKS.find(([, need]) => p >= need)?.[0] ?? null;
        },
        addSupport(a, b, n = 1) {
          const k = key(id(a), id(b));
          const before = synergy.rank(a, b);
          st()[k] = (st()[k] ?? 0) + n;
          const after = synergy.rank(a, b);
          if (after && after !== before) {
            const name = (x) => (typeof x === 'string' ? engine.party.find((m) => id(m) === x)?.name ?? x : x.name);
            engine.log(`Support rank ${after}: ${name(a)} & ${name(b)}${after === 'A' ? ' (Combo Strike unlocked!)' : ''}.`, 'support');
            engine.events.emit('support:rank', { a: id(a), b: id(b), rank: after });
          }
          return after;
        },
        /** Bonded pairs currently in the party: [[a, b], ...]. */
        pairs() {
          const out = [];
          const seen = new Set();
          for (const m of engine.party) {
            const p = partnerOf(m);
            const other = p && engine.party.find((x) => id(x) === p);
            if (!other || seen.has(key(id(m), id(other)))) continue;
            seen.add(key(id(m), id(other)));
            out.push([m, other]);
          }
          return out;
        },
        /** Allies next to `e` who share a synergy tag with it. */
        partnersNear(e) {
          const mine = tagsOf(e);
          if (!mine.length || !engine.combat) return [];
          return engine.combat.combatants.filter((o) => o !== e && standing(o) && !engine.combat.isHostile(e, o)
            && adjacent(e, o) && tagsOf(o).some((t) => mine.includes(t)));
        },
        bondedNear(e) {
          return synergy.partnersNear(e).find((o) => bonded(e, o)) ?? null;
        },
        comboReady(e) {
          const other = synergy.bondedNear(e);
          return !!other && synergy.rank(e, other) === 'A' && !e.hasCondition('combo_used');
        },
      };
      api(engine).synergy = synergy;
      engine.functions.supportRank = (a, b) => synergy.rank(a, b);
      engine.functions.comboReady = (self) => synergy.comboReady(self);

      // +1 to hit next to a partner
      engine.events.on('entity:modifier', (p) => {
        if ((p.stat === 'atk_bonus' || p.stat === 'power_attack') && engine.combat && synergy.partnersNear(p.entity).length) p.total += HIT_BONUS;
      });
      // edge for bonded pairs: attack with the edge_attacks tag for this one action
      const lent = new WeakSet();
      engine.events.on('action:before', (p) => {
        if (!engine.combat || p.action.check?.id !== 'attack' || p.actor.tags.has('edge_attacks')) return;
        if (synergy.bondedNear(p.actor)) { p.actor.tags.add('edge_attacks'); lent.add(p.actor); }
      });
      engine.events.on('action:after', (p) => {
        if (lent.has(p.actor)) { p.actor.tags.delete('edge_attacks'); lent.delete(p.actor); }
      });
      // support grows when a bonded pair wins a fight together
      engine.events.on('combat:end', ({ combat, winner }) => {
        if (winner !== 'party') return;
        const fought = combat.sides.party.filter((m) => !m.hasTag('dead'));
        for (const [a, b] of synergy.pairs()) if (fought.includes(a) && fought.includes(b)) synergy.addSupport(a, b, 1);
      });
    },
  };
}
