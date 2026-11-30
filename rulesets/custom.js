/**
 * Build your own rules system from a simple description: no code needed.
 * This is what the Creator's Rules Studio edits.
 *
 *   import { buildRuleset, RULE_PRESETS } from './rulesets/custom.js';
 *   const rules = { ...RULE_PRESETS.d100_under.rules, name: 'Grim Percentile' };
 *   const ruleset = buildRuleset(rules);     // → new Engine({ ruleset })
 *
 * A description ("rules spec") is plain JSON, so it is saved inside the
 * project and inside exported games (module.rules).
 *
 * Dice styles:
 *   over     roll + bonus, meet or beat a target number      (d20 + 3 ≥ 12)
 *   under    roll equal to or under your skill − difficulty    (d100 ≤ 45)
 *   pool     roll one die per point of skill, count the hits    (4d10, each 7+ is a hit)
 *   highest  roll one die per point of skill, keep the highest  (6 = strong, 4-5 = partial)
 *   bands    roll + bonus: strong hit, partial hit or miss      (2d6 + 1: 10+ / 7-9 / 6-)
 *
 * Any die works: d4, d6, d8, d10, d12, d20, d100. `count` and `keep` make
 * 3d6, 2d20 keep highest, and so on.
 *
 * Formulas (hp, defense, damageBonus, speed, initiative) are expressions over
 * the attribute ids and `level`, e.g. "10 + vigor * 2 + (level - 1) * 3".
 */

export const DICE = [4, 6, 8, 10, 12, 20, 100];

export const STYLES = {
  over: 'Roll + bonus, meet or beat a target number',
  under: 'Roll equal to or under your skill',
  pool: 'Roll a pool of dice, count the hits',
  highest: 'Roll a pool of dice, keep the highest',
  bands: 'Roll + bonus: strong hit, partial hit or miss',
};

export const KEEP = { sum: 'Add them up', highest: 'Keep the highest', lowest: 'Keep the lowest' };
export const ARMOR_MODES = { defense: 'Armor makes you harder to hit', soak: 'Armor reduces damage' };

const ATTR6 = (d) => [
  { id: 'might', label: 'Might', default: d }, { id: 'agility', label: 'Agility', default: d },
  { id: 'vigor', label: 'Vigor', default: d }, { id: 'wits', label: 'Wits', default: d },
  { id: 'will', label: 'Will', default: d }, { id: 'charm', label: 'Charm', default: d },
];

/** Everything a spec can hold, with the values used when a field is missing. */
export const DEFAULT_RULES = {
  name: 'My Rules',
  style: 'over', count: 1, die: 20, keep: 'sum',
  crit: 20, fumble: 1,          // over/bands: natural ≥ crit; under: natural ≤ crit; pool: extra hits; 0 = none
  hitOn: 5,                     // pool: a die showing this or more is a hit
  strong: 10, partial: 7,       // bands/highest: thresholds
  dc: 12,                       // the usual difficulty of a check (over: target; under: penalty; pool: hits needed)
  attributes: ATTR6(0),
  attack: 'might', ranged: 'agility', social: 'charm', save: 'agility',
  hp: '8 + vigor * 2 + (level - 1) * 4',
  defense: '10 + agility',
  damageBonus: 'might',
  speed: '6',
  initiative: '1d20 + agility',
  armor: 'defense',
  guardBonus: 2,                // the Guard action adds this to defense (or needed hits / penalty) for a round
  resources: [],                // extra pools: [{ id: 'mana', label: 'Mana', max: 'wits * 2 + level' }]
  actions: 1, quick: 0,         // actions and quick actions per turn
  xpPerLevel: 300,
  weapons: { light: '1d4', medium: '1d6', heavy: '1d10', ranged: '1d6' },
  guard: { light: 1, medium: 2, heavy: 3, shield: 1 },
  enemy: { attrStep: 1, defenseStep: 1 },
  classes: [
    { id: 'fighter_type', label: 'Fighter', attributes: { might: 2, vigor: 2, agility: 1 }, weapon: 'sword', armor: 'medium_armor' },
    { id: 'sneak_type', label: 'Sneak', attributes: { agility: 2, wits: 1, charm: 1 }, weapon: 'dagger', armor: 'light_armor' },
    { id: 'thinker_type', label: 'Thinker', attributes: { wits: 2, will: 2, charm: 1 }, weapon: 'staff' },
    { id: 'civilian', label: 'Civilian (no class)', attributes: {} },
  ],
  currency: 'gold',
};

