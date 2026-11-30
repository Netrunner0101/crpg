// All bundled rulesets, by id. Every one is original; copy any of them to make your own,
// or describe your own system as data and build it with buildRuleset (rulesets/custom.js).
import heroic from './heroic.js';
import pool from './pool.js';
import d20 from './d20.js';
import twoD6 from './2d6.js';
import { buildRuleset } from './custom.js';

export const rulesets = { heroic, pool, d20, '2d6': twoD6 };
export { heroic, pool, d20, twoD6 };
export { buildRuleset, normalizeRules, RULE_PRESETS, STYLES, DICE, KEEP, ARMOR_MODES, describeRoll, rulesProblems, simulate, validAttributeId } from './custom.js';

/** Old ids of rulesets that were replaced. */
const ALIASES = { srd5e: 'heroic', fitd: 'pool' };

/**
 * The ruleset for a project, a game module or an id:
 * custom rules travel with the content (`rules`), bundled ones by id.
 */
export function rulesetFor(source, fallback = 'heroic') {
  if (source && typeof source === 'object') {
    if (source.ruleset === 'custom' || source.rules) return buildRuleset(source.rules ?? {});
    source = source.ruleset;
  }
  const id = ALIASES[source] ?? source;
  return rulesets[id] ?? rulesets[fallback];
}
