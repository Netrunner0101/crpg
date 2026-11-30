/**
 * 5e SRD: fifth-edition rules from the System Reference Document 5.1.
 *
 * Implemented:
 *   - six abilities, proficiency bonus, 18 skills (proficiency and expertise),
 *     saving-throw proficiencies
 *   - AC from armor (base + capped DEX) plus shield, or a fixed monster AC
 *   - advantage and disadvantage (2d20 keep high/low) from conditions, Pack Tactics,
 *     ranged attacks in melee, Dodge...
 *   - critical hits double the damage dice; natural 1 always misses
 *   - action / bonus action / movement / reaction economy, with opportunity
 *     attacks, Dash, Disengage and Dodge
 *   - SRD conditions: blinded, frightened, grappled, incapacitated, invisible,
 *     paralyzed, poisoned, prone, restrained, stunned, unconscious
 *   - damage types with resistance, vulnerability and immunity
 *   - 0 HP: monsters die; player characters fall and make death saving throws
 *   - concentration (CON save when damaged; one concentration spell at a time)
 *   - spell slots (levels 1-2), cantrips that scale, short and long rests, hit dice
 *   - XP split among the party, with the SRD level table
 *
 * CRPG conveniences (change them below if you prefer):
 *   - after a won fight, downed but living characters wake up with 1 HP
 *   - enemies don't attack characters who are already down
 *
 * ------------------------------------------------------------------------
 * This work includes material taken from the System Reference Document 5.1
 * ("SRD 5.1") by Wizards of the Coast LLC and available at
 * https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1
 * is licensed under the Creative Commons Attribution 4.0 International
 * License available at https://creativecommons.org/licenses/by/4.0/legalcode.
 * ------------------------------------------------------------------------
 */

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export const SKILLS = {
  athletics: 'str',
  acrobatics: 'dex', sleight_of_hand: 'dex', stealth: 'dex',
  arcana: 'int', history: 'int', investigation: 'int', nature: 'int', religion: 'int',
  animal_handling: 'wis', insight: 'wis', medicine: 'wis', perception: 'wis', survival: 'wis',
  deception: 'cha', intimidation: 'cha', performance: 'cha', persuasion: 'cha',
};

// ---------------------------------------------------------------- derived stats
const derived = {
  prof: 'prof_bonus > 0 ? prof_bonus : 2 + floor((level - 1) / 4)',
  speed: "self.hasTag('speed_zero') ? 0 : base_speed",
  max_hp: 'fixed_hp > 0 ? fixed_hp : hd + (level - 1) * (floor(hd / 2) + 1) + con_mod * level',
  ac: "(fixed_ac > 0 ? fixed_ac : self.equipped('armor') ? self.equipped('armor').armorBase + min(dex_mod, self.equipped('armor').maxDex ?? 99) : 10 + dex_mod) + (self.equipped('shield').armorBonus ?? 0)",
  // weapons: finesse and ranged weapons may use DEX
  atk_mod: "self.equipped('weapon').finesse || self.equipped('weapon').ranged ? max(str_mod, dex_mod) : str_mod",
  atk_bonus: 'prof + atk_mod',
  crit_range: '20',
  spell_mod: "self.hasTag('caster_int') ? int_mod : self.hasTag('caster_wis') ? wis_mod : self.hasTag('caster_cha') ? cha_mod : 0",
  spell_attack: 'prof + spell_mod',
  spell_dc: '8 + prof + spell_mod',
  passive_perception: '10 + perception',
  // full-caster spell slots for levels 1-5 (extend for higher levels)
  max_slot_1: "self.hasTag('full_caster') ? (level >= 3 ? 4 : level + 1) : 0",
  max_slot_2: "self.hasTag('full_caster') ? (level >= 4 ? 3 : level >= 3 ? 2 : 0) : 0",
};
for (const a of ABILITIES) {
  derived[`${a}_mod`] = `floor((${a} - 10) / 2)`;
  derived[`save_${a}`] = `${a}_mod + (self.hasTag('save_${a}') ? prof : 0)`;
}
for (const [skill, a] of Object.entries(SKILLS)) {
  derived[skill] = `${a}_mod + (self.hasTag('expert_${skill}') ? prof * 2 : self.hasTag('prof_${skill}') ? prof : 0)`;
}

