/**
 * d20 Basic: the smallest useful d20 ruleset, as a starting point for your own.
 *
 * Six attributes that are the bonus you add (might, agility, vigor, wits,
 * will, charm), a training bonus, defense, d20 attack rolls with natural 20
 * criticals, saves, and an action / quick action / move turn economy.
 *
 * Copy this file and change anything: the engine core reads all of it as data.
 * For the full-featured version see heroic.js.
 */
export default {
  id: 'd20',
  name: 'd20 Basic',
  dice: ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'],

  // ------------------------------------------------------------ character model
  attributes: {
    might: { default: 0, label: 'Might' },
    agility: { default: 0, label: 'Agility' },
    vigor: { default: 0, label: 'Vigor' },
    wits: { default: 0, label: 'Wits' },
    will: { default: 0, label: 'Will' },
    charm: { default: 0, label: 'Charm' },
    life_die: { default: 8, label: 'Life die' },
    base_defense: { default: 10, label: 'Base defense' },
    base_speed: { default: 6, label: 'Speed (tiles)' },
  },

  /** Derived stats: formulas over attributes and other derived stats. */
  derived: {
    training: '2 + floor((level - 1) / 4)',
    defense: 'base_defense + agility',
    speed: 'base_speed',
    max_hp: 'life_die + (level - 1) * (floor(life_die / 2) + 1) + vigor * level',
    max_mp: 'max(0, max(wits, will) * 2 + level)',
    // light and ranged weapons use the better of might and agility
    atk_mod: "self.equipped('weapon').light || self.equipped('weapon').ranged ? max(might, agility) : might",
    atk_bonus: 'training + atk_mod',
    power_bonus: 'training + max(wits, will)',
    power_dc: '8 + power_bonus',
  },

  resources: {
    hp: { max: 'max_hp', min: 0 },
    mp: { max: 'max_mp', min: 0 },
  },
  damageResource: 'hp',
  defeated: 'self.hp <= 0',

  /** Optional global damage hook. `amount`, `target`, `damageType` are in scope. */
  damageFormula: "target.hasTag('resist_' + damageType) ? floor(amount / 2) : target.hasTag('weak_' + damageType) ? amount * 2 : amount",

  slots: ['weapon', 'armor', 'shield', 'ring', 'amulet'],
  playerFaction: 'party',
  distance: 'chebyshev',

  // ------------------------------------------------------------ checks
  defaultCheck: 'attack',
  checks: {
    /** Attack roll vs a target number (pass dc: 'target.defense'). */
    attack: {
      defaults: { bonus: 0 },
      roll: '1d20 + bonus',
      target: 'dc',
      compare: '>=',
      critical: 'natural == 20',
      fumble: 'natural == 1',
    },
    /** Attribute check: params { stat: 'might', dc: 12, bonus? } */
    skill: {
      defaults: { bonus: 0, dc: 10 },
      roll: '1d20 + self.stat(stat) + bonus',
      target: 'dc',
    },
    /** Save: the same maths, but its own name lets content and plugins treat it differently. */
    save: {
      defaults: { bonus: 0, dc: 10 },
      roll: '1d20 + self.stat(stat) + bonus',
      target: 'dc',
    },
    /** Edge: roll two d20s and keep the best. */
    skill_edge: {
      defaults: { bonus: 0, dc: 10 },
      roll: '2d20kh1 + self.stat(stat) + bonus',
      target: 'dc',
    },
  },

  // ------------------------------------------------------------ combat
  combat: {
    initiative: '1d20 + self.agility',
    initiativeMode: 'individual',
    turn: { action: 1, bonus: 1, move: 'self.speed' },
    movePool: 'move',
    canAct: "!self.hasTag('incapacitated')",
  },

  progression: {
    xpTable: [0, 250, 750, 1500, 2500, 4000, 6000, 8500, 11500, 15000],
    maxLevel: 10,
    onLevelUp: [{ type: 'log', text: '{self.name} feels stronger.' }],
  },

  // ------------------------------------------------------------ shared content
  defaultActions: ['attack', 'guard'],

  actions: {
    attack: {
      name: 'Attack',
      target: 'enemy',
      cost: { action: 1 },
      range: "self.equipped('weapon').range || 1",
      check: { id: 'attack', bonus: 'self.atk_bonus', dc: 'target.defense' },
      on: {
        success: [{ type: 'damage', amount: "max(1, roll(self.equipped('weapon').damage || '1d2') + self.atk_mod)", damageType: 'physical' }],
        critical: [{ type: 'damage', amount: "max(1, roll(self.equipped('weapon').damage || '1d2') * 2 + self.atk_mod)", damageType: 'physical' }],
      },
      ai: { priority: 1 },
    },
    guard: {
      name: 'Guard',
      target: 'self',
      cost: { action: 1 },
      effects: [{ type: 'applyCondition', condition: 'guarding', on: 'self' }],
      ai: { use: false },
    },
  },

  conditions: {
    guarding: { name: 'guarding', duration: 1, tickOn: 'turnStart', modifiers: { defense: 4 } },
    poisoned: {
      name: 'poisoned', duration: 3,
      modifiers: { atk_bonus: -2 },
      onTurnStart: [{ type: 'damage', amount: '1d4', damageType: 'poison', on: 'self' }],
    },
    stunned: { name: 'stunned', duration: 1, tags: ['incapacitated'], modifiers: { defense: -2 } },
    inspired: { name: 'inspired', duration: 10, modifiers: { atk_bonus: '1d4' } },
  },
};