/** Ready-made starting points for the Rules Studio. Each can be changed freely. */
export const RULE_PRESETS = {
  d20_over: { label: 'd20 + bonus vs target', rules: { name: 'd20 Adventure' } },
  d100_under: {
    label: 'd100 roll-under (percentile)',
    rules: {
      name: 'Percentile', style: 'under', count: 1, die: 100, crit: 5, fumble: 96, dc: 0,
      attributes: [
        { id: 'melee', label: 'Melee', default: 40 }, { id: 'shooting', label: 'Shooting', default: 35 },
        { id: 'agility', label: 'Agility', default: 40 }, { id: 'toughness', label: 'Toughness', default: 40 },
        { id: 'wits', label: 'Wits', default: 40 }, { id: 'charm', label: 'Charm', default: 35 },
      ],
      attack: 'melee', ranged: 'shooting', social: 'charm', save: 'agility',
      hp: '8 + floor(toughness / 10) + (level - 1) * 2', defense: 'floor(agility / 10) * 2', damageBonus: 'floor(melee / 25)',
      initiative: '1d10 + floor(agility / 10)', guardBonus: 20,
      weapons: { light: '1d4', medium: '1d8', heavy: '1d10', ranged: '1d8' },
      enemy: { attrStep: 10, defenseStep: 5 },
      classes: [
        { id: 'soldier', label: 'Soldier', attributes: { melee: 55, shooting: 50, toughness: 50 }, weapon: 'sword', armor: 'medium_armor' },
        { id: 'scout', label: 'Scout', attributes: { shooting: 55, agility: 55, wits: 45 }, weapon: 'bow', armor: 'light_armor' },
        { id: 'scholar', label: 'Scholar', attributes: { wits: 60, charm: 50 }, weapon: 'dagger' },
        { id: 'civilian', label: 'Civilian (no class)', attributes: {} },
      ],
    },
  },
  three_d6_under: {
    label: '3d6 roll-under',
    rules: {
      name: 'Three Dice', style: 'under', count: 3, die: 6, crit: 4, fumble: 17, dc: 0,
      attributes: [
        { id: 'strength', label: 'Strength', default: 10 }, { id: 'dexterity', label: 'Dexterity', default: 10 },
        { id: 'health', label: 'Health', default: 10 }, { id: 'smarts', label: 'Smarts', default: 10 },
      ],
      attack: 'dexterity', ranged: 'dexterity', social: 'smarts', save: 'health',
      hp: 'strength + (level - 1) * 2', defense: 'floor((dexterity - 10) / 2)', damageBonus: 'floor((strength - 10) / 3)',
      initiative: '1d6 + floor(dexterity / 2)', guardBonus: 2,
      enemy: { attrStep: 1, defenseStep: 1 },
      classes: [
        { id: 'brute', label: 'Brute', attributes: { strength: 13, health: 12, dexterity: 11 }, weapon: 'axe', armor: 'medium_armor' },
        { id: 'duelist', label: 'Duelist', attributes: { dexterity: 13, smarts: 11 }, weapon: 'sword', armor: 'light_armor' },
        { id: 'civilian', label: 'Civilian (no class)', attributes: {} },
      ],
    },
  },
  d6_pool: {
    label: 'd6 pool, count 5s and 6s',
    rules: {
      name: 'Hit Pool', style: 'pool', die: 6, hitOn: 5, crit: 2, fumble: 0, dc: 1,
      attributes: [
        { id: 'body', label: 'Body', default: 2 }, { id: 'reflex', label: 'Reflex', default: 2 },
        { id: 'mind', label: 'Mind', default: 2 }, { id: 'presence', label: 'Presence', default: 2 },
      ],
      attack: 'body', ranged: 'reflex', social: 'presence', save: 'reflex',
      hp: '6 + body * 2 + (level - 1) * 2', defense: '1', damageBonus: '0', armor: 'soak',
      initiative: '1d6 + reflex', guardBonus: 1,
      weapons: { light: '1d4', medium: '1d6', heavy: '2d6', ranged: '1d6' },
      enemy: { attrStep: 1, defenseStep: 0 },
      classes: [
        { id: 'bruiser', label: 'Bruiser', attributes: { body: 4, reflex: 3 }, weapon: 'axe', armor: 'medium_armor' },
        { id: 'face', label: 'Face', attributes: { presence: 4, mind: 3 }, weapon: 'dagger' },
        { id: 'civilian', label: 'Civilian (no class)', attributes: {} },
      ],
    },
  },
  d10_pool: {
    label: 'd10 pool, count 7+',
    rules: {
      name: 'Ten Pool', style: 'pool', die: 10, hitOn: 7, crit: 2, fumble: 0, dc: 1,
      attributes: [
        { id: 'power', label: 'Power', default: 2 }, { id: 'finesse', label: 'Finesse', default: 2 },
        { id: 'resolve', label: 'Resolve', default: 2 }, { id: 'social', label: 'Social', default: 2 },
      ],
      attack: 'power', ranged: 'finesse', social: 'social', save: 'resolve',
      hp: '7 + resolve * 2 + (level - 1) * 2', defense: '1', damageBonus: '0', armor: 'soak',
      initiative: '1d10 + finesse', guardBonus: 1,
      weapons: { light: '1d4', medium: '1d6', heavy: '1d10', ranged: '1d8' },
      enemy: { attrStep: 1, defenseStep: 0 },
      classes: [
        { id: 'enforcer', label: 'Enforcer', attributes: { power: 4, resolve: 3 }, weapon: 'axe', armor: 'medium_armor' },
        { id: 'operative', label: 'Operative', attributes: { finesse: 4, social: 3 }, weapon: 'pistol', armor: 'light_armor' },
        { id: 'civilian', label: 'Civilian (no class)', attributes: {} },
      ],
    },
  },
  d6_highest: {
    label: 'd6 pool, keep the highest',
    rules: {
      name: 'Highest Die', style: 'highest', die: 6, strong: 6, partial: 4, crit: 0, fumble: 0, dc: 0,
      attributes: [
        { id: 'fight', label: 'Fight', default: 1 }, { id: 'shoot', label: 'Shoot', default: 1 },
        { id: 'move', label: 'Move', default: 1 }, { id: 'talk', label: 'Talk', default: 1 },
      ],
      attack: 'fight', ranged: 'shoot', social: 'talk', save: 'move',
      hp: '6 + (level - 1) * 2', defense: '0', damageBonus: '0', armor: 'soak',
      initiative: '1d6 + move', guardBonus: 1,
      enemy: { attrStep: 0, defenseStep: 0 },
      classes: [
        { id: 'fighter_type', label: 'Fighter', attributes: { fight: 3, move: 2 }, weapon: 'sword', armor: 'medium_armor' },
        { id: 'gunner', label: 'Gunner', attributes: { shoot: 3, move: 2 }, weapon: 'pistol' },
        { id: 'civilian', label: 'Civilian (no class)', attributes: {} },
      ],
    },
  },
  two_d6_bands: {
    label: '2d6 + bonus: 10+ / 7-9 / 6-',
    rules: {
      name: 'Two Dice', style: 'bands', count: 2, die: 6, strong: 10, partial: 7, crit: 0, fumble: 0, dc: 0,
      attributes: [
        { id: 'hard', label: 'Hard', default: 0 }, { id: 'cool', label: 'Cool', default: 0 },
        { id: 'sharp', label: 'Sharp', default: 0 }, { id: 'hot', label: 'Hot', default: 0 },
      ],
      attack: 'hard', ranged: 'cool', social: 'hot', save: 'cool',
      hp: '6 + hard + (level - 1)', defense: '0', damageBonus: '0', armor: 'soak',
      initiative: '1d6 + cool', guardBonus: 1,
      weapons: { light: '1d4', medium: '1d6', heavy: '1d8', ranged: '1d6' },
      enemy: { attrStep: 1, defenseStep: 0 },
      classes: [
        { id: 'muscle', label: 'Muscle', attributes: { hard: 2, cool: 1 }, weapon: 'axe' },
        { id: 'charmer', label: 'Charmer', attributes: { hot: 2, sharp: 1 }, weapon: 'pistol' },
        { id: 'civilian', label: 'Civilian (no class)', attributes: {} },
      ],
    },
  },
  d12_over: {
    label: 'd12 + bonus vs target',
    rules: {
      name: 'Twelve', style: 'over', die: 12, crit: 12, fumble: 1, dc: 8,
      hp: '6 + vigor * 2 + (level - 1) * 3', defense: '7 + agility', initiative: '1d12 + agility',
      weapons: { light: '1d4', medium: '1d6', heavy: '1d8', ranged: '1d6' },
    },
  },
  d8_over: {
    label: 'd8 + bonus vs target',
    rules: {
      name: 'Eight', style: 'over', die: 8, crit: 8, fumble: 1, dc: 6,
      hp: '6 + vigor * 2 + (level - 1) * 3', defense: '5 + agility', initiative: '1d8 + agility',
      weapons: { light: '1d3', medium: '1d4', heavy: '1d6', ranged: '1d4' },
    },
  },
};

