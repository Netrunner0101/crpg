/**
 * Persuasion points (pp): earned from quests, separate from money (Coin).
 * Spend 1 pp for +2 on one Persuasion or Deceit roll.
 *
 *   effects:  { "type": "pp", "amount": 2 }   earn (negative to lose)
 *             { "type": "spendPP" }           spend 1 now; the next persuasion/deceit roll gets +2
 *   formulas: pp() >= 1                       how many the party has
 *             spentPP()                       used inside the persuasion and deceit checks: the
 *                                             pending bonus (and it is used up)
 *   JS:       engine.eotw.pp.add(1), engine.eotw.pp.spend(), engine.eotw.pp.count()
 */
import { gameState, api } from './state.js';

export const BONUS = 2;

export function plugin() {
  return {
    id: 'eotw.persuasion',
    install(engine) {
      const st = () => {
        const s = gameState(engine);
        s.pp ??= 0;
        s.ppPending ??= 0;
        return s;
      };
      const pp = {
        count: () => st().pp,
        pending: () => st().ppPending,
        add(n) {
          const s = st();
          const before = s.pp;
          s.pp = Math.max(0, s.pp + Number(n));
          if (s.pp > before) engine.log(`+${s.pp - before} persuasion point${s.pp - before > 1 ? 's' : ''} (now ${s.pp}).`, 'pp');
          engine.events.emit('pp:change', { before, after: s.pp });
          return s.pp;
        },
        /** Spend 1 pp: the next Persuasion or Deceit roll gets +2. False if you have none. */
        spend() {
          const s = st();
          if (s.pp < 1) return false;
          s.pp -= 1;
          s.ppPending += BONUS;
          engine.log(`You spend a persuasion point (+${BONUS} to your next Persuasion or Deceit roll).`, 'pp');
          engine.events.emit('pp:change', { before: s.pp + 1, after: s.pp, spent: true });
          return true;
        },
        /** The pending bonus, cleared: called by the persuasion and deceit checks. */
        consume() {
          const s = st();
          const b = s.ppPending;
          s.ppPending = 0;
          return b;
        },
      };
      api(engine).pp = pp;
      engine.effects.define('pp', (eng, fx, ctx) => pp.add(eng.eval(fx.amount ?? 1, ctx)));
      engine.effects.define('spendPP', () => pp.spend());
      engine.functions.pp = () => pp.count();
      engine.functions.spentPP = () => pp.consume();
    },
  };
}
