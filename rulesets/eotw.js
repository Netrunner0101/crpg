/**
 * EndOfTheWorld d20 (`eotw`): a copy of Heroic d20 (rulesets/heroic.js) for
 * the post-apocalyptic game in games/endoftheworld/.
 *
 * The math is Heroic's, unchanged: 1d20 + bonus >= defense, edge and setback
 * (2d20 keep best / worst), natural 20 criticals, natural 1 misses, bleeding
 * out at 0 HP, sustained powers, free strikes, focus-powered abilities.
 *
 * Only the data changed:
 *   - skills: Gunnery, Tech, Persuasion, Deceit, Stealth, Medicine, Brawling,
 *     Street Smarts
 *   - classes: techsoldier (Warrior), smoothblade (Scout: Ambush d6s,
 *     Persuasion), medic (Mender), hypecaster (Mystic, Inspire-style buffs)
 *   - origins: comedian (+1 charm), politician (+1 wits), soldier (+1 might),
 *     each with an `origin_<id>` tag dialogue can test
 *   - damage types: ballistic, energy, blunt, fire, radiation, embarrassment
 *   - level cap 10 with an XP table for a ~10-hour game
 *   - post-apocalyptic gear in the creation kit
 *
 * One addition for the game's systems: the ruleset announces deaths with an
 * `entity:died` event { entity, cause, by }, where cause is a damage type or
 * 'bleeding_out'. Heroic only marks the dead with a tag.
 */

export const ATTRIBUTES = ['might', 'agility', 'vigor', 'wits', 'will', 'charm'];

export const SKILLS = {
  gunnery: 'agility',
  tech: 'wits',
  persuasion: 'charm',
  deceit: 'charm',
  stealth: 'agility',
  medicine: 'will',
  brawling: 'might',
  street_smarts: 'wits',
};

export const DAMAGE_TYPES = ['ballistic', 'energy', 'blunt', 'fire', 'radiation', 'embarrassment'];

/** Who you were before the bombs. Origins add to the class attributes. */
export const ORIGINS = {
  comedian: { label: 'Comedian (+1 charm)', attributes: { charm: 1 }, tags: ['origin_comedian'] },
  politician: { label: 'Politician (+1 wits)', attributes: { wits: 1 }, tags: ['origin_politician'] },
  soldier: { label: 'Soldier (+1 might)', attributes: { might: 1 }, tags: ['origin_soldier'] },
};

// ---------------------------------------------------------------- derived stats
const derived = {
  training: 'training_bonus > 0 ? training_bonus : 2 + floor((level - 1) / 4)',
  speed: "self.hasTag('speed_zero') ? 0 : base_speed",
  max_hp: 'fixed_hp > 0 ? fixed_hp : life_die + (level - 1) * (floor(life_die / 2) + 1) + vigor * level',
  defense: "(fixed_defense > 0 ? fixed_defense : 10 + (self.equipped('armor').guard ?? 0) + min(agility, self.equipped('armor').maxAgility ?? 99)) + (self.equipped('shield').guard ?? 0)",
  // light and ranged weapons may use agility instead of might
  atk_mod: "self.equipped('weapon').light || self.equipped('weapon').ranged ? max(might, agility) : might",
  atk_bonus: "training + atk_mod + (self.equipped('weapon').bonus ?? 0)",
  crit_range: '20',
  power_mod: "self.hasTag('power_wits') ? wits : self.hasTag('power_will') ? will : self.hasTag('power_charm') ? charm : 0",
  power_attack: 'training + power_mod',
  power_dc: '8 + training + power_mod',
  max_focus: "self.hasTag('caster') ? 1 + level + max(0, power_mod) : 0",
};
for (const a of ATTRIBUTES) derived[`save_${a}`] = `${a} + (self.hasTag('save_${a}') ? training : 0)`;
for (const [skill, a] of Object.entries(SKILLS)) {
  derived[skill] = `${a} + (self.hasTag('expert_${skill}') ? training * 2 : self.hasTag('trained_${skill}') ? training : 0)`;
}

// ---------------------------------------------------------------- shared formulas
/** 2d20 keep best with edge, keep worst with setback, 1d20 otherwise. */
const D20 = '(edge > 0 && setback == 0 ? 2d20kh1 : setback > 0 && edge == 0 ? 2d20kl1 : 1d20)';
const WEAPON_DIE = "(self.equipped('weapon').damage ?? '1d1')";
const WEAPON_TYPE = "self.equipped('weapon').damageType ?? 'blunt'";
const WEAPON_BONUS = "(self.equipped('weapon').bonus ?? 0)";