// ---------------------------------------------------------------- shared formulas
/** Pick 2d20kh1 / 2d20kl1 / 1d20 from `advantage` and `disadvantage` counts. */
const D20 = '(advantage > 0 && disadvantage == 0 ? 2d20kh1 : disadvantage > 0 && advantage == 0 ? 2d20kl1 : 1d20)';
const WEAPON_DIE = "(self.equipped('weapon').damage ?? '1d1')";
const WEAPON_TYPE = "self.equipped('weapon').damageType ?? 'bludgeoning'";

/** Sneak Attack: once per turn, with advantage or an ally next to the target. */
const SNEAK_ATTACK = {
  type: 'if',
  cond: "self.hasTag('sneak_attack') && !self.hasCondition('sneak_used') && (self.equipped('weapon').finesse || self.equipped('weapon').ranged) && ((check.vars.advantage > 0 && check.vars.disadvantage == 0) || alliesNear(self, target) > 0)",
  then: [
    { type: 'damage', amount: "dice(ceil(self.level / 2) * (outcome == 'critical' ? 2 : 1), 6)", damageType: WEAPON_TYPE },
    { type: 'applyCondition', condition: 'sneak_used', on: 'self' },
  ],
};

const weaponHit = (extra = []) => ({
  success: [{ type: 'damage', amount: `max(1, roll(${WEAPON_DIE}) + self.atk_mod)`, damageType: WEAPON_TYPE }, SNEAK_ATTACK, ...extra],
  critical: [{ type: 'damage', amount: `max(1, roll(${WEAPON_DIE}) + roll(${WEAPON_DIE}) + self.atk_mod)`, damageType: WEAPON_TYPE }, SNEAK_ATTACK, ...extra],
});

/** Death saves for characters at 0 HP. */
const DEATH_SAVES = [{
  type: 'if',
  cond: "self.controller == 'player' && !self.hasTag('dead') && !self.hasTag('stable')",
  then: [
    {
      type: 'check', check: 'death_save', who: 'self',
      on: {
        critical: [{ type: 'heal', amount: '1', on: 'self' }, { type: 'log', text: '{self.name} surges back to consciousness!' }],
        success: [{ type: 'attribute', attribute: 'death_successes', amount: 1, on: 'self' }],
        failure: [{ type: 'attribute', attribute: 'death_failures', amount: 1, on: 'self' }],
        fumble: [{ type: 'attribute', attribute: 'death_failures', amount: 2, on: 'self' }],
      },
    },
    { type: 'script', script: 'srd5e.deathCheck' },
  ],
}];

