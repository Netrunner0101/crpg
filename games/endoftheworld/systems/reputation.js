/**
 * Faction reputation: politicians, cinema, influencers, techsoldiers.
 * Each runs from -10 to +10 and is saved with the game.
 *   <= -5 hostile (vendors refuse to trade), >= 5 friendly (discounts, extra quests)
 *
 *   effect:   { "type": "rep", "faction": "cinema", "amount": 2 }
 *   formulas: rep('cinema') >= 5, friendly('politicians'), hostile('influencers')
 *   JS:       engine.eotw.rep.add('cinema', 2), engine.eotw.rep.get('cinema')
 */
import { gameState, api } from './state.js';

export const FACTIONS = ['politicians', 'cinema', 'influencers', 'techsoldiers'];
export const MIN = -10;
export const MAX = 10;
export const HOSTILE = -5;
export const FRIENDLY = 5;

export function plugin() {
  return {
    id: 'eotw.reputation',
    install(engine) {
      const table = () => {
        const s = gameState(engine);
        s.rep ??= {};
        for (const f of FACTIONS) s.rep[f] ??= 0;
        return s.rep;
      };
      const check = (faction) => {
        if (!FACTIONS.includes(faction)) throw new Error(`Unknown faction "${faction}" (try: ${FACTIONS.join(', ')})`);
      };
      const rep = {
        factions: FACTIONS,
        get(faction) { check(faction); return table()[faction]; },
        standing(faction) {
          const v = rep.get(faction);
          return v <= HOSTILE ? 'hostile' : v >= FRIENDLY ? 'friendly' : 'neutral';
        },
        add(faction, n) {
          check(faction);
          const t = table();
          const before = t[faction];
          t[faction] = Math.max(MIN, Math.min(MAX, before + Number(n)));
          if (t[faction] !== before) {
            const sign = t[faction] > before ? '+' : '';
            engine.log(`Reputation with ${faction}: ${sign}${t[faction] - before} (now ${t[faction]}, ${rep.standing(faction)}).`, 'rep');
            engine.events.emit('rep:change', { faction, before, after: t[faction], standing: rep.standing(faction) });
          }
          return t[faction];
        },
        all() { return { ...table() }; },
      };
      api(engine).rep = rep;

      engine.effects.define('rep', (eng, fx, ctx) => rep.add(fx.faction, eng.eval(fx.amount ?? 1, ctx)));
      engine.functions.rep = (faction) => rep.get(faction);
      engine.functions.friendly = (faction) => rep.standing(faction) === 'friendly';
      engine.functions.hostile = (faction) => rep.standing(faction) === 'hostile';
    },
  };
}
