/**
 * Lantern 2d6: a narrative-leaning 2d6 ruleset where a weak hit succeeds at a cost.
 *
 * - Four stats from -1 to +3, rolled as 2d6 + stat.
 * - 10+ is a strong hit, 7-9 a weak hit (success at a cost), 6- a miss.
 * - Harm is small numbers; armor subtracts from incoming harm.
 * - Sides take turns (the whole party, then all enemies).
 *
 * It runs on the same engine as d20.js. Only data differs.
 */
export default {
  id: '2d6',
  name: 'Lantern 2d6',
  dice: ['d6'],

  attributes: {
    might: { default: 0 },
    grace: { default: 0 },
    wits: { default: 0 },
    heart: { default: 0 },
    toughness: { default: 6 },
    armor: { default: 0 },
    harm_dealt: { default: 2 },
  },
  derived: {
    speed: '4 + max(0, grace)',
  },
  resources: {
    hp: { max: 'toughness', min: 0 },
    hope: { max: '3 + max(0, heart)', min: 0 },
  },
  damageResource: 'hp',
  defeated: 'self.hp <= 0',
  damageFormula: 'max(0, amount - target.armor)',
  slots: ['weapon', 'armor', 'trinket'],
  distance: 'manhattan',

  defaultCheck: 'move',
  checks: {
    move: {
      defaults: { bonus: 0, stat: 'might' },
      roll: '2d6 + self.stat(stat) + bonus',
      bands: [
        { min: 10, outcome: 'strong', success: true },
        { min: 7, outcome: 'weak', success: true },
        { outcome: 'miss', success: false },
      ],
    },
  },

  combat: {
    initiative: '0',
    initiativeMode: 'side',
    firstSide: 'party',
    turn: { action: 1, move: 'self.speed' },
    movePool: 'move',
  },

  progression: {
    // every 5 XP marks a level
    xpForLevel: 'level * 5 - 5',
    onLevelUp: [{ type: 'attribute', attribute: 'toughness', amount: 1, on: 'self' }],
  },

  defaultActions: ['strike', 'take_a_breath'],
  actions: {
    strike: {
      name: 'Strike',
      target: 'enemy',
      cost: { action: 1 },
      check: { id: 'move', stat: 'might' },
      on: {
        strong: [{ type: 'damage', amount: "self.harm_dealt + (self.equipped('weapon').harm || 0)" }],
        // weak hit: you deal harm but take some back. That cost is the heart of 2d6 play.
        weak: [
          { type: 'damage', amount: "self.harm_dealt + (self.equipped('weapon').harm || 0)" },
          { type: 'damage', amount: 'target.harm_dealt', on: 'self' },
        ],
        miss: [{ type: 'damage', amount: 'target.harm_dealt', on: 'self' }],
      },
      ai: { priority: 1 },
    },
    take_a_breath: {
      name: 'Take a Breath',
      target: 'self',
      cost: { action: 1, hope: 1 },
      effects: [{ type: 'heal', amount: '1d3', on: 'self' }],
      ai: { priority: 2, when: 'self.hp <= 2' },
    },
  },
};
