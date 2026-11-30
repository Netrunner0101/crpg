/**
 * d20 Lite: a compact ruleset in the style of the d20 OGL / SRD games.
 *
 * Six attributes, ability modifiers, proficiency, AC, d20 attack rolls with
 * natural 20 crits, saves, and an action / bonus / move turn economy.
 *
 * It is only an example. Copy this file and change anything: the engine
 * core reads all of it as data.
 */
export default {
  id: 'd20',
  name: 'd20 Lite',

  // ------------------------------------------------------------ character model
  attributes: {
    str: { default: 10, label: 'Strength' },
    dex: { default: 10, label: 'Dexterity' },
    con: { default: 10, label: 'Constitution' },
    int: { default: 10, label: 'Intelligence' },
    wis: { default: 10, label: 'Wisdom' },
    cha: { default: 10, label: 'Charisma' },
    hd: { default: 8, label: 'Hit Die' },
    base_ac: { default: 10, label: 'Base AC' },
    base_speed: { default: 6, label: 'Speed (tiles)' },
  },

  /** Derived stats: formulas over attributes and other derived stats. */
  derived: {
    str_mod: 'floor((str - 10) / 2)',
    dex_mod: 'floor((dex - 10) / 2)',
    con_mod: 'floor((con - 10) / 2)',
    int_mod: 'floor((int - 10) / 2)',
    wis_mod: 'floor((wis - 10) / 2)',
    cha_mod: 'floor((cha - 10) / 2)',
    prof: '2 + floor((level - 1) / 4)',
    ac: 'base_ac + dex_mod',
    speed: 'base_speed',
    max_hp: 'hd + (level - 1) * (floor(hd / 2) + 1) + con_mod * level',
    max_mp: 'max(0, max(int_mod, wis_mod) * 2 + level)',
    // weapon helpers: finesse weapons use the better of STR and DEX
    atk_mod: "self.equipped('weapon').finesse || self.equipped('weapon').ranged ? max(str_mod, dex_mod) : str_mod",
    atk_bonus: 'prof + atk_mod',
    spell_bonus: 'prof + max(int_mod, wis_mod)',
    spell_dc: '8 + spell_bonus',
  },

  resources: {
    hp: { max: 'max_hp', min: 0 },
    mp: { max: 'max_mp', min: 0 },
  },
  damageResource: 'hp',
  defeated: 'self.hp <= 0',

  /** Optional global damage hook. `amount`, `target`, `damageType` are in scope. */
  damageFormula: "target.hasTag('resist_' + damageType) ? floor(amount / 2) : target.hasTag('vulnerable_' + damageType) ? amount * 2 : amount",

  slots: ['weapon', 'armor', 'shield', 'ring', 'amulet'],
  playerFaction: 'party',
  distance: 'chebyshev',

  // ------------------------------------------------------------ checks
  defaultCheck: 'attack',
  checks: {
    /** Attack roll vs a DC (pass dc: 'target.ac'). */
    attack: {
      defaults: { bonus: 0 },
      roll: '1d20 + bonus',
      target: 'dc',
      compare: '>=',
      critical: 'natural == 20',
      fumble: 'natural == 1',
    },
    /** Ability or skill check: params { stat: 'str', dc: 12, bonus? } */
    skill: {
      defaults: { bonus: 0, dc: 10 },
      roll: "1d20 + self.stat(stat + '_mod') + bonus",
      target: 'dc',
    },
    /** Saving throw: identical maths, but its own name lets content and plugins treat it differently. */
    save: {
      defaults: { bonus: 0, dc: 10 },
      roll: "1d20 + self.stat(stat + '_mod') + bonus",
      target: 'dc',
    },
    /** Advantage: roll two d20s and keep the highest. */
    skill_adv: {
      defaults: { bonus: 0, dc: 10 },
      roll: "2d20kh1 + self.stat(stat + '_mod') + bonus",
      target: 'dc',
    },
  },

  // ------------------------------------------------------------ combat
  combat: {
    initiative: '1d20 + self.dex_mod',
    initiativeMode: 'individual',
    turn: { action: 1, bonus: 1, move: 'self.speed' },
    movePool: 'move',
    canAct: "!self.hasTag('incapacitated')",
  },

  progression: {
    xpTable: [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000],
    maxLevel: 10,
    onLevelUp: [{ type: 'log', text: '{self.name} feels stronger.' }],
  },

  // ------------------------------------------------------------ shared content
  defaultActions: ['attack', 'dodge'],

  actions: {
    attack: {
      name: 'Attack',
      target: 'enemy',
      cost: { action: 1 },
      range: "self.equipped('weapon').range || 1",
      check: { id: 'attack', bonus: 'self.atk_bonus', dc: 'target.ac' },
      on: {
        success: [{ type: 'damage', amount: "max(1, roll(self.equipped('weapon').damage || '1d2') + self.atk_mod)", damageType: 'physical' }],
        critical: [{ type: 'damage', amount: "max(1, roll(self.equipped('weapon').damage || '1d2') * 2 + self.atk_mod)", damageType: 'physical' }],
      },
      ai: { priority: 1 },
    },
    dodge: {
      name: 'Dodge',
      target: 'self',
      cost: { action: 1 },
      effects: [{ type: 'applyCondition', condition: 'dodging', on: 'self' }],
      ai: { use: false },
    },
  },

  conditions: {
    dodging: { name: 'dodging', duration: 1, tickOn: 'turnStart', modifiers: { ac: 4 } },
    poisoned: {
      name: 'poisoned', duration: 3,
      modifiers: { atk_bonus: -2 },
      onTurnStart: [{ type: 'damage', amount: '1d4', damageType: 'poison', on: 'self' }],
    },
    stunned: { name: 'stunned', duration: 1, tags: ['incapacitated'], modifiers: { ac: -2 } },
    blessed: { name: 'blessed', duration: 10, modifiers: { atk_bonus: '1d4' } },
  },
};