const ID_RE = /^[a-z][a-z0-9_]*$/;
/** Names the attribute ids may not use (they collide with built-in stats). */
const RESERVED = new Set([
  'level', 'hp', 'xp', 'defense', 'speed', 'soak', 'atk_bonus', 'dmg_bonus', 'max_hp', 'hp_scale', 'defense_bonus', 'guarding',
  'self', 'target', 'name', 'id', 'flags', 'quests', 'party', 'combat', 'round', 'clocks', 'difficulty', 'has', 'chance',
  'min', 'max', 'floor', 'ceil', 'abs', 'clamp', 'count', 'sum', 'atLeast', 'roll', 'dice', 'true', 'false', 'null', 'and', 'or', 'not',
]);

/** Is this a valid id for a new attribute or resource? */
export function validAttributeId(id) { return ID_RE.test(id) && !RESERVED.has(id); }

/** Fill in missing fields and clean up a spec (never throws). */
export function normalizeRules(spec = {}) {
  const r = { ...structuredClone(DEFAULT_RULES), ...structuredClone(spec ?? {}) };
  r.die = DICE.includes(Number(r.die)) ? Number(r.die) : 20;
  r.count = Math.max(1, Math.min(10, Math.floor(Number(r.count) || 1)));
  if (!STYLES[r.style]) r.style = 'over';
  if (!KEEP[r.keep]) r.keep = 'sum';
  if (!ARMOR_MODES[r.armor]) r.armor = 'defense';
  r.attributes = (Array.isArray(r.attributes) ? r.attributes : []).filter((a) => a && ID_RE.test(a.id) && !RESERVED.has(a.id))
    .map((a) => ({ id: a.id, label: a.label || a.id, default: Number(a.default) || 0 }));
  if (!r.attributes.length) r.attributes = ATTR6(0);
  const ids = r.attributes.map((a) => a.id);
  for (const k of ['attack', 'ranged', 'social', 'save']) if (!ids.includes(r[k])) r[k] = ids[0];
  r.resources = (r.resources ?? []).filter((x) => x && ID_RE.test(x.id) && !RESERVED.has(x.id) && !ids.includes(x.id));
  r.weapons = { ...DEFAULT_RULES.weapons, ...(r.weapons ?? {}) };
  r.guard = { ...DEFAULT_RULES.guard, ...(r.guard ?? {}) };
  r.enemy = { ...DEFAULT_RULES.enemy, ...(r.enemy ?? {}) };
  r.classes = (r.classes ?? []).filter((c) => c && ID_RE.test(c.id));
  if (!r.classes.length) r.classes = [{ id: 'civilian', label: 'Civilian (no class)', attributes: {} }];
  for (const k of ['crit', 'fumble', 'hitOn', 'strong', 'partial', 'dc', 'guardBonus', 'actions', 'quick', 'xpPerLevel']) r[k] = Number(r[k]) || 0;
  r.actions = Math.max(1, r.actions);
  r.xpPerLevel = Math.max(1, r.xpPerLevel);
  return r;
}