export default {
  id: 'srd5e',
  name: '5e SRD',
  description: 'Fifth-edition rules from the SRD 5.1 (CC-BY-4.0).',

  attributes: {
    str: { default: 10 }, dex: { default: 10 }, con: { default: 10 },
    int: { default: 10 }, wis: { default: 10 }, cha: { default: 10 },
    hd: { default: 8, label: 'Hit die' },
    fixed_hp: { default: 0, label: 'Monster HP (0 = from hit dice)' },
    fixed_ac: { default: 0, label: 'Monster AC (0 = from armor)' },
    prof_bonus: { default: 0, label: 'Proficiency override (monsters)' },
    base_speed: { default: 6, label: 'Speed in 5-ft squares (30 ft)' },
    blessing: { default: 0 },
    death_successes: { default: 0 },
    death_failures: { default: 0 },
  },
  derived,

  resources: {
    hp: { max: 'max_hp', min: 0, refresh: 'long' },
    hit_dice: { max: 'level', min: 0 },
    slot_1: { max: 'max_slot_1', min: 0, refresh: 'long' },
    slot_2: { max: 'max_slot_2', min: 0, refresh: 'long' },
    second_wind: { max: "self.hasTag('fighter') ? 1 : 0", min: 0, refresh: 'short' },
    action_surge: { max: "self.hasTag('fighter') && level >= 2 ? 1 : 0", min: 0, refresh: 'short' },
  },
  damageResource: 'hp',
  defeated: 'self.hp <= 0',
  damageFormula: "target.hasTag('immune_' + damageType) ? 0 : target.hasTag('resist_' + damageType) ? floor(amount / 2) : target.hasTag('vuln_' + damageType) ? amount * 2 : amount",
  slots: ['weapon', 'armor', 'shield', 'ring', 'amulet'],
  playerFaction: 'party',
  distance: 'chebyshev',
  xpShare: 'split',

  defaultCheck: 'attack',
  checks: {
    /** Attack roll. Params: bonus, dc (target AC), ranged, adv, dis. */
    attack: {
      defaults: { bonus: 0, adv: 0, dis: 0, ranged: false, target: null, self: null },
      let: {
        advantage: "adv + (self && self.hasTag('adv_attacks') ? 1 : 0) + (target && target.hasTag('attackers_adv') ? 1 : 0) + (target && !ranged && target.hasTag('attackers_adv_melee') ? 1 : 0) + (self && target && self.hasTag('pack_tactics') && alliesNear(self, target) > 0 ? 1 : 0)",
        disadvantage: "dis + (self && self.hasTag('dis_attacks') ? 1 : 0) + (target && target.hasTag('attackers_dis') ? 1 : 0) + (target && ranged && target.hasTag('attackers_dis_ranged') ? 1 : 0) + (self && ranged && foesAdjacent(self) > 0 ? 1 : 0)",
      },
      roll: `${D20} + bonus + (self.blessing ?? 0)`,
      target: 'dc',
      critical: "natural >= (self.crit_range ?? 20) || (!ranged && target && target.hasTag('auto_crit_melee') && total >= vs)",
      fumble: 'natural == 1',
    },
    /** Ability check / skill check. Params: skill ('persuasion', 'athletics', or 'str_mod'), dc. */
    skill: {
      defaults: { bonus: 0, dc: 10, adv: 0, dis: 0, skill: 'perception' },
      let: { advantage: 'adv', disadvantage: "dis + (self.hasTag('dis_checks') ? 1 : 0)" },
      roll: `${D20} + self.stat(skill) + bonus`,
      target: 'dc',
    },
    /** Saving throw. Params: stat ('dex'), dc. */
    save: {
      defaults: { bonus: 0, dc: 10, adv: 0, dis: 0, stat: 'dex' },
      let: {
        advantage: "adv + (stat == 'dex' && self.hasTag('adv_dex_saves') ? 1 : 0)",
        disadvantage: "dis + (stat == 'dex' && self.hasTag('dis_dex_saves') ? 1 : 0)",
      },
      roll: `${D20} + self.stat('save_' + stat) + bonus + self.blessing`,
      target: 'dc',
      outcome: "(stat == 'str' || stat == 'dex') && self.hasTag('fail_str_dex_saves') ? 'failure' : outcome",
    },
    death_save: {
      roll: '1d20',
      bands: [
        { min: 20, outcome: 'critical', success: true },
        { min: 10, outcome: 'success', success: true },
        { min: 2, outcome: 'failure' },
        { outcome: 'fumble' },
      ],
    },
  },

  combat: {
    initiative: '1d20 + self.dex_mod',
    initiativeMode: 'individual',
    turn: { action: 1, bonus: 1, move: 'self.speed', reaction: 1 },
    movePool: 'move',
    canAct: "!self.hasTag('incapacitated')",
    targetPriority: 'target.hp',
    onDefeatedTurn: DEATH_SAVES,
    afterCombat: [{ type: 'script', script: 'srd5e.afterCombat' }],
  },

  rests: {
    short: { label: 'short', effects: [{ type: 'script', script: 'srd5e.spendHitDice' }] },
    long: { label: 'long', includes: ['short'], effects: [{ type: 'script', script: 'srd5e.longRest' }] },
  },

  progression: {
    xpTable: [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000],
    maxLevel: 20,
    onLevelUp: [{ type: 'log', text: '{self.name} can now take {self.level} hit dice.' }],
  },

  ui: {
    bars: [{ label: 'HP', value: 'self.hp', max: 'self.hp_max' }],
    stats: [
      { label: 'AC', value: 'self.ac' },
      { label: 'Slots', value: "self.slot_1 + (self.slot_2_max > 0 ? '+' + self.slot_2 : '')", if: 'self.slot_1_max > 0' },
      { label: 'Death saves', value: "self.death_successes + '✓ ' + self.death_failures + '✗'", if: "self.hp <= 0 && self.controller == 'player'" },
    ],
    hurt: 'self.hp <= self.hp_max / 3',
  },

  // ------------------------------------------------------------ actions everyone has
  defaultActions: ['attack', 'dash', 'disengage', 'dodge'],
  actions: {
    attack: {
      name: 'Attack', target: 'enemy', cost: { action: 1 },
      range: "self.equipped('weapon').range ?? 1",
      check: { id: 'attack', bonus: 'self.atk_bonus', dc: 'target.ac', ranged: "self.equipped('weapon').ranged ?? false" },
      on: weaponHit(),
      ai: { priority: 1 },
    },
    opportunity_attack: {
      name: 'Opportunity Attack', target: 'enemy', range: 1,
      check: { id: 'attack', bonus: 'self.atk_bonus', dc: 'target.ac', ranged: false },
      on: weaponHit(),
      ai: { use: false },
    },
    dash: {
      name: 'Dash', target: 'self', cost: { action: 1 },
      effects: [{ type: 'pool', pool: 'move', amount: 'self.speed', on: 'self' }],
      ai: { use: false },
    },
    disengage: {
      name: 'Disengage', target: 'self', cost: { action: 1 },
      effects: [{ type: 'applyCondition', condition: 'disengaged', on: 'self' }],
      ai: { use: false },
    },
    dodge: {
      name: 'Dodge', target: 'self', cost: { action: 1 },
      effects: [{ type: 'applyCondition', condition: 'dodging', on: 'self' }],
      ai: { use: false },
    },

    // ---------------- class features (SRD)
    second_wind: {
      name: 'Second Wind', target: 'self', cost: { bonus: 1, second_wind: 1 },
      requires: 'self.hp < self.hp_max',
      effects: [{ type: 'heal', amount: '1d10 + self.level', on: 'self' }],
      ai: { priority: 5, when: 'self.hp <= self.hp_max / 2' },
    },
    action_surge: {
      name: 'Action Surge', target: 'self', cost: { action_surge: 1 },
      effects: [{ type: 'pool', pool: 'action', amount: 1, on: 'self' }, { type: 'log', text: '{self.name} surges into action!' }],
      ai: { priority: 0 },
    },
    cunning_dash: {
      name: 'Cunning Action: Dash', target: 'self', cost: { bonus: 1 }, requires: "self.hasTag('rogue') && self.level >= 2",
      effects: [{ type: 'pool', pool: 'move', amount: 'self.speed', on: 'self' }], ai: { use: false },
    },
    cunning_disengage: {
      name: 'Cunning Action: Disengage', target: 'self', cost: { bonus: 1 }, requires: "self.hasTag('rogue') && self.level >= 2",
      effects: [{ type: 'applyCondition', condition: 'disengaged', on: 'self' }], ai: { use: false },
    },

    // ---------------- spells (SRD)
    fire_bolt: {
      name: 'Fire Bolt', school: 'evocation', level: 0, target: 'enemy', range: 24, cost: { action: 1 },
      check: { id: 'attack', bonus: 'self.spell_attack', dc: 'target.ac', ranged: true },
      on: {
        success: [{ type: 'damage', amount: 'dice(self.level >= 17 ? 4 : self.level >= 11 ? 3 : self.level >= 5 ? 2 : 1, 10)', damageType: 'fire' }],
        critical: [{ type: 'damage', amount: 'dice((self.level >= 17 ? 4 : self.level >= 11 ? 3 : self.level >= 5 ? 2 : 1) * 2, 10)', damageType: 'fire' }],
      },
      ai: { priority: 2 },
    },
    sacred_flame: {
      name: 'Sacred Flame', school: 'evocation', level: 0, target: 'enemy', range: 12, cost: { action: 1 },
      check: { id: 'save', roller: 'target', stat: 'dex', dc: 'self.spell_dc' },
      on: { failure: [{ type: 'damage', amount: 'dice(self.level >= 17 ? 4 : self.level >= 11 ? 3 : self.level >= 5 ? 2 : 1, 8)', damageType: 'radiant' }] },
      ai: { priority: 2 },
    },
    magic_missile: {
      name: 'Magic Missile', school: 'evocation', level: 1, target: 'enemy', range: 24, cost: { action: 1, slot_1: 1 },
      effects: [{ type: 'damage', amount: '3d4 + 3', damageType: 'force' }],
      ai: { priority: 3, when: 'self.slot_1 >= 2' },
    },
    burning_hands: {
      name: 'Burning Hands', school: 'evocation', level: 1, target: 'area', range: 2, area: { radius: 1 }, cost: { action: 1, slot_1: 1 },
      check: { id: 'save', roller: 'target', stat: 'dex', dc: 'self.spell_dc' },
      on: { failure: [{ type: 'damage', amount: '3d6', damageType: 'fire' }], success: [{ type: 'damage', amount: 'floor(3d6 / 2)', damageType: 'fire' }] },
      ai: { priority: 4, when: 'self.slot_1 >= 1 && foesAdjacent(self) >= 2' },
    },
    cure_wounds: {
      name: 'Cure Wounds', school: 'evocation', level: 1, target: 'ally', range: 1, cost: { action: 1, slot_1: 1 },
      targetDefeated: 'also', targetIf: "target.hp < target.hp_max && !target.hasTag('dead') && !target.hasTag('construct')",
      effects: [{ type: 'heal', amount: '1d8 + self.spell_mod' }],
      ai: { priority: 6 },
    },
    healing_word: {
      name: 'Healing Word', school: 'evocation', level: 1, target: 'ally', range: 12, cost: { bonus: 1, slot_1: 1 },
      targetDefeated: 'also', targetIf: "(target.hp <= 0 || target.hp <= target.hp_max / 3) && !target.hasTag('dead')",
      effects: [{ type: 'heal', amount: '1d4 + self.spell_mod' }],
      ai: { priority: 7 },
    },
    bless: {
      name: 'Bless', school: 'enchantment', level: 1, target: 'ally', range: 6, area: { radius: 2 }, cost: { action: 1, slot_1: 1 },
      concentration: true, targetIf: "!target.hasCondition('blessed')",
      effects: [{ type: 'applyCondition', condition: 'blessed', duration: 10 }],
      ai: { priority: 3, when: 'round <= 2 && self.slot_1 >= 2' },
    },
  },

  conditions: {
    // ---------------- SRD conditions, expressed as tags the checks understand
    blinded: { name: 'blinded', tags: ['dis_attacks', 'attackers_adv'] },
    frightened: { name: 'frightened', tags: ['dis_attacks', 'dis_checks'] },
    grappled: { name: 'grappled', tags: ['speed_zero'] },
    incapacitated: { name: 'incapacitated', tags: ['incapacitated'] },
    invisible: { name: 'invisible', tags: ['adv_attacks', 'attackers_dis'] },
    paralyzed: { name: 'paralyzed', tags: ['incapacitated', 'speed_zero', 'fail_str_dex_saves', 'attackers_adv', 'auto_crit_melee'] },
    poisoned: { name: 'poisoned', tags: ['dis_attacks', 'dis_checks'] },
    prone: {
      name: 'prone', tags: ['dis_attacks', 'attackers_adv_melee', 'attackers_dis_ranged'],
      // standing up costs half your movement
      onTurnStart: [{ type: 'removeCondition', condition: 'prone', on: 'self' }, { type: 'pool', pool: 'move', amount: '-floor(self.speed / 2)', on: 'self' }],
      endsWithCombat: true,
    },
    restrained: { name: 'restrained', tags: ['speed_zero', 'attackers_adv', 'dis_attacks', 'dis_dex_saves'] },
    stunned: { name: 'stunned', tags: ['incapacitated', 'speed_zero', 'fail_str_dex_saves', 'attackers_adv'] },
    unconscious: { name: 'unconscious', tags: ['incapacitated', 'speed_zero', 'fail_str_dex_saves', 'attackers_adv', 'auto_crit_melee'] },

    // ---------------- action & spell effects
    dodging: { name: 'dodging', duration: 1, tickOn: 'turnStart', tags: ['attackers_dis', 'adv_dex_saves'], endsWithCombat: true },
    disengaged: { name: 'disengaged', duration: 1, tickOn: 'turnEnd', tags: ['no_opportunity'], endsWithCombat: true },
    sneak_used: { name: 'sneak attack used', duration: 1, tickOn: 'turnStart', endsWithCombat: true },
    blessed: { name: 'blessed', duration: 10, concentration: true, modifiers: { blessing: '1d4' }, endsWithCombat: true },
  },

  // ------------------------------------------------------------ JS rules hooks
  install(engine) {
    const near = (a, b) => a.position && b.position && a.position.map === b.position.map && engine.world.distance(a.position, b.position) <= 1;
    const hostile = (a, b) => (engine.combat ? engine.combat.isHostile(a, b) : a.faction !== b.faction);
    const living = () => (engine.combat ? engine.combat.combatants : engine.world.entitiesOnMap()).filter((e) => !e.isDefeated);

    /** Creatures on the attacker's side standing next to the target (Pack Tactics, Sneak Attack). */
    engine.functions.alliesNear = (self, target) => living().filter((e) => e !== self && e !== target && !hostile(e, self) && near(e, target)).length;
    /** Hostile creatures adjacent to `self` (ranged attacks in melee have disadvantage). */
    engine.functions.foesAdjacent = (self) => living().filter((e) => hostile(e, self) && near(e, self)).length;

    // ---- death & dying
    engine.scripts.define('srd5e.deathCheck', (eng, ctx) => {
      const pc = ctx.self;
      if (pc.attributes.death_failures >= 3) {
        pc.tags.add('dead');
        eng.log(`${pc.name} has died.`, 'damage');
      } else if (pc.attributes.death_successes >= 3) {
        pc.tags.add('stable');
        eng.log(`${pc.name} is stable.`, 'heal');
      }
    });
    const resetDeathSaves = (e) => {
      e.attributes.death_successes = 0;
      e.attributes.death_failures = 0;
      e.tags.delete('stable');
    };
    engine.events.on('heal', (p) => { if (p.before <= 0 && p.target.resources.hp > 0) resetDeathSaves(p.target); });
    engine.events.on('damage:after', (p) => {
      const t = p.target;
      if (t.controller !== 'player' || p.amount <= 0) return;
      if (t.resources.hp > 0) return;
      // massive damage: leftover damage of at least your max HP kills outright
      if (p.amount - p.before >= t.resourceMax('hp') && p.before > 0) {
        t.tags.add('dead');
        engine.log(`${t.name} is killed outright!`, 'damage');
      } else if (p.before <= 0) {
        // hit while already down: one failed death save (two on a critical)
        t.attributes.death_failures += p.outcome === 'critical' ? 2 : 1;
        engine.scripts.get('srd5e.deathCheck')(engine, { self: t });
      } else {
        engine.log(`${t.name} falls unconscious!`, 'damage');
      }
    });

    // ---- concentration
    const concentrationOf = (caster) => {
      const out = [];
      for (const e of engine.entities.values()) {
        for (const c of e.conditions) if (c.source === caster.id && engine.conditions.tryGet(c.id)?.concentration) out.push([e, c.id]);
      }
      return out;
    };
    const dropConcentration = (caster, why) => {
      const list = concentrationOf(caster);
      if (!list.length) return;
      engine.log(`${caster.name} loses concentration${why ? ` (${why})` : ''}.`, 'condition');
      for (const [e, id] of list) engine.removeCondition(e, id);
    };
    engine.events.on('action:before', (p) => { if (p.action.concentration) dropConcentration(p.actor, 'new spell'); });
    engine.events.on('damage:after', (p) => {
      if (p.amount <= 0 || !concentrationOf(p.target).length) return;
      if (p.target.isDefeated) return dropConcentration(p.target, 'down');
      const r = engine.check('save', { self: p.target, stat: 'con', dc: Math.max(10, Math.floor(p.amount / 2)) });
      if (!r.success) dropConcentration(p.target, 'failed CON save');
    });

    // ---- opportunity attacks: leaving an enemy's reach provokes
    // (checked just before the move, while the mover is still in reach)
    engine.events.on('move:before', (p) => {
      const { entity, from, to } = p;
      const combat = engine.combat;
      if (!combat || !combat.combatants.includes(entity) || entity.hasTag('no_opportunity')) return;
      for (const r of combat.combatants) {
        if (r === entity || r.isDefeated || !combat.isHostile(r, entity) || r.hasTag('incapacitated') || !r.position) continue;
        const wasNear = engine.world.distance(r.position, from) <= 1;
        const stillNear = engine.world.distance(r.position, to) <= 1;
        if (wasNear && !stillNear && !entity.isDefeated) combat.react(r, 'opportunity_attack', entity);
      }
      if (entity.isDefeated) p.cancel = true; // struck down before getting away
    });

    // ---- after the fight: downed (not dead) characters wake with 1 HP
    engine.scripts.define('srd5e.afterCombat', (eng, ctx) => {
      const m = ctx.self;
      if (m.resources.hp <= 0 && !m.hasTag('dead')) {
        m.resources.hp = 1;
        resetDeathSaves(m);
        eng.log(`${m.name} comes to, battered but alive.`, 'heal');
      }
    });

    // ---- rests
    engine.scripts.define('srd5e.spendHitDice', (eng, ctx) => {
      const m = ctx.self;
      // spend hit dice until at 75% HP or out of dice
      while (m.resources.hp < m.resourceMax('hp') * 0.75 && m.resources.hit_dice > 0 && !m.hasTag('dead')) {
        m.resources.hit_dice -= 1;
        const healed = Math.max(1, eng.eval(`1d${m.attributes.hd} + self.con_mod`, { self: m }));
        m.resources.hp = Math.min(m.resourceMax('hp'), Math.max(0, m.resources.hp) + healed);
      }
    });
    engine.scripts.define('srd5e.longRest', (eng, ctx) => {
      const m = ctx.self;
      m.resources.hp = m.resourceMax('hp');
      m.resources.hit_dice = Math.min(m.resourceMax('hit_dice'), m.resources.hit_dice + Math.max(1, Math.floor(m.level / 2)));
      resetDeathSaves(m);
    });
  },
};