/** Ambush: once per turn, smoothblades add 1d6 per 2 levels with edge or an ally next to the target. */
const AMBUSH = {
  type: 'if',
  cond: "self.hasTag('ambusher') && !self.hasCondition('ambush_used') && (self.equipped('weapon').light || self.equipped('weapon').ranged) && ((check.vars.edge > 0 && check.vars.setback == 0) || alliesNear(self, target) > 0)",
  then: [
    { type: 'damage', amount: "dice(ceil(self.level / 2) * (outcome == 'critical' ? 2 : 1), 6)", damageType: WEAPON_TYPE },
    { type: 'applyCondition', condition: 'ambush_used', on: 'self' },
  ],
};

const weaponHit = (extra = []) => ({
  success: [{ type: 'damage', amount: `max(1, roll(${WEAPON_DIE}) + self.atk_mod + ${WEAPON_BONUS})`, damageType: WEAPON_TYPE }, AMBUSH, ...extra],
  critical: [{ type: 'damage', amount: `max(1, roll(${WEAPON_DIE}) + roll(${WEAPON_DIE}) + self.atk_mod + ${WEAPON_BONUS})`, damageType: WEAPON_TYPE }, AMBUSH, ...extra],
});

/** Bleeding out: a downed hero rolls on each of their turns. */
const BLEEDING_OUT = [{
  type: 'if',
  cond: "self.controller == 'player' && !self.hasTag('dead') && !self.hasTag('stable')",
  then: [
    {
      type: 'check', check: 'bleed', who: 'self',
      on: {
        critical: [{ type: 'heal', amount: '1', on: 'self' }, { type: 'log', text: '{self.name} fights back to their feet!' }],
        success: [{ type: 'addTag', tag: 'stable', on: 'self' }, { type: 'log', text: '{self.name} is no longer bleeding.' }],
        failure: [{ type: 'attribute', attribute: 'bleed', amount: 1, on: 'self' }, { type: 'log', text: '{self.name} is bleeding out.' }],
      },
    },
    { type: 'script', script: 'eotw.bleedCheck' },
  ],
}];

// ---------------------------------------------------------------- creation kit
// Turns simple descriptions (src/create/Creator.js and the visual Creator)
// into EndOfTheWorld data. The numbers are Heroic's: tune them freely.

const w = (name, damage, damageType, extra = {}) => ({ name, slot: 'weapon', damage, damageType, ...extra });
const ARMORY = {
  pipe: w('Lead Pipe', '1d6', 'blunt'),
  knife: w('Kitchen Knife', '1d4', 'blunt', { light: true }),
  baton: w('Tactical Baton', '1d6', 'blunt', { light: true }),
  machete: w('Machete', '1d8', 'blunt'),
  sledge: w('Sledgehammer', '1d12', 'blunt', { twoHanded: true }),
  selfie_stick: w('Selfie Stick', '1d6', 'blunt'),
  pistol: w('Pistol', '1d8', 'ballistic', { ranged: true, range: 12 }),
  rifle: w('Rifle', '1d10', 'ballistic', { ranged: true, range: 20, twoHanded: true }),
  shotgun: w('Shotgun', '2d6', 'ballistic', { ranged: true, range: 6, twoHanded: true }),
  laser: w('Laser Pointer (military)', '1d8', 'energy', { ranged: true, range: 16 }),
  flamer: w('Flamethrower', '2d4', 'fire', { ranged: true, range: 4, twoHanded: true }),
  claws: w('Claws', '1d6', 'blunt', { light: true, natural: true }),
  bite: w('Bite', '1d6', 'blunt', { light: true, natural: true }),
  // armor: guard is added to defense; maxAgility caps the agility bonus
  rags: { name: 'Rags', slot: 'armor', guard: 1 },
  leather_jacket: { name: 'Leather Jacket', slot: 'armor', guard: 1 },
  kevlar: { name: 'Kevlar Vest', slot: 'armor', guard: 3, maxAgility: 2 },
  scrap_plate: { name: 'Scrap Plate', slot: 'armor', guard: 4, maxAgility: 2 },
  riot_armor: { name: 'Riot Armor', slot: 'armor', guard: 6, maxAgility: 0 },
  power_suit: { name: 'Power Suit (unpowered)', slot: 'armor', guard: 8, maxAgility: 0 },
  riot_shield: { name: 'Riot Shield', slot: 'shield', guard: 2 },
};