/** Spec → a description of the main roll, for people: "1d20 + bonus ≥ target". */
export function describeRoll(spec) {
  const r = normalizeRules(spec);
  const dice = diceText(r);
  switch (r.style) {
    case 'under': return `${dice} ≤ skill − difficulty${r.crit ? `; ${r.crit} or less is a critical` : ''}${r.fumble ? `; ${r.fumble}+ is a fumble` : ''}`;
    case 'pool': return `skill × d${r.die}, each ${r.hitOn}+ is a hit; enough hits succeed${r.crit ? `; ${r.crit} extra hits = critical` : ''}`;
    case 'highest': return `skill × d${r.die}, keep the highest: ${r.strong}+ strong, ${r.partial}+ partial, else a miss (0 dice: 2d${r.die} keep lowest)`;
    case 'bands': return `${dice} + bonus: ${r.strong}+ strong, ${r.partial}+ partial, else a miss`;
    default: return `${dice} + bonus ≥ target${r.crit ? `; natural ${r.crit}+ is a critical` : ''}${r.fumble ? `; natural ${r.fumble} or less misses` : ''}`;
  }
}

function diceText(r) {
  if (r.count === 1) return `1d${r.die}`;
  return r.keep === 'sum' ? `${r.count}d${r.die}` : `${r.count}d${r.die}${r.keep === 'highest' ? 'kh1' : 'kl1'}`;
}

