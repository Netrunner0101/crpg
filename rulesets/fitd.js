/**
 * Forged in the Dark: rules from the Blades in the Dark SRD, adapted for a tactical CRPG.
 *
 * Tabletop rules implemented:
 *   - 12 action ratings (0-4) grouped into Insight, Prowess and Resolve
 *   - Action roll: a d6 pool, take the highest die. 6 = full success, 4-5 =
 *     partial success (with a consequence), 1-3 = bad outcome, two 6s =
 *     critical. A zero-dice pool rolls 2d6 and takes the lowest.
 *   - Position (controlled / risky / desperate) sets how bad consequences are.
 *     Effect (limited / standard / great) sets how much you get done.
 *   - Push yourself (+1d for 2 stress) and assist an ally (1 stress, +1d to their next roll)
 *   - Stress (9 boxes) and trauma: overflowing stress takes you out of the fight;
 *     4 trauma retires the character
 *   - Harm levels: lesser ×2, moderate ×2, severe ×1, fatal. When a level is
 *     full, harm moves up a level. Lesser gives reduced effect, moderate gives -1d.
 *   - Armor boxes and resistance rolls (stress = 6 - highest die; a critical clears 1)
 *   - Progress clocks for tough foes and for healing during downtime
 *   - XP from desperate rolls; an advance every 6 XP
 *
 * CRPG adaptations:
 *   - "The GM never rolls": enemies don't attack. They close in, and the danger
 *     comes from the consequences of *your* rolls. Position worsens when you
 *     are surrounded, and improves when you attack from range.
 *   - Resistance is rolled automatically when severe enough harm arrives
 *     (see `autoResist`).
 *
 * ------------------------------------------------------------------------
 * This work is based on Blades in the Dark (found at
 * http://www.bladesinthedark.com/), product of One Seven Design, developed
 * and authored by John Harper, and licensed for our use under the Creative
 * Commons Attribution 3.0 Unported license
 * (http://creativecommons.org/licenses/by/3.0/).
 * ------------------------------------------------------------------------
 */

const ACTIONS = {
  insight: ['hunt', 'study', 'survey', 'tinker'],
  prowess: ['finesse', 'prowl', 'skirmish', 'wreck'],
  resolve: ['attune', 'command', 'consort', 'sway'],
};

const attributes = {
  harm1: { default: 0, label: 'Lesser harm (2 boxes)' },
  harm2: { default: 0, label: 'Moderate harm (2 boxes)' },
  harm3: { default: 0, label: 'Severe harm (1 box)' },
  harm4: { default: 0, label: 'Fatal harm' },
  trauma: { default: 0 },
  out_at: { default: 3, label: 'Harm level that takes this creature out' },
  threat: { default: 2, label: 'Position this foe imposes: 1 controlled, 2 risky, 3 desperate' },
  tier: { default: 0, label: 'Scale/quality: reduces effect against it' },
  potency: { default: 0, label: 'Bonus effect (fine weapons, arcane power)' },
  assist_dice: { default: 0 },
  base_speed: { default: 5 },
};
const derived = {
  speed: 'base_speed',
  harm_level: 'harm4 > 0 ? 4 : harm3 > 0 ? 3 : harm2 > 0 ? 2 : harm1 > 0 ? 1 : 0',
  dice_penalty: 'harm2 > 0 ? 1 : 0',   // moderate harm: -1d
  effect_penalty: 'harm1 > 0 ? 1 : 0', // lesser harm: reduced effect
  out_threshold: "max(1, out_at + (self.controller == 'player' ? 0 : difficulty.enemyToughness ?? 0))",
  stress_boxes: '9',
};
for (const [attr, list] of Object.entries(ACTIONS)) {
  for (const a of list) attributes[a] = { default: 0 };
  derived[attr] = list.map((a) => `(${a} > 0 ? 1 : 0)`).join(' + ');
}

/** The action roll pool: rating + bonus dice + assistance - harm. */
const POOL = 'max(0, self.stat(action) + bonus + self.assist_dice - self.dice_penalty)';
const ROLL_POOL = "pool > 0 ? roll(pool + 'd6kh1') : roll('2d6kl1')";