const CLASSES = {
  techsoldier: {
    label: 'Techsoldier (fighter)', attributes: { life_die: 10, might: 3, agility: 1, vigor: 2, wits: -1, will: 0, charm: 1 },
    tags: ['techsoldier', 'save_might', 'save_vigor', 'trained_gunnery', 'trained_brawling', 'trained_tech'],
    actions: ['second_wind', 'overclock'], equipment: { weapon: 'rifle', armor: 'riot_armor' },
  },
  smoothblade: {
    label: 'Smoothblade (talker, ambusher)', attributes: { life_die: 8, might: 0, agility: 3, vigor: 1, wits: 1, will: 0, charm: 2 },
    tags: ['smoothblade', 'ambusher', 'save_agility', 'save_wits', 'expert_stealth', 'expert_persuasion', 'trained_deceit', 'trained_street_smarts'],
    actions: ['quick_sprint', 'quick_withdraw'], equipment: { weapon: 'knife', armor: 'leather_jacket' },
  },
  medic: {
    label: 'Medic (healer)', attributes: { life_die: 8, might: 1, agility: 0, vigor: 2, wits: 0, will: 3, charm: 1 },
    tags: ['medic', 'caster', 'power_will', 'save_will', 'save_charm', 'trained_medicine', 'trained_tech'],
    actions: ['bad_medicine', 'patch_up', 'pep_talk'], equipment: { weapon: 'baton', armor: 'scrap_plate', shield: 'riot_shield' },
  },
  hypecaster: {
    label: 'Hypecaster (buffs, roasts)', attributes: { life_die: 6, might: -1, agility: 2, vigor: 1, wits: 0, will: 1, charm: 3 },
    tags: ['hypecaster', 'caster', 'power_charm', 'save_charm', 'save_will', 'trained_persuasion', 'trained_deceit'],
    actions: ['zap', 'roast', 'viral_wave', 'hype'], equipment: { weapon: 'selfie_stick' },
  },
  civilian: { label: 'Civilian (no class)', attributes: { life_die: 8 }, tags: ['humanoid'] },
};

const TIERS = {
  minion: { label: 'Minion (weak)', hp: 5, def: 12, xp: 25, attr: 0 },
  normal: { label: 'Normal', hp: 9, def: 13, xp: 50, attr: 1 },
  elite: { label: 'Elite (tough)', hp: 16, def: 14, xp: 100, attr: 2 },
  boss: { label: 'Boss', hp: 16, def: 13, xp: 200, attr: 1 },
};

