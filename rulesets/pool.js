/**
 * Dice Pool d6: an original, narrative-leaning d6 pool ruleset for this engine.
 *
 * How it plays:
 *   - 12 skills rated 0-4, in three groups: Body (fight, shoot, sneak, smash),
 *     Mind (notice, study, tinker, channel) and Heart (lead, charm, trick, bond).
 *     A group's rating is how many of its skills you have at least 1 in.
 *   - Roll as many d6 as your skill and keep the highest:
 *     6 = strong hit, 4-5 = partial (it works, but there is a cost),
 *     1-3 = miss, two or more 6s = critical. With 0 dice, roll 2d6 and keep the lowest.
 *   - Risk (safe / risky / dire) sets how bad the cost is.
 *     Impact (0-4) sets how much you get done.
 *   - Dig deep: +1 die for 2 strain. Help an ally: 1 strain, +1 die on their next roll.
 *   - Strain (8 boxes): when it overflows you are out of the fight and take a scar.
 *     4 scars and the character retires.
 *   - Wounds: light x2, serious x2, critical x1, then mortal. A full row
 *     pushes the wound up a row. Light wounds lower impact; serious wounds cost a die.
 *   - Armor boxes soak a wound; heroes Endure automatically (strain = 6 - highest die).
 *   - Progress clocks for tough foes and for healing during recovery.
 *   - XP from dire rolls; an advance every 5 XP.
 *
 * CRPG choices:
 *   - Foes don't roll. They close in, and the danger comes from the costs of
 *     *your* rolls. Risk grows when you are surrounded and drops at range.
 *   - Enduring is rolled automatically for serious wounds (see `autoEndure`).
 *
 * Copy this file to make your own pool system.
 */

export const GROUPS = {
  body: ['fight', 'shoot', 'sneak', 'smash'],
  mind: ['notice', 'study', 'tinker', 'channel'],
  heart: ['lead', 'charm', 'trick', 'bond'],
};

const attributes = {
  wound1: { default: 0, label: 'Light wounds (2 boxes)' },
  wound2: { default: 0, label: 'Serious wounds (2 boxes)' },
  wound3: { default: 0, label: 'Critical wound (1 box)' },
  wound4: { default: 0, label: 'Mortal wound' },
  scars: { default: 0 },
  out_at: { default: 3, label: 'Wound row that takes this creature out' },
  threat: { default: 2, label: 'Risk this foe brings: 1 safe, 2 risky, 3 dire' },
  tier: { default: 0, label: 'Scale/quality: lowers impact against it' },
  potency: { default: 0, label: 'Bonus impact (fine weapons, strong powers)' },
  help_dice: { default: 0 },
  base_speed: { default: 5 },
};
const derived = {
  speed: 'base_speed',
  wound_level: 'wound4 > 0 ? 4 : wound3 > 0 ? 3 : wound2 > 0 ? 2 : wound1 > 0 ? 1 : 0',
  dice_penalty: 'wound2 > 0 ? 1 : 0',   // serious wounds: -1 die
  impact_penalty: 'wound1 > 0 ? 1 : 0', // light wounds: lower impact
  out_threshold: "max(1, out_at + (self.controller == 'player' ? 0 : difficulty.enemyToughness ?? 0))",
  strain_boxes: '8',
};
for (const [group, list] of Object.entries(GROUPS)) {
  for (const s of list) attributes[s] = { default: 0 };
  derived[group] = list.map((s) => `(${s} > 0 ? 1 : 0)`).join(' + ');
}

/** The pool: skill + bonus dice + help - wounds. */
const POOL = 'max(0, self.stat(skill) + bonus + self.help_dice - self.dice_penalty)';
const ROLL_POOL = "pool > 0 ? roll(pool + 'd6kh1') : roll('2d6kl1')";
const BANDS = [
  { min: 6, outcome: 'strong', success: true },
  { min: 4, outcome: 'partial', success: true },
  { outcome: 'miss', success: false },
];
const CRIT = "pool > 0 && count(dice, 6) >= 2 ? 'critical' : outcome";

/** Risk = the foe's threat, worse for each extra adjacent foe, better at range. */
const RISK_MELEE = 'clamp(target.threat + foesAdjacent(self) - 1, 1, 3)';
const RISK_RANGED = 'clamp(target.threat + foesAdjacent(self) - (foesAdjacent(self) == 0 ? 1 : 0), 1, 3)';
const IMPACT = 'clamp(2 + self.potency - target.tier - self.impact_penalty, 0, 4)';