/** Position = the foe's threat, worse for each extra adjacent foe, better at range. */
const POSITION_MELEE = 'clamp(target.threat + foesAdjacent(self) - 1, 1, 3)';
const POSITION_RANGED = 'clamp(target.threat + foesAdjacent(self) - (foesAdjacent(self) == 0 ? 1 : 0), 1, 3)';
const EFFECT = 'clamp(2 + self.potency - target.tier - self.effect_penalty, 0, 4)';

/** Consequence: harm equal to the position (lesser / moderate / severe), dealt by the foe. */
const CONSEQUENCE = { type: 'damage', on: 'self', from: 'target', amount: 'check.params.position', attribute: 'prowess' };

const strike = ({ name, action, range = 1, ranged = false, requires, extraEffect = 0, positionShift = 0, ai }) => ({
  name, target: 'enemy', range, cost: { action: 1 }, requires,
  check: {
    id: 'action', action,
    position: `clamp(${ranged ? POSITION_RANGED : POSITION_MELEE} + ${positionShift}, 1, 3)`,
    effect: `clamp(${EFFECT} + ${extraEffect}, 0, 5)`,
  },
  on: {
    critical: [{ type: 'damage', amount: 'check.params.effect + 1' }],
    full: [{ type: 'damage', amount: 'check.params.effect' }],
    partial: [{ type: 'damage', amount: 'check.params.effect' }, CONSEQUENCE],
    bad: [CONSEQUENCE],
  },
  ai,
});

const HARM_NAMES = ['no', 'lesser', 'moderate', 'severe', 'fatal'];
const HARM_BOXES = { 1: 2, 2: 2, 3: 1 };


// ---------------------------------------------------------------- creation kit
// Turns simple descriptions (src/create/Creator.js, the visual Creator) into FitD data.

const ARMORY = {
  knife: { name: 'Knife', slot: 'weapon' },
  blade: { name: 'Blade', slot: 'weapon' },
  heavy_blade: { name: 'Heavy Blade', slot: 'weapon', modifiers: { potency: 1 } },
  fine_blade: { name: 'Fine Blade', slot: 'weapon', modifiers: { potency: 1 } },
  pistol: { name: 'Pistol', slot: 'weapon', ranged: true },
  bow: { name: 'Bow', slot: 'weapon', ranged: true },
  spirit_focus: { name: 'Spirit Focus', slot: 'trinket' },
  armor: { name: 'Armor', slot: 'armor', armorBoxes: 1 },
  heavy_armor: { name: 'Heavy Armor', slot: 'armor', armorBoxes: 2 },
};

const PLAYBOOKS = {
  cutter: { label: 'Cutter (fighter)', attributes: { skirmish: 2, wreck: 1, command: 1, sway: 1, prowl: 1, survey: 1 }, tags: ['cutter', 'brawler'],
    actions: ['wreck', 'command'], equipment: { weapon: 'heavy_blade', armor: 'armor' }, meta: { favored: ['skirmish', 'wreck', 'command', 'prowl'] } },
  hound: { label: 'Hound (marksman)', attributes: { hunt: 2, survey: 2, skirmish: 1, prowl: 1, consort: 1 }, tags: ['hound'],
    actions: ['hunt'], equipment: { weapon: 'pistol' }, meta: { favored: ['hunt', 'survey', 'prowl'] } },
  lurk: { label: 'Lurk (stealth)', attributes: { finesse: 2, prowl: 2, tinker: 1, survey: 1, skirmish: 1 }, tags: ['lurk'],
    actions: [], equipment: { weapon: 'fine_blade' }, meta: { favored: ['prowl', 'finesse', 'skirmish'] } },
  slide: { label: 'Slide (talker)', attributes: { sway: 2, consort: 2, finesse: 1, prowl: 1, command: 1 }, tags: ['slide'],
    actions: ['command'], equipment: { weapon: 'blade' }, meta: { favored: ['sway', 'consort', 'command'] } },
  whisper: { label: 'Whisper (arcane)', attributes: { attune: 2, study: 1, survey: 1, consort: 1, finesse: 1, sway: 1 }, tags: ['whisper'],
    actions: ['spirit_bolt'], equipment: { weapon: 'blade', trinket: 'spirit_focus' }, meta: { favored: ['attune', 'study', 'sway'] } },
  civilian: { label: 'Civilian (no playbook)', attributes: { consort: 1, sway: 1 }, tags: [] },
};