const create = {
  classes: Object.fromEntries(Object.entries(CLASSES).map(([k, v]) => [k, v.label])),
  origins: Object.fromEntries(Object.entries(ORIGINS).map(([k, v]) => [k, v.label])),
  tiers: Object.fromEntries(Object.entries(TIERS).map(([k, v]) => [k, v.label])),
  weaponKinds: { light: 'Light (1d6, agility)', medium: 'Medium (1d8)', heavy: 'Heavy (1d12, two-handed)', ranged: 'Ranged (1d8 ballistic, 12 tiles)' },
  armorWeights: { light: 'Light (+1 + agility)', medium: 'Medium (+4, agility max 2)', heavy: 'Heavy (+6)', shield: 'Riot shield (+2)' },
  damageTypes: DAMAGE_TYPES,
  defaultWeapon: 'pipe',
  currency: 'coin',
  /** Words and options the visual Creator shows for this system. */
  labels: {
    class: 'Class',
    weaponBonus: 'Mod bonus (+hit, +damage)',
    armorBonus: 'Mod bonus (+defense)',
    heal: 'Heals (dice, e.g. 2d4 + 2)',
    trapDamage: 'Damage (dice; agility save for half)',
    tagsHint: 'resist_ballistic, weak_energy, immune_embarrassment…',
  },
  features: { damageDice: true, enemyArmor: true, ranges: true },

  /** Items every created game starts with (so class kits find their gear). */
  armory: () => structuredClone(ARMORY),

  /** { class, origin, level, abilities } → template */
  character(spec) {
    const kit = structuredClone(CLASSES[spec.class] ?? CLASSES.techsoldier);
    delete kit.label;
    const attributes = { ...kit.attributes, ...(spec.abilities ?? {}) };
    const origin = ORIGINS[spec.origin];
    if (origin) {
      for (const [k, v] of Object.entries(origin.attributes)) attributes[k] = (attributes[k] ?? 0) + v;
      kit.tags = [...kit.tags, ...origin.tags];
    }
    return { ...kit, level: Number(spec.level ?? 1), attributes };
  },

  /** { tier, level, weapon, armor } → enemy template */
  enemy(spec) {
    const t = TIERS[spec.tier] ?? TIERS.normal;
    const level = Math.max(1, Number(spec.level ?? 1));
    const attr = Math.min(5, t.attr + Math.floor(level / 3));
    return {
      level,
      attributes: {
        might: attr, agility: attr, vigor: 1, wits: -1, will: 0, charm: -1,
        fixed_hp: Math.round(t.hp * (1 + 0.5 * (level - 1))),
        fixed_defense: t.def + Math.floor((level - 1) / 3),
        training_bonus: 2 + Math.floor((level - 1) / 4),
      },
      tags: spec.tier === 'boss' ? ['boss'] : [],
      equipment: { weapon: spec.weapon || 'pipe', ...(spec.armor ? { armor: spec.armor } : {}) },
      rewards: [{ type: 'giveXP', amount: t.xp * level }],
    };
  },

  /** { kind, damage?, damageType?, range?, bonus? } → weapon item */
  weapon(spec) {
    const k = { light: ['1d6', 'blunt', { light: true }], medium: ['1d8', 'blunt', {}], heavy: ['1d12', 'blunt', { twoHanded: true }], ranged: ['1d8', 'ballistic', { ranged: true, range: 12 }] }[spec.kind ?? 'medium'];
    const out = { slot: 'weapon', damage: spec.damage || k[0], damageType: spec.damageType || k[1], ...k[2] };
    if (spec.range) out.range = Number(spec.range);
    if (Number(spec.bonus)) out.bonus = Number(spec.bonus);
    return out;
  },

  /** { weight, bonus? } → armor item */
  armor(spec) {
    const out = { light: { slot: 'armor', guard: 1 }, medium: { slot: 'armor', guard: 4, maxAgility: 2 }, heavy: { slot: 'armor', guard: 6, maxAgility: 0 }, shield: { slot: 'shield', guard: 2 } }[spec.weight ?? 'light'];
    if (Number(spec.bonus)) out.guard += Number(spec.bonus);
    return out;
  },

  /** { heal } → stimpack */
  potion(spec) {
    const amount = spec.heal || '2d4 + 2';
    return { consumable: true, useIf: 'target.hp < target.hp_max', use: [{ type: 'heal', amount }], ai: { when: 'self.hp <= self.hp_max / 3' } };
  },

  /** { damage, dc } → trap effects (agility save for half) */
  trap(spec) {
    const dmg = spec.damage || '2d6';
    return [{
      type: 'check', check: 'save', who: 'self', params: { stat: 'agility', dc: Number(spec.dc ?? 12) },
      on: { failure: [{ type: 'damage', amount: dmg, damageType: 'ballistic', on: 'self' }],
            success: [{ type: 'damage', amount: `floor((${dmg}) / 2)`, damageType: 'ballistic', on: 'self' }] },
    }];
  },

  /** The check used by generated "persuade" options in dialogue. */
  persuadeCheck: { roll: '1d20 + self.persuasion + bonus', target: 'dc', defaults: { bonus: 0, dc: 12 } },
};

const attributes = {
  life_die: { default: 8, label: 'Life die (HP per level)' },
  fixed_hp: { default: 0, label: 'Fixed HP (0 = from life die)' },
  fixed_defense: { default: 0, label: 'Fixed defense (0 = from armor)' },
  training_bonus: { default: 0, label: 'Training override (enemies)' },
  base_speed: { default: 6, label: 'Speed (tiles)' },
  inspiration: { default: 0 },
  bleed: { default: 0 },
};
for (const a of ATTRIBUTES) attributes[a] = { default: 0, label: a[0].toUpperCase() + a.slice(1) };