/** The cost of a partial or a miss: a wound as bad as the risk, dealt by the foe. */
const COST = { type: 'damage', on: 'self', from: 'target', amount: 'check.params.risk', group: 'body' };

const strike = ({ name, skill, range = 1, ranged = false, requires, extraImpact = 0, riskShift = 0, ai }) => ({
  name, target: 'enemy', range, cost: { action: 1 }, requires,
  check: {
    id: 'action', skill,
    risk: `clamp(${ranged ? RISK_RANGED : RISK_MELEE} + ${riskShift}, 1, 3)`,
    impact: `clamp(${IMPACT} + ${extraImpact}, 0, 5)`,
  },
  on: {
    critical: [{ type: 'damage', amount: 'check.params.impact + 1' }],
    strong: [{ type: 'damage', amount: 'check.params.impact' }],
    partial: [{ type: 'damage', amount: 'check.params.impact' }, COST],
    miss: [COST],
  },
  ai,
});

const WOUND_NAMES = ['no', 'light', 'serious', 'critical', 'mortal'];
const WOUND_BOXES = { 1: 2, 2: 2, 3: 1 };

// ---------------------------------------------------------------- creation kit
// Turns simple descriptions (src/create/Creator.js, the visual Creator) into pool data.

const ARMORY = {
  knife: { name: 'Knife', slot: 'weapon' },
  blade: { name: 'Blade', slot: 'weapon' },
  heavy_blade: { name: 'Heavy Blade', slot: 'weapon', modifiers: { potency: 1 } },
  fine_blade: { name: 'Fine Blade', slot: 'weapon', modifiers: { potency: 1 } },
  pistol: { name: 'Pistol', slot: 'weapon', ranged: true },
  rifle: { name: 'Rifle', slot: 'weapon', ranged: true, modifiers: { potency: 1 } },
  bow: { name: 'Bow', slot: 'weapon', ranged: true },
  focus_charm: { name: 'Focus Charm', slot: 'trinket' },
  armor: { name: 'Armor', slot: 'armor', armorBoxes: 1 },
  heavy_armor: { name: 'Heavy Armor', slot: 'armor', armorBoxes: 2 },
};

const ROLES = {
  brawler: { label: 'Brawler (fighter)', attributes: { fight: 2, smash: 1, lead: 1, charm: 1, sneak: 1, notice: 1 }, tags: ['brawler'],
    actions: ['smash', 'intimidate'], equipment: { weapon: 'heavy_blade', armor: 'armor' }, meta: { favored: ['fight', 'smash', 'lead', 'sneak'] } },
  marksman: { label: 'Marksman (ranged)', attributes: { shoot: 2, notice: 2, fight: 1, sneak: 1, bond: 1 }, tags: ['marksman'],
    actions: ['shoot'], equipment: { weapon: 'pistol' }, meta: { favored: ['shoot', 'notice', 'sneak'] } },
  shadow: { label: 'Shadow (stealth)', attributes: { trick: 2, sneak: 2, tinker: 1, notice: 1, fight: 1 }, tags: ['shadow'],
    actions: [], equipment: { weapon: 'fine_blade' }, meta: { favored: ['sneak', 'trick', 'fight'] } },
  talker: { label: 'Talker (social)', attributes: { charm: 2, bond: 2, trick: 1, sneak: 1, lead: 1 }, tags: ['talker'],
    actions: ['intimidate'], equipment: { weapon: 'blade' }, meta: { favored: ['charm', 'bond', 'lead'] } },
  adept: { label: 'Adept (mystic)', attributes: { channel: 2, study: 1, notice: 1, bond: 1, trick: 1, charm: 1 }, tags: ['adept'],
    actions: ['mind_bolt'], equipment: { weapon: 'blade', trinket: 'focus_charm' }, meta: { favored: ['channel', 'study', 'charm'] } },
  civilian: { label: 'Civilian (no role)', attributes: { bond: 1, charm: 1 }, tags: [] },
};

const TIERS = {
  minion: { label: 'Minion (out at any wound)', out_at: 1, threat: 1, tags: ['mook'] },
  normal: { label: 'Normal (out at a serious wound)', out_at: 2, threat: 2, tags: ['mook'] },
  elite: { label: 'Elite (out at a critical wound)', out_at: 3, threat: 2, tier: 1, tags: [] },
  boss: { label: 'Boss (progress clock)', out_at: 4, threat: 2, tags: ['boss'], clock: 6 },
};