const TIERS = {
  minion: { label: 'Minion (out at any harm)', out_at: 1, threat: 1, tags: ['mook'] },
  normal: { label: 'Normal (out at moderate harm)', out_at: 2, threat: 2, tags: ['mook'] },
  elite: { label: 'Elite (out at severe harm)', out_at: 3, threat: 2, tier: 1, tags: [] },
  boss: { label: 'Boss (progress clock)', out_at: 4, threat: 2, tags: ['boss'], clock: 6 },
};

const create = {
  classes: Object.fromEntries(Object.entries(PLAYBOOKS).map(([k, v]) => [k, v.label])),
  tiers: Object.fromEntries(Object.entries(TIERS).map(([k, v]) => [k, v.label])),
  weaponKinds: { light: 'Light', medium: 'Standard', heavy: 'Heavy (+1 effect)', ranged: 'Ranged (for Hunt)' },
  armorWeights: { light: 'Armor (1 box)', medium: 'Armor (1 box)', heavy: 'Heavy armor (2 boxes)', shield: 'Armor (1 box)' },
  damageTypes: [],
  defaultWeapon: 'blade',
  currency: 'coin',

  armory: () => structuredClone(ARMORY),

  character(spec) {
    const kit = structuredClone(PLAYBOOKS[spec.class] ?? PLAYBOOKS.cutter);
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
    return { consumable: true, useIf: 'target.harm_level > 0', use: [{ type: 'heal', amount: String(spec.heal || 1) }], ai: { when: 'self.harm_level >= 2' } };
  },

  /** Trap: harm level (1 lesser, 2 moderate, 3 severe); resisted automatically. */
  trap(spec) {
    return [{ type: 'damage', amount: String(Number(spec.damage) || 2), on: 'self', attribute: 'insight' }];
  },

  persuadeCheck: {
    defaults: { bonus: 0 }, let: { pool: 'self.sway + bonus' },
    roll: "pool > 0 ? roll(pool + 'd6kh1') : roll('2d6kl1')",
    bands: [{ min: 6, outcome: 'full', success: true }, { min: 4, outcome: 'partial', success: true }, { outcome: 'bad' }],
  },
};