/** Prefix attribute ids (and `level`) with `self.`, so they can never clash with other names in a formula. */
function selfify(expr, ids) {
  return String(expr ?? 0).replace(/(^|[^.\w'"])([a-z_][a-z0-9_]*)/g, (m, pre, name) => (ids.includes(name) || name === 'level' ? `${pre}self.${name}` : m));
}

/**
 * The checks every custom system has: `attack` (params bonus, dc) and
 * `skill` / `save` (params stat, dc, bonus). They share one dice style.
 */
function makeChecks(r) {
  const dice = diceText(r);
  const tail = { defaults: { bonus: 0, dc: r.dc, stat: r.save } };
  switch (r.style) {
    case 'under': {
      const base = {
        roll: dice, compare: '<=',
        ...(r.crit ? { critical: `natural <= ${r.crit}` } : {}),
        ...(r.fumble ? { fumble: `natural >= ${r.fumble}` } : {}),
      };
      return {
        attack: { ...base, defaults: { bonus: 0, dc: 0 }, target: 'bonus - dc' },
        skill: { ...base, ...tail, target: 'self.stat(stat) + bonus - dc' },
        persuade: { ...base, defaults: { bonus: 0 }, target: `self.stat('${r.social}') + bonus - ${r.dc}` },
      };
    }
    case 'pool': {
      const crit = r.crit ? { critical: `total >= vs + ${r.crit}` } : {};
      return {
        attack: { defaults: { bonus: 0, dc: 1 }, let: { pool: 'max(1, bonus)' }, roll: `roll(pool + 'd${r.die}')`, successes: String(r.hitOn), target: 'max(1, dc)', ...crit },
        skill: { ...tail, let: { pool: 'max(1, self.stat(stat) + bonus)' }, roll: `roll(pool + 'd${r.die}')`, successes: String(r.hitOn), target: 'max(1, dc)', ...crit },
        persuade: { defaults: { bonus: 0 }, let: { pool: `max(1, self.stat('${r.social}') + bonus)` }, roll: `roll(pool + 'd${r.die}')`, successes: String(r.hitOn), target: String(Math.max(1, r.dc)), ...crit },
      };
    }
    case 'highest': {
      const bands = [{ min: r.strong, outcome: 'strong', success: true }, { min: r.partial, outcome: 'partial', success: true }, { outcome: 'miss', success: false }];
      const roll = `pool > 0 ? roll(pool + 'd${r.die}kh1') : roll('2d${r.die}kl1')`;
      const outcome = `pool > 0 && count(dice, ${r.die}) >= 2 ? 'critical' : outcome`;
      return {
        attack: { defaults: { bonus: 0, dc: 0 }, let: { pool: 'max(0, bonus - dc)' }, roll, bands, outcome },
        skill: { ...tail, let: { pool: 'max(0, self.stat(stat) + bonus - dc)' }, roll, bands, outcome },
        persuade: { defaults: { bonus: 0 }, let: { pool: `max(0, self.stat('${r.social}') + bonus)` }, roll, bands, outcome },
      };
    }
    case 'bands': {
      const bands = [{ min: r.strong, outcome: 'strong', success: true }, { min: r.partial, outcome: 'partial', success: true }, { outcome: 'miss', success: false }];
      const outcome = r.crit ? `natural >= ${r.crit} ? 'critical' : outcome` : undefined;
      const o = outcome ? { outcome } : {};
      return {
        attack: { defaults: { bonus: 0, dc: 0 }, roll: `${dice} + bonus - dc`, bands, ...o },
        skill: { ...tail, roll: `${dice} + self.stat(stat) + bonus - dc`, bands, ...o },
        persuade: { defaults: { bonus: 0 }, roll: `${dice} + self.stat('${r.social}') + bonus - ${r.dc}`, bands, ...o },
      };
    }
    default: {
      const base = {
        compare: '>=', target: 'dc',
        ...(r.crit ? { critical: `natural >= ${r.crit}` } : {}),
        ...(r.fumble ? { fumble: `natural <= ${r.fumble}` } : {}),
      };
      return {
        attack: { ...base, defaults: { bonus: 0, dc: r.dc }, roll: `${dice} + bonus` },
        skill: { ...base, ...tail, roll: `${dice} + self.stat(stat) + bonus` },
        persuade: { ...base, defaults: { bonus: 0 }, roll: `${dice} + self.stat('${r.social}') + bonus`, target: String(r.dc) },
      };
    }
  }
}

/** Turn a rules spec into a ruleset the engine runs. */
export function buildRuleset(spec) {
  const r = normalizeRules(spec);
  const ids = r.attributes.map((a) => a.id);
  const WEAPON = "self.equipped('weapon')";
  const DIE = `(${WEAPON}.damage ?? '1d2')`;
  const checks = makeChecks(r);
  checks.save = checks.skill;

  const attributes = {
    hp_scale: { default: 1, label: 'HP multiplier (enemies)' },
    defense_bonus: { default: 0, label: 'Extra defense (enemies)' },
    guarding: { default: 0 },
  };
  for (const a of r.attributes) attributes[a.id] = { default: a.default, label: a.label };

  const own = (f) => selfify(f, [...ids, ...r.resources.map((x) => x.id)]);
  const guardTerm = "(self.equipped('armor').guard ?? 0) + (self.equipped('shield').guard ?? 0)";
  const derived = {
    max_hp: `max(1, floor((${own(r.hp)}) * hp_scale + 0.5))`,
    defense: `(${own(r.defense)}) + defense_bonus + guarding${r.armor === 'defense' ? ` + ${guardTerm}` : ''}`,
    soak: r.armor === 'soak' ? guardTerm : '0',
    speed: own(r.speed),
    atk_bonus: `(${WEAPON}.ranged ? self.${r.ranged} : self.${r.attack}) + (${WEAPON}.bonus ?? 0)`,
    dmg_bonus: `(${own(r.damageBonus)}) + (${WEAPON}.bonus ?? 0)`,
  };
  const resources = { hp: { max: 'max_hp', min: 0, refresh: 'long' } };
  for (const x of r.resources) resources[x.id] = { max: own(x.max || '0'), min: 0, refresh: 'long' };

  const hit = `max(1, roll(${DIE}) + self.dmg_bonus)`;
  const on = {
    success: [{ type: 'damage', amount: hit }],
    critical: [{ type: 'damage', amount: `max(1, roll(${DIE}) + roll(${DIE}) + self.dmg_bonus)` }],
    partial: [{ type: 'damage', amount: `max(1, floor((${hit}) / 2))` }],
    strong: [{ type: 'damage', amount: hit }],
  };
  // what an attack passes as `dc`: the target's defense (a penalty in roll-under and keep-highest systems)
  const attackCheck = { id: 'attack', bonus: 'self.atk_bonus', dc: 'target.defense' };

  const turn = { action: r.actions, move: 'self.speed' };
  if (r.quick > 0) turn.bonus = r.quick;

  return {
    id: 'custom',
    name: r.name || 'My Rules',
    description: describeRoll(r),
    dice: [...new Set([r.die, 4, 6, 8, 10, 12])].map((d) => `d${d}`),
    rules: r,
    create: { ...makeKit(r), persuadeCheck: checks.persuade },

    attributes,
    derived,
    resources,
    damageResource: 'hp',
    defeated: 'self.hp <= 0',
    damageFormula: r.armor === 'soak' ? 'max(0, amount - (target.soak ?? 0))' : 'amount',
    slots: ['weapon', 'armor', 'shield', 'ring', 'amulet'],
    playerFaction: 'party',
    distance: 'chebyshev',
    xpShare: 'split',
    outcomeFallbacks: { partial: 'success' },

    defaultCheck: 'attack',
    checks,

    combat: {
      initiative: selfify(r.initiative || '1d20', ids),
      initiativeMode: 'individual',
      turn,
      movePool: 'move',
      canAct: "!self.hasTag('incapacitated')",
      targetPriority: 'target.hp',
      afterCombat: [{ type: 'if', cond: "self.hp <= 0 && self.controller == 'player'", then: [{ type: 'heal', amount: '1', on: 'self' }, { type: 'log', text: '{self.name} gets back up.' }] }],
    },

    rests: { short: { label: 'short', effects: [] }, long: { label: 'long', includes: ['short'], effects: [] } },

    progression: {
      xpForLevel: `(level - 1) * ${r.xpPerLevel}`,
      maxLevel: 20,
      onLevelUp: [{ type: 'log', text: '{self.name} reaches level {self.level}.' }],
    },

    ui: {
      bars: [{ label: 'HP', value: 'self.hp', max: 'self.hp_max' }],
      stats: [
        { label: r.style === 'pool' ? 'Hits needed' : 'Def', value: 'self.defense' },
        ...(r.armor === 'soak' ? [{ label: 'Soak', value: 'self.soak', if: 'self.soak > 0' }] : []),
        ...r.resources.map((x) => ({ label: x.label || x.id, value: `self.${x.id}`, if: `self.${x.id}_max > 0` })),
      ],
      hurt: 'self.hp <= self.hp_max / 3',
    },

    defaultActions: ['attack', 'guard'],
    actions: {
      attack: {
        name: 'Attack', target: 'enemy', cost: { action: 1 },
        range: `${WEAPON}.range ?? 1`,
        check: attackCheck,
        on,
        ai: { priority: 1 },
      },
      guard: {
        name: 'Guard', target: 'self', cost: { action: 1 },
        effects: [{ type: 'applyCondition', condition: 'guarded', on: 'self' }],
        ai: { use: false },
      },
    },
    conditions: {
      guarded: { name: 'guarding', duration: 1, tickOn: 'turnStart', modifiers: { guarding: r.guardBonus }, endsWithCombat: true },
    },
  };
}

// ---------------------------------------------------------------- creation kit
function makeKit(r) {
  const w = (name, kind, extra = {}) => ({ name, slot: 'weapon', damage: r.weapons[kind], ...(kind === 'ranged' ? { ranged: true, range: 12 } : {}), ...extra });
  const ARMORY = {
    dagger: w('Dagger', 'light'),
    staff: w('Staff', 'light'),
    sword: w('Sword', 'medium'),
    club: w('Club', 'medium'),
    axe: w('Axe', 'heavy', { twoHanded: true }),
    bow: w('Bow', 'ranged'),
    pistol: w('Pistol', 'ranged'),
    claws: w('Claws', 'light', { natural: true }),
    bite: w('Bite', 'medium', { natural: true }),
    light_armor: { name: 'Light Armor', slot: 'armor', guard: r.guard.light },
    medium_armor: { name: 'Medium Armor', slot: 'armor', guard: r.guard.medium },
    heavy_armor: { name: 'Heavy Armor', slot: 'armor', guard: r.guard.heavy },
    shield: { name: 'Shield', slot: 'shield', guard: r.guard.shield },
  };
  const TIERS = {
    minion: { label: 'Minion (weak)', hp: 0.5, attr: 0, def: 0, xp: 0.1 },
    normal: { label: 'Normal', hp: 1, attr: 0, def: 0, xp: 0.2 },
    elite: { label: 'Elite (tough)', hp: 1.5, attr: 1, def: 1, xp: 0.4 },
    boss: { label: 'Boss', hp: 2.5, attr: 1, def: 1, xp: 0.8 },
  };
  const armorWord = r.armor === 'soak' ? 'soaks' : '+';
  return {
    classes: Object.fromEntries(r.classes.map((c) => [c.id, c.label || c.id])),
    tiers: Object.fromEntries(Object.entries(TIERS).map(([k, v]) => [k, v.label])),
    weaponKinds: { light: `Light (${r.weapons.light})`, medium: `Medium (${r.weapons.medium})`, heavy: `Heavy (${r.weapons.heavy})`, ranged: `Ranged (${r.weapons.ranged})` },
    armorWeights: {
      light: `Light (${armorWord}${r.guard.light})`, medium: `Medium (${armorWord}${r.guard.medium})`,
      heavy: `Heavy (${armorWord}${r.guard.heavy})`, shield: `Shield (${armorWord}${r.guard.shield})`,
    },
    damageTypes: [],
    defaultWeapon: 'sword',
    currency: r.currency || 'gold',
    labels: {
      class: 'Class',
      weaponBonus: 'Bonus (+hit, +damage)',
      armorBonus: r.armor === 'soak' ? 'Extra soak' : 'Extra defense',
      heal: 'Heals (dice, e.g. 2d4)',
      trapDamage: `Damage (dice; ${r.save} check for half)`,
      tagsHint: '',
    },
    features: { damageDice: true, enemyArmor: true, ranges: true },
    armory: () => structuredClone(ARMORY),

    character(spec) {
      const c = r.classes.find((x) => x.id === spec.class) ?? r.classes[0];
      const equipment = {};
      if (c.weapon) equipment.weapon = c.weapon;
      if (c.armor) equipment.armor = c.armor;
      return { level: Number(spec.level ?? 1), attributes: { ...(c.attributes ?? {}), ...(spec.abilities ?? {}) }, tags: [c.id], equipment };
    },

    enemy(spec) {
      const t = TIERS[spec.tier] ?? TIERS.normal;
      const level = Math.max(1, Number(spec.level ?? 1));
      const boost = (t.attr + Math.floor(level / 3)) * r.enemy.attrStep;
      const attributes = { hp_scale: Math.round(t.hp * (1 + 0.5 * (level - 1)) * 100) / 100, defense_bonus: t.def * r.enemy.defenseStep };
      for (const a of r.attributes) attributes[a.id] = a.default + boost;
      return {
        level, attributes,
        tags: spec.tier === 'boss' ? ['boss'] : [],
        equipment: { weapon: spec.weapon || 'sword', ...(spec.armor ? { armor: spec.armor } : {}) },
        rewards: [{ type: 'giveXP', amount: Math.max(1, Math.round(r.xpPerLevel * t.xp * level)) }],
      };
    },

    weapon(spec) {
      const kind = r.weapons[spec.kind] ? spec.kind : 'medium';
      const out = { slot: 'weapon', damage: spec.damage || r.weapons[kind] };
      if (kind === 'ranged') { out.ranged = true; out.range = Number(spec.range) || 12; }
      if (kind === 'heavy') out.twoHanded = true;
      if (Number(spec.bonus)) out.bonus = Number(spec.bonus);
      return out;
    },

    armor(spec) {
      const weight = r.guard[spec.weight] !== undefined ? spec.weight : 'light';
      return { slot: weight === 'shield' ? 'shield' : 'armor', guard: r.guard[weight] + Number(spec.bonus || 0) };
    },

    potion(spec) {
      return { consumable: true, useIf: 'target.hp < target.hp_max', use: [{ type: 'heal', amount: spec.heal || '2d4' }], ai: { when: 'self.hp <= self.hp_max / 3' } };
    },

    trap(spec) {
      const dmg = spec.damage || '1d6';
      return [{
        type: 'check', check: 'save', who: 'self', params: { stat: r.save },
        on: { failure: [{ type: 'damage', amount: dmg, on: 'self' }], miss: [{ type: 'damage', amount: dmg, on: 'self' }],
              success: [{ type: 'damage', amount: `floor((${dmg}) / 2)`, on: 'self' }] },
      }];
    },
  };
}

/**
 * What is wrong with a spec, in words a designer understands: bad formulas,
 * classes that use unknown attributes... `Engine` is passed in so this file
 * stays free of engine imports. Returns [] when everything works.
 */
export function rulesProblems(spec, Engine) {
  const out = [];
  const raw = spec ?? {};
  const r = normalizeRules(raw);
  const ids = r.attributes.map((a) => a.id);
  for (const a of raw.attributes ?? []) {
    if (!ID_RE.test(a?.id ?? '')) out.push(`Attribute "${a?.label ?? a?.id}": its id must start with a letter and use only a-z, 0-9 and _.`);
    else if (RESERVED.has(a.id)) out.push(`Attribute "${a.label ?? a.id}": "${a.id}" is a reserved word; pick another id.`);
  }
  for (const c of r.classes) {
    for (const k of Object.keys(c.attributes ?? {})) if (!ids.includes(k)) out.push(`Class "${c.label}" sets "${k}", which is not an attribute.`);
  }
  let ruleset;
  try { ruleset = buildRuleset(r); } catch (err) { return [...out, `The rules cannot be built: ${err.message}`]; }
  if (!Engine) return out;
  const labels = { max_hp: 'Hit points formula', defense: 'Defense formula', dmg_bonus: 'Damage bonus formula', speed: 'Speed formula', atk_bonus: 'Attack bonus' };
  try {
    // resources are checked one by one below, so a bad formula is named instead of stopping everything
    const e = new Engine({ ruleset: { ...ruleset, resources: {} }, seed: 1 });
    const templates = {};
    for (const c of r.classes) templates[`c_${c.id}`] = { name: c.label, ...ruleset.create.character({ class: c.id }), equipment: {} };
    templates.e_boss = { name: 'Boss', faction: 'enemy', ...ruleset.create.enemy({ tier: 'boss', level: 3 }), equipment: {} };
    e.loadModule({ templates });
    for (const id of Object.keys(templates)) {
      const who = e.createEntity(id);
      for (const [stat, label] of Object.entries(labels)) {
        try {
          const v = who.stat(stat);
          if (!Number.isFinite(v)) out.push(`${label} gives "${v}" for ${who.name}.`);
        } catch (err) { out.push(`${label}: ${err.message}`); }
      }
      for (const x of r.resources) {
        try { e.eval(ruleset.resources[x.id].max, { self: who }); } catch (err) { out.push(`Resource "${x.label || x.id}" max: ${err.message}`); }
      }
      try { e.eval(ruleset.combat.initiative, { self: who }); } catch (err) { out.push(`Initiative formula: ${err.message}`); }
      try { e.check('attack', { self: who, target: who, bonus: who.stat('atk_bonus'), dc: who.stat('defense') }); } catch (err) { out.push(`The attack roll fails: ${err.message}`); }
      try { e.check('skill', { self: who, stat: r.save }); } catch (err) { out.push(`The check roll fails: ${err.message}`); }
    }
  } catch (err) {
    out.push(`The rules do not run: ${err.message}`);
  }
  return [...new Set(out)];
}

/**
 * Roll the main check many times and count the outcomes: the Rules Studio's
 * dice tester. `bonus` is the skill or bonus, `dc` the difficulty.
 */
export function simulate(spec, Engine, { bonus = 0, dc, times = 2000, seed = 7 } = {}) {
  const r = normalizeRules(spec);
  const e = new Engine({ ruleset: buildRuleset(r), seed });
  const counts = {};
  let success = 0;
  for (let i = 0; i < times; i++) {
    const res = e.check('attack', { bonus, dc: dc ?? (r.style === 'over' ? r.dc : r.style === 'pool' ? Math.max(1, r.dc) : r.dc) });
    counts[res.outcome] = (counts[res.outcome] ?? 0) + 1;
    if (res.success) success++;
  }
  return { times, success: success / times, outcomes: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / times])) };
}