const create = {
  classes: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.label])),
  tiers: Object.fromEntries(Object.entries(TIERS).map(([k, v]) => [k, v.label])),
  weaponKinds: { light: 'Light', medium: 'Standard', heavy: 'Heavy (+1 impact)', ranged: 'Ranged (for Shoot)' },
  armorWeights: { light: 'Armor (1 box)', medium: 'Armor (1 box)', heavy: 'Heavy armor (2 boxes)', shield: 'Armor (1 box)' },
  damageTypes: [],
  defaultWeapon: 'blade',
  currency: 'coin',
  labels: {
    class: 'Role',
    weaponBonus: 'Quality (+impact)',
    armorBonus: 'Extra armor boxes',
    heal: 'Heals wound boxes',
    trapDamage: 'Wound (1 light, 2 serious, 3 critical)',
    tagsHint: 'mook, boss…',
  },
  features: { damageDice: false, enemyArmor: false, ranges: false },

  armory: () => structuredClone(ARMORY),

  character(spec) {
    const kit = structuredClone(ROLES[spec.class] ?? ROLES.brawler);
    delete kit.label;
    return { ...kit, level: Number(spec.level ?? 1), attributes: { ...kit.attributes, ...(spec.abilities ?? {}) } };
  },

  enemy(spec) {
    const t = TIERS[spec.tier] ?? TIERS.normal;
    const level = Math.max(1, Number(spec.level ?? 1));
    const out = {
      level,
      attributes: { out_at: t.out_at, threat: Math.min(3, t.threat + (level >= 4 ? 1 : 0)), tier: (t.tier ?? 0) + Math.floor((level - 1) / 3) },
      tags: [...t.tags],
      equipment: spec.weapon ? { weapon: spec.weapon } : {},
      rewards: spec.tier === 'boss' ? [{ type: 'giveXP', amount: 2 }] : [],
    };
    if (t.clock) out.meta = { clock: t.clock + 2 * (level - 1) };
    return out;
  },

  weapon(spec) {
    const out = { slot: 'weapon' };
    if (spec.kind === 'ranged') out.ranged = true;
    const potency = (spec.kind === 'heavy' ? 1 : 0) + Number(spec.bonus || 0);
    if (potency) out.modifiers = { potency };
    return out;
  },

  armor(spec) {
    return { slot: 'armor', armorBoxes: (spec.weight === 'heavy' ? 2 : 1) + Number(spec.bonus || 0) };
  },

  potion(spec) {
    return { consumable: true, useIf: 'target.wound_level > 0', use: [{ type: 'heal', amount: String(spec.heal || 1) }], ai: { when: 'self.wound_level >= 2' } };
  },

  /** Trap: wound row (1 light, 2 serious, 3 critical); endured automatically. */
  trap(spec) {
    return [{ type: 'damage', amount: String(Number(spec.damage) || 2), on: 'self', group: 'mind' }];
  },

  persuadeCheck: {
    defaults: { bonus: 0 }, let: { pool: 'self.charm + bonus' },
    roll: ROLL_POOL, bands: BANDS, outcome: CRIT,
  },
};