export default {
  id: 'eotw',
  name: 'EndOfTheWorld d20',
  description: 'Heroic d20 math for the end of the world: guns, tech nobody understands, and embarrassment as a damage type.',
  dice: ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'],
  create,

  attributes,
  derived,

  resources: {
    hp: { max: 'max_hp', min: 0, refresh: 'long' },
    recoveries: { max: 'level', min: 0 },
    focus: { max: 'max_focus', min: 0, refresh: 'long' },
    second_wind: { max: "self.hasTag('techsoldier') ? 1 : 0", min: 0, refresh: 'short' },
    overclock: { max: "self.hasTag('techsoldier') && level >= 2 ? 1 : 0", min: 0, refresh: 'short' },
  },
  damageResource: 'hp',
  defeated: 'self.hp <= 0',
  damageFormula: "target.hasTag('immune_' + damageType) ? 0 : target.hasTag('resist_' + damageType) ? floor(amount / 2) : target.hasTag('weak_' + damageType) ? amount * 2 : amount",
  slots: ['weapon', 'armor', 'shield', 'ring', 'amulet'],
  playerFaction: 'party',
  distance: 'chebyshev',
  xpShare: 'split',

  defaultCheck: 'attack',
  checks: {
    /** Attack roll. Params: bonus, dc (target defense), ranged, edge, setback. */
    attack: {
      defaults: { bonus: 0, adv: 0, dis: 0, ranged: false, target: null, self: null },
      let: {
        edge: "adv + (self && self.hasTag('edge_attacks') ? 1 : 0) + (target && target.hasTag('foes_have_edge') ? 1 : 0) + (target && !ranged && target.hasTag('foes_have_edge_melee') ? 1 : 0) + (self && target && self.hasTag('pack_hunter') && alliesNear(self, target) > 0 ? 1 : 0)",
        setback: "dis + (self && self.hasTag('setback_attacks') ? 1 : 0) + (target && target.hasTag('foes_have_setback') ? 1 : 0) + (target && ranged && target.hasTag('foes_have_setback_ranged') ? 1 : 0) + (self && ranged && foesAdjacent(self) > 0 ? 1 : 0)",
      },
      roll: `${D20} + bonus + (self.inspiration ?? 0)`,
      target: 'dc',
      critical: "natural >= (self.crit_range ?? 20) || (!ranged && target && target.hasTag('helpless') && total >= vs)",
      fumble: 'natural == 1',
    },
    /** Skill check. Params: skill ('persuasion', 'tech', or an attribute such as 'might'), dc. */
    skill: {
      defaults: { bonus: 0, dc: 10, adv: 0, dis: 0, skill: 'street_smarts' },
      let: { edge: 'adv', setback: "dis + (self.hasTag('setback_checks') ? 1 : 0)" },
      roll: `${D20} + self.stat(skill) + bonus`,
      target: 'dc',
    },
    /** Save. Params: stat ('agility'), dc. */
    save: {
      defaults: { bonus: 0, dc: 10, adv: 0, dis: 0, stat: 'agility' },
      let: {
        edge: "adv + (stat == 'agility' && self.hasTag('edge_agility_saves') ? 1 : 0)",
        setback: "dis + (stat == 'agility' && self.hasTag('setback_agility_saves') ? 1 : 0)",
      },
      roll: `${D20} + self.stat('save_' + stat) + bonus + (self.inspiration ?? 0)`,
      target: 'dc',
      outcome: "(stat == 'might' || stat == 'agility') && self.hasTag('fails_body_saves') ? 'failure' : outcome",
    },
    /** Bleeding out: 1d20 + vigor. 20 gets you up, 15+ steadies, under 10 is a bleed mark. */
    bleed: {
      roll: '1d20 + self.vigor',
      bands: [
        { min: 15, outcome: 'success', success: true },
        { min: 10, outcome: 'hold', success: true },
        { outcome: 'failure' },
      ],
      outcome: "natural == 20 ? 'critical' : outcome",
    },
  },

  combat: {
    initiative: '1d20 + self.agility',
    initiativeMode: 'individual',
    turn: { action: 1, bonus: 1, move: 'self.speed', reaction: 1 },
    movePool: 'move',
    canAct: "!self.hasTag('incapacitated')",
    targetPriority: 'target.hp',
    onDefeatedTurn: BLEEDING_OUT,
    afterCombat: [{ type: 'script', script: 'eotw.afterCombat' }],
  },

  rests: {
    short: { label: 'short', effects: [{ type: 'script', script: 'eotw.spendRecoveries' }] },
    long: { label: 'long', includes: ['short'], effects: [{ type: 'script', script: 'eotw.longRest' }] },
  },

  progression: {
    // ten levels across a ~10-hour game: roughly one level per hub, two at the end
    xpTable: [0, 200, 500, 900, 1400, 2000, 2800, 3800, 5000, 6500],
    maxLevel: 10,
    onLevelUp: [{ type: 'log', text: '{self.name} reaches level {self.level}.' }],
  },

  ui: {
    bars: [{ label: 'HP', value: 'self.hp', max: 'self.hp_max' }],
    stats: [
      { label: 'Def', value: 'self.defense' },
      { label: 'Focus', value: 'self.focus', if: 'self.focus_max > 0' },
      { label: 'Bleeding', value: "self.bleed + '/3'", if: "self.hp <= 0 && self.controller == 'player'" },
    ],
    hurt: 'self.hp <= self.hp_max / 3',
  },

  // ------------------------------------------------------------ actions everyone has
  defaultActions: ['attack', 'sprint', 'withdraw', 'guard'],
  actions: {
    attack: {
      name: 'Attack', target: 'enemy', cost: { action: 1 },
      range: "self.equipped('weapon').range ?? 1",
      check: { id: 'attack', bonus: 'self.atk_bonus', dc: 'target.defense', ranged: "self.equipped('weapon').ranged ?? false" },
      on: weaponHit(),
      ai: { priority: 1 },
    },
    free_strike: {
      name: 'Free Strike', target: 'enemy', range: 1,
      check: { id: 'attack', bonus: 'self.atk_bonus', dc: 'target.defense', ranged: false },
      on: weaponHit(),
      ai: { use: false },
    },
    sprint: {
      name: 'Sprint', target: 'self', cost: { action: 1 },
      effects: [{ type: 'pool', pool: 'move', amount: 'self.speed', on: 'self' }],
      ai: { use: false },
    },
    withdraw: {
      name: 'Withdraw', target: 'self', cost: { action: 1 },
      effects: [{ type: 'applyCondition', condition: 'withdrawing', on: 'self' }],
      ai: { use: false },
    },
    guard: {
      name: 'Take Cover', target: 'self', cost: { action: 1 },
      effects: [{ type: 'applyCondition', condition: 'guarding', on: 'self' }],
      ai: { use: false },
    },

    // ---------------- techsoldier (Warrior)
    second_wind: {
      name: 'Second Wind', target: 'self', cost: { bonus: 1, second_wind: 1 },
      requires: 'self.hp < self.hp_max',
      effects: [{ type: 'heal', amount: '1d10 + self.level', on: 'self' }],
      ai: { priority: 5, when: 'self.hp <= self.hp_max / 2' },
    },
    overclock: {
      name: 'Overclock (extra action)', target: 'self', cost: { overclock: 1 },
      effects: [{ type: 'pool', pool: 'action', amount: 1, on: 'self' }, { type: 'log', text: '{self.name} overclocks a cybernetic nobody remembers installing!' }],
      ai: { priority: 0 },
    },
    // ---------------- smoothblade (Scout)
    quick_sprint: {
      name: 'Slip Away: Sprint', target: 'self', cost: { bonus: 1 }, requires: "self.hasTag('smoothblade') && self.level >= 2",
      effects: [{ type: 'pool', pool: 'move', amount: 'self.speed', on: 'self' }], ai: { use: false },
    },
    quick_withdraw: {
      name: 'Slip Away: Withdraw', target: 'self', cost: { bonus: 1 }, requires: "self.hasTag('smoothblade') && self.level >= 2",
      effects: [{ type: 'applyCondition', condition: 'withdrawing', on: 'self' }], ai: { use: false },
    },

    // ---------------- hypecaster (Mystic)
    zap: {
      name: 'Zap (stun gun app)', level: 0, target: 'enemy', range: 12, cost: { action: 1 },
      check: { id: 'attack', bonus: 'self.power_attack', dc: 'target.defense', ranged: true },
      on: {
        success: [{ type: 'damage', amount: 'dice(1 + floor(self.level / 4), 10)', damageType: 'energy' }],
        critical: [{ type: 'damage', amount: 'dice((1 + floor(self.level / 4)) * 2, 10)', damageType: 'energy' }],
      },
      ai: { priority: 2 },
    },
    roast: {
      name: 'Roast (never misses)', level: 1, target: 'enemy', range: 12, cost: { action: 1, focus: 1 },
      effects: [{ type: 'damage', amount: '3d4 + 2', damageType: 'embarrassment' }],
      ai: { priority: 3, when: 'self.focus >= 2' },
    },
    viral_wave: {
      name: 'Viral Wave', level: 1, target: 'area', range: 2, area: { radius: 1 }, cost: { action: 1, focus: 1 },
      check: { id: 'save', roller: 'target', stat: 'will', dc: 'self.power_dc' },
      on: { failure: [{ type: 'damage', amount: '3d6', damageType: 'embarrassment' }], success: [{ type: 'damage', amount: 'floor(3d6 / 2)', damageType: 'embarrassment' }] },
      ai: { priority: 4, when: 'self.focus >= 1 && foesAdjacent(self) >= 2' },
    },
    hype: {
      name: 'Hype (+1d4 to attacks and saves)', level: 1, target: 'ally', range: 6, area: { radius: 2 }, cost: { action: 1, focus: 1 },
      sustained: true, targetIf: "!target.hasCondition('hyped')",
      effects: [{ type: 'applyCondition', condition: 'hyped', duration: 10 }],
      ai: { priority: 3, when: 'round <= 2 && self.focus >= 2' },
    },

    // ---------------- medic (Mender)
    bad_medicine: {
      name: 'Bad Medicine (expired pills)', level: 0, target: 'enemy', range: 6, cost: { action: 1 },
      check: { id: 'save', roller: 'target', stat: 'vigor', dc: 'self.power_dc' },
      on: { failure: [{ type: 'damage', amount: 'dice(1 + floor(self.level / 4), 8)', damageType: 'radiation' }] },
      ai: { priority: 2 },
    },
    patch_up: {
      name: 'Patch Up', level: 1, target: 'ally', range: 1, cost: { action: 1, focus: 1 },
      targetDefeated: 'also', targetIf: "target.hp < target.hp_max && !target.hasTag('dead') && !target.hasTag('construct')",
      effects: [{ type: 'heal', amount: '1d8 + self.power_mod' }],
      ai: { priority: 6 },
    },
    pep_talk: {
      name: 'Pep Talk', level: 1, target: 'ally', range: 12, cost: { bonus: 1, focus: 1 },
      targetDefeated: 'also', targetIf: "(target.hp <= 0 || target.hp <= target.hp_max / 3) && !target.hasTag('dead')",
      effects: [{ type: 'heal', amount: '1d4 + self.power_mod' }],
      ai: { priority: 7 },
    },
  },

  conditions: {
    // ---------------- general conditions, expressed as tags the checks understand
    blinded: { name: 'blinded', tags: ['setback_attacks', 'foes_have_edge'] },
    frightened: { name: 'frightened', tags: ['setback_attacks', 'setback_checks'] },
    held: { name: 'held', tags: ['speed_zero'] },
    incapacitated: { name: 'incapacitated', tags: ['incapacitated'] },
    hidden: { name: 'hidden', tags: ['edge_attacks', 'foes_have_setback'] },
    paralyzed: { name: 'paralyzed', tags: ['incapacitated', 'speed_zero', 'fails_body_saves', 'foes_have_edge', 'helpless'] },
    poisoned: { name: 'poisoned', tags: ['setback_attacks', 'setback_checks'] },
    knocked_down: {
      name: 'knocked down', tags: ['setback_attacks', 'foes_have_edge_melee', 'foes_have_setback_ranged'],
      // getting up costs half your movement
      onTurnStart: [{ type: 'removeCondition', condition: 'knocked_down', on: 'self' }, { type: 'pool', pool: 'move', amount: '-floor(self.speed / 2)', on: 'self' }],
      endsWithCombat: true,
    },
    entangled: { name: 'entangled', tags: ['speed_zero', 'foes_have_edge', 'setback_attacks', 'setback_agility_saves'] },
    stunned: { name: 'stunned', tags: ['incapacitated', 'speed_zero', 'fails_body_saves', 'foes_have_edge'] },
    unconscious: { name: 'unconscious', tags: ['incapacitated', 'speed_zero', 'fails_body_saves', 'foes_have_edge', 'helpless'] },

    // ---------------- action & ability effects
    guarding: { name: 'in cover', duration: 1, tickOn: 'turnStart', tags: ['foes_have_setback', 'edge_agility_saves'], endsWithCombat: true },
    withdrawing: { name: 'withdrawing', duration: 1, tickOn: 'turnEnd', tags: ['no_free_strike'], endsWithCombat: true },
    ambush_used: { name: 'ambush used', duration: 1, tickOn: 'turnStart', endsWithCombat: true },
    hyped: { name: 'hyped', duration: 10, sustained: true, modifiers: { inspiration: '1d4' }, endsWithCombat: true },
  },

  // ------------------------------------------------------------ JS rules hooks
  install(engine) {
    const near = (a, b) => a.position && b.position && a.position.map === b.position.map && engine.world.distance(a.position, b.position) <= 1;
    const hostile = (a, b) => (engine.combat ? engine.combat.isHostile(a, b) : a.faction !== b.faction);
    const living = () => (engine.combat ? engine.combat.combatants : engine.world.entitiesOnMap()).filter((e) => !e.isDefeated);

    /** Creatures on the attacker's side standing next to the target (pack hunters, ambush). */
    engine.functions.alliesNear = (self, target) => living().filter((e) => e !== self && e !== target && !hostile(e, self) && near(e, target)).length;
    /** Hostile creatures next to `self` (ranged attacks in melee have a setback). */
    engine.functions.foesAdjacent = (self) => living().filter((e) => hostile(e, self) && near(e, self)).length;

    // ---- deaths: remember what hit last, announce `entity:died` with a cause
    const lastHit = new WeakMap();
    const died = (entity, cause, by = null) => engine.events.emit('entity:died', { entity, cause: cause ?? 'generic', by });
    engine.events.on('damage:after', (p) => { if (p.amount > 0) lastHit.set(p.target, { type: p.damageType, by: p.self ?? null }); }, { priority: 10 });
    engine.events.on('entity:defeated', ({ entity, by }) => {
      if (entity.controller === 'player') return; // heroes bleed out first
      died(entity, lastHit.get(entity)?.type, by);
    });

    // ---- bleeding out
    engine.scripts.define('eotw.bleedCheck', (eng, ctx) => {
      const pc = ctx.self;
      if (pc.attributes.bleed >= 3 && !pc.hasTag('dead')) {
        pc.tags.add('dead');
        eng.log(`${pc.name} has died.`, 'damage');
        died(pc, 'bleeding_out', lastHit.get(pc)?.by);
      }
    });
    const stopBleeding = (e) => {
      e.attributes.bleed = 0;
      e.tags.delete('stable');
    };
    engine.events.on('heal', (p) => { if (p.before <= 0 && p.target.resources.hp > 0) stopBleeding(p.target); });
    engine.events.on('damage:after', (p) => {
      const t = p.target;
      if (t.controller !== 'player' || p.amount <= 0) return;
      if (t.resources.hp > 0) return;
      // overkill: leftover damage of at least your max HP kills outright
      if (p.amount - p.before >= t.resourceMax('hp') && p.before > 0) {
        t.tags.add('dead');
        engine.log(`${t.name} is killed outright!`, 'damage');
        died(t, p.damageType, p.self);
      } else if (p.before <= 0) {
        // hit while already down: one bleed mark (two on a critical)
        t.tags.delete('stable');
        t.attributes.bleed += p.outcome === 'critical' ? 2 : 1;
        engine.scripts.get('eotw.bleedCheck')(engine, { self: t });
      } else {
        engine.log(`${t.name} falls and is bleeding out!`, 'damage');
      }
    });

    // ---- sustained powers: one at a time, a will save when hurt
    const sustainedBy = (caster) => {
      const out = [];
      for (const e of engine.entities.values()) {
        for (const c of e.conditions) if (c.source === caster.id && engine.conditions.tryGet(c.id)?.sustained) out.push([e, c.id]);
      }
      return out;
    };
    const dropSustained = (caster, why) => {
      const list = sustainedBy(caster);
      if (!list.length) return;
      engine.log(`${caster.name} loses focus${why ? ` (${why})` : ''}.`, 'condition');
      for (const [e, id] of list) engine.removeCondition(e, id);
    };
    engine.events.on('action:before', (p) => { if (p.action.sustained) dropSustained(p.actor, 'new power'); });
    engine.events.on('damage:after', (p) => {
      if (p.amount <= 0 || !sustainedBy(p.target).length) return;
      if (p.target.isDefeated) return dropSustained(p.target, 'down');
      const r = engine.check('save', { self: p.target, stat: 'will', dc: Math.max(10, Math.floor(p.amount / 2)) });
      if (!r.success) dropSustained(p.target, 'failed will save');
    });

    // ---- free strikes: leaving an enemy's reach provokes
    // (checked just before the move, while the mover is still in reach)
    engine.events.on('move:before', (p) => {
      const { entity, from, to } = p;
      const combat = engine.combat;
      if (!combat || !combat.combatants.includes(entity) || entity.hasTag('no_free_strike')) return;
      for (const r of combat.combatants) {
        if (r === entity || r.isDefeated || !combat.isHostile(r, entity) || r.hasTag('incapacitated') || !r.position) continue;
        const wasNear = engine.world.distance(r.position, from) <= 1;
        const stillNear = engine.world.distance(r.position, to) <= 1;
        if (wasNear && !stillNear && !entity.isDefeated) combat.react(r, 'free_strike', entity);
      }
      if (entity.isDefeated) p.cancel = true; // struck down before getting away
    });

    // ---- after the fight: downed (not dead) heroes get up with 1 HP
    engine.scripts.define('eotw.afterCombat', (eng, ctx) => {
      const m = ctx.self;
      if (ctx.winner === 'party' && m.resources.hp <= 0 && !m.hasTag('dead')) {
        m.resources.hp = 1;
        stopBleeding(m);
        eng.log(`${m.name} gets up, battered but alive.`, 'heal');
      }
    });

    // ---- rests
    engine.scripts.define('eotw.spendRecoveries', (eng, ctx) => {
      const m = ctx.self;
      // spend recovery dice until at 75% HP or out of dice
      while (m.resources.hp < m.resourceMax('hp') * 0.75 && m.resources.recoveries > 0 && !m.hasTag('dead')) {
        m.resources.recoveries -= 1;
        const healed = Math.max(1, eng.eval(`1d${m.attributes.life_die} + self.vigor`, { self: m }));
        m.resources.hp = Math.min(m.resourceMax('hp'), Math.max(0, m.resources.hp) + healed);
      }
    });
    engine.scripts.define('eotw.longRest', (eng, ctx) => {
      const m = ctx.self;
      m.resources.hp = m.resourceMax('hp');
      m.resources.recoveries = Math.min(m.resourceMax('recoveries'), m.resources.recoveries + Math.max(1, Math.floor(m.level / 2)));
      stopBleeding(m);
    });
  },
};