export default {
  id: 'fitd',
  name: 'Forged in the Dark',
  description: 'Action rolls, position & effect, stress, harm and clocks: Blades in the Dark SRD (CC-BY-3.0).',
  create,

  attributes,
  derived,
  resources: {
    stress: { max: 'stress_boxes', start: '0', min: 0 },
    armor: { max: "self.equipped('armor').armorBoxes ?? 0", min: 0, refresh: 'long' },
  },
  damageResource: null, // harm is tracked in harm levels, not hit points
  defeated: "self.harm4 > 0 || self.harm_level >= self.out_threshold || self.hasTag('taken_out') || self.trauma >= 4",
  slots: ['weapon', 'armor', 'trinket'],
  playerFaction: 'party',
  distance: 'chebyshev',
  defaultAI: 'fitd_menace',
  partyAI: 'basic',

  /** When should a player character automatically roll to resist harm? */
  autoResist: 'level >= 2 && self.stress <= 5',

  outcomeFallbacks: { critical: 'full', full: 'success', partial: 'success', bad: 'failure' },
  difficulty: {
    story: { enemyToughness: -1, harmShift: -1 },
    easy: { enemyToughness: 0, harmShift: -1 },
    normal: { enemyToughness: 0, harmShift: 0 },
    hard: { enemyToughness: 1, harmShift: 1 },
  },

  defaultCheck: 'action',
  checks: {
    /** Params: action ('skirmish'), position 1-3, effect 0-4, bonus dice. */
    action: {
      defaults: { bonus: 0, position: 2, effect: 2, action: 'skirmish' },
      let: { pool: POOL },
      roll: ROLL_POOL,
      bands: [
        { min: 6, outcome: 'full', success: true },
        { min: 4, outcome: 'partial', success: true },
        { outcome: 'bad', success: false },
      ],
      outcome: "pool > 0 && count(dice, 6) >= 2 ? 'critical' : outcome",
    },
    /** Resistance roll with an attribute (insight / prowess / resolve). */
    resist: {
      defaults: { attribute: 'prowess' },
      let: { pool: 'self.stat(attribute)' },
      roll: ROLL_POOL,
      bands: [{ outcome: 'resisted', success: true }],
      outcome: "pool > 0 && count(dice, 6) >= 2 ? 'critical' : outcome",
    },
    /** Vice indulgence during downtime: roll your lowest attribute. */
    indulge: {
      let: { pool: 'min(self.insight, self.prowess, self.resolve)' },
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
    targetPriority: 'target.out_threshold - target.harm_level',
    afterCombat: [{ type: 'script', script: 'fitd.afterCombat' }],
  },

  rests: {
    short: { label: 'breather', effects: [] },
    long: { label: 'downtime', includes: ['short'], effects: [{ type: 'script', script: 'fitd.downtime' }] },
  },

  progression: {
    xpForLevel: '(level - 1) * 6',
    onLevelUp: [{ type: 'script', script: 'fitd.advance' }],
  },

  ui: {
    bars: [{ label: 'Stress', value: 'self.stress', max: 'self.stress_max', invert: true }],
    stats: [
      { label: 'Harm', value: "self.harm_level == 0 ? 'none' : self.harm_level == 1 ? 'lesser' : self.harm_level == 2 ? 'moderate' : self.harm_level == 3 ? 'severe' : 'fatal'" },
      { label: 'Armor', value: 'self.armor', if: 'self.armor_max > 0' },
      { label: 'Trauma', value: 'self.trauma', if: 'self.trauma > 0' },
    ],
    hurt: 'self.harm_level >= 2',
  },

  defaultActions: ['skirmish', 'skirmish_push', 'assist'],
  actions: {
    skirmish: strike({ name: 'Skirmish', action: 'skirmish', ai: { priority: 1 } }),
    skirmish_push: {
      ...strike({ name: 'Skirmish (push yourself: +1d, 2 stress)', action: 'skirmish', ai: { priority: 2, when: 'self.stress <= 2' } }),
      requires: 'self.stress <= 7',
      pre: [{ type: 'stress', amount: 2, on: 'self' }],
      check: { ...strike({ action: 'skirmish' }).check, bonus: 1 },
    },
    wreck: strike({
      name: 'Wreck (great effect, worse position)', action: 'wreck', extraEffect: 1, positionShift: 1,
      requires: 'self.wreck > 0', ai: { priority: 1.5, when: 'self.wreck >= 2' },
    }),
    hunt: strike({
      name: 'Hunt (ranged)', action: 'hunt', range: 8, ranged: true,
      requires: "self.hunt > 0 && (self.equipped('weapon').ranged ?? false)", ai: { priority: 3 },
    }),
    spirit_bolt: strike({
      name: 'Attune: Spirit Bolt', action: 'attune', range: 6, ranged: true,
      requires: 'self.attune > 0', ai: { priority: 3 },
    }),
    command: {
      name: 'Command (scare off a weak foe)', target: 'enemy', range: 4, cost: { action: 1 },
      requires: 'self.command > 0', targetIf: "target.hasTag('mook')",
      check: { id: 'action', action: 'command', position: 'clamp(target.threat - 1, 1, 3)', effect: 2 },
      on: {
        full: [{ type: 'addTag', tag: 'taken_out', on: 'target' }, { type: 'log', text: '{target.name} flees in terror!' }],
        partial: [{ type: 'addTag', tag: 'taken_out', on: 'target' }, { type: 'log', text: '{target.name} flees, but not before lashing out.' },
          { type: 'stress', amount: 1, on: 'self' }],
        bad: [{ type: 'log', text: '{target.name} laughs at you.' }, { type: 'stress', amount: 1, on: 'self' }],
      },
      ai: { priority: 2.5 },
    },
    assist: {
      name: 'Assist an ally (1 stress: +1d to their next roll)', target: 'ally', range: 3, cost: { action: 1 },
      targetIf: '!target.hasCondition(\'assisted\') && target.id != self.id',
      effects: [{ type: 'stress', amount: 1, on: 'self' }, { type: 'applyCondition', condition: 'assisted' }],
      ai: { use: false },
    },
  },

  conditions: {
    assisted: { name: 'assisted (+1d)', modifiers: { assist_dice: 1 }, endsWithCombat: true },
  },

  // ------------------------------------------------------------ JS rules hooks
  install(engine) {
    const near = (a, b) => a.position && b.position && engine.world.distance(a.position, b.position) <= 1;
    const hostile = (a, b) => (engine.combat ? engine.combat.isHostile(a, b) : a.faction !== b.faction);
    const living = () => (engine.combat ? engine.combat.combatants : engine.world.entitiesOnMap()).filter((e) => !e.isDefeated);
    engine.functions.foesAdjacent = (self) => living().filter((e) => hostile(e, self) && near(e, self)).length;
    engine.functions.alliesNear = (self, target) => living().filter((e) => e !== self && e !== target && !hostile(e, self) && near(e, target)).length;

    // ---- stress & trauma
    const addStress = (pc, amount) => {
      pc.resources.stress += amount;
      if (amount > 0) engine.log(`${pc.name} takes ${amount} stress (${Math.min(pc.resources.stress, 9)}/9).`, 'stress');
      if (amount < 0) engine.log(`${pc.name} clears ${-amount} stress.`, 'heal');
      pc.resources.stress = Math.max(0, pc.resources.stress);
      if (pc.resources.stress > pc.resourceMax('stress')) {
        pc.resources.stress = 0;
        pc.attributes.trauma += 1;
        engine.log(`${pc.name} breaks under the strain and takes trauma (${pc.attributes.trauma}/4)!`, 'damage');
        if (pc.attributes.trauma >= 4) { pc.tags.add('dead'); engine.log(`${pc.name} retires from the life.`, 'damage'); }
        else if (engine.combat) pc.tags.add('taken_out');
      }
    };
    engine.effects.define('stress', (eng, fx, ctx) => {
      const t = fx.on === 'target' ? ctx.target : ctx.self;
      addStress(t, Math.floor(Number(eng.eval(fx.amount ?? 1, ctx))));
    });

    // ---- harm replaces the built-in damage effect
    const markHarm = (t, level) => {
      let l = level;
      while (l < 4 && t.attributes[`harm${l}`] >= HARM_BOXES[l]) l++;
      t.attributes[`harm${Math.min(l, 4)}`] += 1;
      engine.log(`${t.name} suffers ${HARM_NAMES[Math.min(l, 4)]} harm${l > level ? ' (it worsens)' : ''}.`, 'damage');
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
      if (playerHit) level += eng.difficulty.harmShift ?? 0;
      if (level <= 0) { eng.log(`${t.name} avoids harm.`, 'info'); return; }

      // tough foes may be a clock instead of a harm track: meta.clock = segments
      if (t.meta.clock) {
        const c = eng.tickClock(`take_out_${t.id}`, level, { segments: t.meta.clock, label: `Take out ${t.name}` });
        if (c.done) { t.tags.add('taken_out'); eng.log(`${t.name} is taken out!`, 'damage'); eng.events.emit('entity:defeated', { entity: t }); }
        return;
      }
      if (playerHit) {
        // armor first, then an automatic resistance roll if it's still serious
        if (level >= 2 && t.resources.armor > 0) {
          t.resources.armor -= 1;
          level -= 1;
          eng.log(`${t.name}'s armor takes the blow.`, 'info');
        }
        if (level >= 1 && eng.eval(eng.ruleset.autoResist, { self: t, level })) {
          const r = eng.check('resist', { self: t, attribute: fx.attribute ?? 'prowess' });
          const cost = r.outcome === 'critical' ? -1 : 6 - r.total;
          eng.log(`${t.name} resists (rolled ${r.total}).`, 'roll');
          addStress(t, cost);
          level -= 1;
          if (t.hasTag('taken_out')) return;
          if (level <= 0) return;
        }
      }
      markHarm(t, Math.min(level, 4));
    });
    // healing reduces harm: each point removes the worst box
    engine.effects.define('heal', (eng, fx, ctx) => {
      const t = fx.on === 'self' ? ctx.self : ctx.target ?? ctx.self;
      let n = Math.floor(Number(eng.eval(fx.amount ?? 1, ctx)));
      while (n-- > 0) {
        const l = [3, 2, 1].find((x) => t.attributes[`harm${x}`] > 0);
        if (!l) break;
        t.attributes[`harm${l}`] -= 1;
        if (l > 1) t.attributes[`harm${l - 1}`] = Math.min(HARM_BOXES[l - 1], t.attributes[`harm${l - 1}`] + 1);
        eng.log(`${t.name}'s ${HARM_NAMES[l]} harm eases.`, 'heal');
      }
    });

    // ---- after an action roll: XP for desperate rolls, assistance is spent
    engine.events.on('check', (r) => {
      if (r.check !== 'action') return;
      const self = r.params.self;
      if (!self) return;
      if (self.hasCondition('assisted')) engine.removeCondition(self, 'assisted');
      if (r.params.position >= 3 && self.controller === 'player') engine.grantXP(self, 1);
    });

    // ---- enemies don't roll: they close in and let your rolls decide
    engine.ai.define('fitd_menace', (eng, combat, actor) => {
      const foes = combat.combatants.filter((e) => !e.isDefeated && combat.isHostile(actor, e) && e.position);
      if (!foes.length || !actor.position || !eng.world.map) return;
      if (foes.some((f) => near(f, actor))) return;
      const nearest = foes.sort((a, b) => eng.world.distance(actor.position, a.position) - eng.world.distance(actor.position, b.position))[0];
      const path = eng.world.findPath(actor.position, nearest.position, { mover: actor, adjacent: true });
      if (path?.length) combat.followPath(actor, path);
    });

    // ---- after the fight, allies help each other up (severe harm eases to moderate)
    engine.scripts.define('fitd.afterCombat', (eng, ctx) => {
      const m = ctx.self;
      if (ctx.winner !== 'party') return; // a lost fight stays lost
      m.tags.delete('taken_out');
      if (m.attributes.harm3 > 0 && m.attributes.harm4 === 0) {
        m.attributes.harm3 = 0;
        m.attributes.harm2 = Math.min(2, m.attributes.harm2 + 1);
        eng.log(`${m.name} is helped back to their feet.`, 'heal');
      }
    });

    // ---- downtime: recover (healing clock) and indulge your vice (clear stress)
    engine.scripts.define('fitd.downtime', (eng, ctx) => {
      const m = ctx.self;
      for (let activity = 0; activity < 2; activity++) {
        if (m.attributes.harm1 + m.attributes.harm2 + m.attributes.harm3 === 0) break;
        const d = eng.eval('1d6', {});
        const id = `healing_${m.id}`;
        const c = eng.tickClock(id, d === 6 ? 3 : d >= 4 ? 2 : 1, { segments: 4, label: `${m.name} heals` });
        if (c.done) {
          eng.effects.get('heal')(eng, { amount: 3 }, { self: m, target: m });
          delete eng.state.clocks[id];
        }
      }
      if (m.resources.stress > 0) {
        const r = eng.check('indulge', { self: m });
        addStress(m, -Math.min(m.resources.stress, r.total));
      }
    });

    // ---- advancement: +1 to the first favored action still below 3
    engine.scripts.define('fitd.advance', (eng, ctx) => {
      const m = ctx.self;
      const favored = m.meta.favored ?? Object.values(ACTIONS).flat();
      const pick = favored.find((a) => (m.attributes[a] ?? 0) < 3);
      if (pick) {
        m.attributes[pick] = (m.attributes[pick] ?? 0) + 1;
        eng.log(`${m.name} improves ${pick} to ${m.attributes[pick]}.`, 'level');
      }
    });
  },
};