export default {
  id: 'pool',
  name: 'Dice Pool d6',
  description: 'Roll a pool of d6, keep the highest: 6 hits, 4-5 hits with a cost. Risk and impact, strain, wounds and clocks.',
  dice: ['d6'],
  create,

  attributes,
  derived,
  resources: {
    strain: { max: 'strain_boxes', start: '0', min: 0 },
    armor: { max: "self.equipped('armor').armorBoxes ?? 0", min: 0, refresh: 'long' },
  },
  damageResource: null, // wounds are tracked in rows, not hit points
  defeated: "self.wound4 > 0 || self.wound_level >= self.out_threshold || self.hasTag('taken_out') || self.scars >= 4",
  slots: ['weapon', 'armor', 'trinket'],
  playerFaction: 'party',
  distance: 'chebyshev',
  defaultAI: 'pool_menace',
  partyAI: 'basic',

  /** When should a hero automatically roll to endure a wound? */
  autoEndure: 'level >= 2 && self.strain <= 4',

  outcomeFallbacks: { critical: 'strong', strong: 'success', partial: 'success', miss: 'failure' },
  difficulty: {
    story: { enemyToughness: -1, woundShift: -1 },
    easy: { enemyToughness: 0, woundShift: -1 },
    normal: { enemyToughness: 0, woundShift: 0 },
    hard: { enemyToughness: 1, woundShift: 1 },
  },

  defaultCheck: 'action',
  checks: {
    /** Params: skill ('fight'), risk 1-3, impact 0-4, bonus dice. */
    action: {
      defaults: { bonus: 0, risk: 2, impact: 2, skill: 'fight' },
      let: { pool: POOL },
      roll: ROLL_POOL,
      bands: BANDS,
      outcome: CRIT,
    },
    /** Endure: roll a group rating (body / mind / heart). */
    endure: {
      defaults: { group: 'body' },
      let: { pool: 'self.stat(group)' },
      roll: ROLL_POOL,
      bands: [{ outcome: 'endured', success: true }],
      outcome: CRIT,
    },
    /** Unwind during recovery: roll your lowest group. */
    unwind: {
      let: { pool: 'min(self.body, self.mind, self.heart)' },
      roll: ROLL_POOL,
      bands: [{ outcome: 'relief', success: true }],
    },
  },

  combat: {
    initiative: '0',
    initiativeMode: 'side',
    firstSide: 'party',
    turn: { action: 1, move: 'self.speed' },
    movePool: 'move',
    canAct: "!self.hasTag('incapacitated')",
    targetPriority: 'target.out_threshold - target.wound_level',
    afterCombat: [{ type: 'script', script: 'pool.afterCombat' }],
  },

  rests: {
    short: { label: 'breather', effects: [] },
    long: { label: 'recovery', includes: ['short'], effects: [{ type: 'script', script: 'pool.recovery' }] },
  },

  progression: {
    xpForLevel: '(level - 1) * 5',
    onLevelUp: [{ type: 'script', script: 'pool.advance' }],
  },

  ui: {
    bars: [{ label: 'Strain', value: 'self.strain', max: 'self.strain_max', invert: true }],
    stats: [
      { label: 'Wounds', value: "self.wound_level == 0 ? 'none' : self.wound_level == 1 ? 'light' : self.wound_level == 2 ? 'serious' : self.wound_level == 3 ? 'critical' : 'mortal'" },
      { label: 'Armor', value: 'self.armor', if: 'self.armor_max > 0' },
      { label: 'Scars', value: 'self.scars', if: 'self.scars > 0' },
    ],
    hurt: 'self.wound_level >= 2',
  },

  defaultActions: ['fight', 'fight_dig_deep', 'help'],
  actions: {
    fight: strike({ name: 'Fight', skill: 'fight', ai: { priority: 1 } }),
    fight_dig_deep: {
      ...strike({ name: 'Fight (dig deep: +1 die, 2 strain)', skill: 'fight', ai: { priority: 2, when: 'self.strain <= 2' } }),
      requires: 'self.strain <= 6',
      pre: [{ type: 'strain', amount: 2, on: 'self' }],
      check: { ...strike({ skill: 'fight' }).check, bonus: 1 },
    },
    smash: strike({
      name: 'Smash (more impact, more risk)', skill: 'smash', extraImpact: 1, riskShift: 1,
      requires: 'self.smash > 0', ai: { priority: 1.5, when: 'self.smash >= 2' },
    }),
    shoot: strike({
      name: 'Shoot (ranged)', skill: 'shoot', range: 8, ranged: true,
      requires: "self.shoot > 0 && (self.equipped('weapon').ranged ?? false)", ai: { priority: 3 },
    }),
    mind_bolt: strike({
      name: 'Channel: Mind Bolt', skill: 'channel', range: 6, ranged: true,
      requires: 'self.channel > 0', ai: { priority: 3 },
    }),
    intimidate: {
      name: 'Intimidate (scare off a weak foe)', target: 'enemy', range: 4, cost: { action: 1 },
      requires: 'self.lead > 0', targetIf: "target.hasTag('mook')",
      check: { id: 'action', skill: 'lead', risk: 'clamp(target.threat - 1, 1, 3)', impact: 2 },
      on: {
        strong: [{ type: 'addTag', tag: 'taken_out', on: 'target' }, { type: 'log', text: '{target.name} flees in terror!' }],
        partial: [{ type: 'addTag', tag: 'taken_out', on: 'target' }, { type: 'log', text: '{target.name} flees, but not before lashing out.' },
          { type: 'strain', amount: 1, on: 'self' }],
        miss: [{ type: 'log', text: '{target.name} laughs at you.' }, { type: 'strain', amount: 1, on: 'self' }],
      },
      ai: { priority: 2.5 },
    },
    help: {
      name: 'Help an ally (1 strain: +1 die on their next roll)', target: 'ally', range: 3, cost: { action: 1 },
      targetIf: '!target.hasCondition(\'helped\') && target.id != self.id',
      effects: [{ type: 'strain', amount: 1, on: 'self' }, { type: 'applyCondition', condition: 'helped' }],
      ai: { use: false },
    },
  },

  conditions: {
    helped: { name: 'helped (+1 die)', modifiers: { help_dice: 1 }, endsWithCombat: true },
  },

  // ------------------------------------------------------------ JS rules hooks
  install(engine) {
    const near = (a, b) => a.position && b.position && engine.world.distance(a.position, b.position) <= 1;
    const hostile = (a, b) => (engine.combat ? engine.combat.isHostile(a, b) : a.faction !== b.faction);
    const living = () => (engine.combat ? engine.combat.combatants : engine.world.entitiesOnMap()).filter((e) => !e.isDefeated);
    engine.functions.foesAdjacent = (self) => living().filter((e) => hostile(e, self) && near(e, self)).length;
    engine.functions.alliesNear = (self, target) => living().filter((e) => e !== self && e !== target && !hostile(e, self) && near(e, target)).length;

    // ---- strain & scars
    const addStrain = (pc, amount) => {
      const max = pc.resourceMax('strain');
      pc.resources.strain += amount;
      if (amount > 0) engine.log(`${pc.name} takes ${amount} strain (${Math.min(pc.resources.strain, max)}/${max}).`, 'stress');
      if (amount < 0) engine.log(`${pc.name} clears ${-amount} strain.`, 'heal');
      pc.resources.strain = Math.max(0, pc.resources.strain);
      if (pc.resources.strain > max) {
        pc.resources.strain = 0;
        pc.attributes.scars += 1;
        engine.log(`${pc.name} breaks under the strain and is scarred (${pc.attributes.scars}/4)!`, 'damage');
        if (pc.attributes.scars >= 4) { pc.tags.add('dead'); engine.log(`${pc.name} retires from the adventuring life.`, 'damage'); }
        else if (engine.combat) pc.tags.add('taken_out');
      }
    };
    engine.effects.define('strain', (eng, fx, ctx) => {
      const t = fx.on === 'target' ? ctx.target : ctx.self;
      addStrain(t, Math.floor(Number(eng.eval(fx.amount ?? 1, ctx))));
    });

    // ---- wounds replace the built-in damage effect
    const markWound = (t, level) => {
      let l = level;
      while (l < 4 && t.attributes[`wound${l}`] >= WOUND_BOXES[l]) l++;
      t.attributes[`wound${Math.min(l, 4)}`] += 1;
      engine.log(`${t.name} suffers a ${WOUND_NAMES[Math.min(l, 4)]} wound${l > level ? ' (it worsens)' : ''}.`, 'damage');
      if (t.isDefeated) {
        engine.log(`${t.name} is ${l >= 4 ? 'killed' : 'taken out'}!`, 'damage');
        engine.events.emit('entity:defeated', { entity: t });
      }
    };
    engine.effects.define('damage', (eng, fx, ctx) => {
      const t = fx.on === 'self' ? ctx.self : ctx.target ?? ctx.self;
      const source = fx.from === 'target' ? ctx.target : ctx.self;
      let level = Math.floor(Number(eng.eval(fx.amount, ctx)));
      const payload = eng.events.emit('damage:before', { ...ctx, target: t, amount: level, cancel: false });
      if (payload.cancel) return;
      level = payload.amount;
      const playerHit = eng.isPlayerSide(t) && !(source && eng.isPlayerSide(source) && source !== t);
      if (playerHit) level += eng.difficulty.woundShift ?? 0;
      if (level <= 0) { eng.log(`${t.name} avoids harm.`, 'info'); return; }

      // tough foes may be a clock instead of a wound track: meta.clock = segments
      if (t.meta.clock) {
        const c = eng.tickClock(`take_out_${t.id}`, level, { segments: t.meta.clock, label: `Take out ${t.name}` });
        if (c.done) { t.tags.add('taken_out'); eng.log(`${t.name} is taken out!`, 'damage'); eng.events.emit('entity:defeated', { entity: t }); }
        return;
      }
      if (playerHit) {
        // armor first, then an automatic endure roll if it's still serious
        if (level >= 2 && t.resources.armor > 0) {
          t.resources.armor -= 1;
          level -= 1;
          eng.log(`${t.name}'s armor takes the blow.`, 'info');
        }
        if (level >= 1 && eng.eval(eng.ruleset.autoEndure, { self: t, level })) {
          const r = eng.check('endure', { self: t, group: fx.group ?? 'body' });
          const cost = r.outcome === 'critical' ? -1 : 6 - r.total;
          eng.log(`${t.name} endures (rolled ${r.total}).`, 'roll');
          addStrain(t, cost);
          level -= 1;
          if (t.hasTag('taken_out')) return;
          if (level <= 0) return;
        }
      }
      markWound(t, Math.min(level, 4));
    });
    // healing: each point removes the worst wound box
    engine.effects.define('heal', (eng, fx, ctx) => {
      const t = fx.on === 'self' ? ctx.self : ctx.target ?? ctx.self;
      let n = Math.floor(Number(eng.eval(fx.amount ?? 1, ctx)));
      while (n-- > 0) {
        const l = [3, 2, 1].find((x) => t.attributes[`wound${x}`] > 0);
        if (!l) break;
        t.attributes[`wound${l}`] -= 1;
        if (l > 1) t.attributes[`wound${l - 1}`] = Math.min(WOUND_BOXES[l - 1], t.attributes[`wound${l - 1}`] + 1);
        eng.log(`${t.name}'s ${WOUND_NAMES[l]} wound eases.`, 'heal');
      }
    });

    // ---- after an action roll: XP for dire rolls, help is spent
    engine.events.on('check', (r) => {
      if (r.check !== 'action') return;
      const self = r.params.self;
      if (!self) return;
      if (self.hasCondition('helped')) engine.removeCondition(self, 'helped');
      if (r.params.risk >= 3 && self.controller === 'player') engine.grantXP(self, 1);
    });

    // ---- foes don't roll: they close in and let your rolls decide
    engine.ai.define('pool_menace', (eng, combat, actor) => {
      const foes = combat.combatants.filter((e) => !e.isDefeated && combat.isHostile(actor, e) && e.position);
      if (!foes.length || !actor.position || !eng.world.map) return;
      if (foes.some((f) => near(f, actor))) return;
      const nearest = foes.sort((a, b) => eng.world.distance(actor.position, a.position) - eng.world.distance(actor.position, b.position))[0];
      const path = eng.world.findPath(actor.position, nearest.position, { mover: actor, adjacent: true });
      if (path?.length) combat.followPath(actor, path);
    });

    // ---- after the fight, allies help each other up (a critical wound eases to serious)
    engine.scripts.define('pool.afterCombat', (eng, ctx) => {
      const m = ctx.self;
      if (ctx.winner !== 'party') return; // a lost fight stays lost
      m.tags.delete('taken_out');
      if (m.attributes.wound3 > 0 && m.attributes.wound4 === 0) {
        m.attributes.wound3 = 0;
        m.attributes.wound2 = Math.min(2, m.attributes.wound2 + 1);
        eng.log(`${m.name} is helped back to their feet.`, 'heal');
      }
    });

    // ---- recovery: tend wounds (healing clock) and unwind (clear strain)
    engine.scripts.define('pool.recovery', (eng, ctx) => {
      const m = ctx.self;
      for (let activity = 0; activity < 2; activity++) {
        if (m.attributes.wound1 + m.attributes.wound2 + m.attributes.wound3 === 0) break;
        const d = eng.eval('1d6', {});
        const id = `healing_${m.id}`;
        const c = eng.tickClock(id, d === 6 ? 3 : d >= 4 ? 2 : 1, { segments: 4, label: `${m.name} heals` });
        if (c.done) {
          eng.effects.get('heal')(eng, { amount: 3 }, { self: m, target: m });
          delete eng.state.clocks[id];
        }
      }
      if (m.resources.strain > 0) {
        const r = eng.check('unwind', { self: m });
        addStrain(m, -Math.min(m.resources.strain, r.total));
      }
    });

    // ---- advancement: +1 to the first favored skill still below 3
    engine.scripts.define('pool.advance', (eng, ctx) => {
      const m = ctx.self;
      const favored = m.meta.favored ?? Object.values(GROUPS).flat();
      const pick = favored.find((s) => (m.attributes[s] ?? 0) < 3);
      if (pick) {
        m.attributes[pick] = (m.attributes[pick] ?? 0) + 1;
        eng.log(`${m.name} improves ${pick} to ${m.attributes[pick]}.`, 'level');
      }
    });
  },
};
