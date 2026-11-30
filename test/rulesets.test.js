// Rules-level tests for the 5e SRD and Forged in the Dark rulesets, without any story content.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/index.js';
import srd5e from '../rulesets/srd5e.js';
import fitd from '../rulesets/fitd.js';

// ====================================================================== 5e SRD
const gear5e = {
  items: {
    longsword: { name: 'Longsword', slot: 'weapon', damage: '1d8', damageType: 'slashing' },
    shortbow: { name: 'Shortbow', slot: 'weapon', damage: '1d6', damageType: 'piercing', ranged: true, range: 16 },
    scimitar: { name: 'Scimitar', slot: 'weapon', damage: '1d6', damageType: 'slashing', finesse: true },
    chain_mail: { name: 'Chain Mail', slot: 'armor', armorBase: 16, maxDex: 0 },
    chain_shirt: { name: 'Chain Shirt', slot: 'armor', armorBase: 13, maxDex: 2 },
    leather: { name: 'Leather', slot: 'armor', armorBase: 11 },
    shield: { name: 'Shield', slot: 'shield', armorBonus: 2 },
  },
  templates: {
    fighter: {
      name: 'Fighter', attributes: { hd: 10, str: 16, dex: 12, con: 15, cha: 13 },
      tags: ['fighter', 'save_str', 'save_con', 'prof_athletics', 'prof_persuasion'],
      actions: ['second_wind', 'action_surge'],
      equipment: { weapon: 'longsword', armor: 'chain_mail', shield: 'shield' },
    },
    cleric: {
      name: 'Cleric', attributes: { hd: 8, wis: 16, con: 14 },
      tags: ['caster_wis', 'full_caster', 'save_wis'], actions: ['healing_word', 'bless', 'sacred_flame'],
    },
    goblin: {
      name: 'Goblin', faction: 'enemy', attributes: { dex: 14, str: 8, fixed_hp: 7 },
      equipment: { weapon: 'scimitar', armor: 'leather', shield: 'shield' },
      rewards: [{ type: 'giveXP', amount: 50 }],
    },
    dummy: { name: 'Dummy', faction: 'enemy', attributes: { fixed_hp: 30, fixed_ac: 5 } },
  },
  maps: { arena: { layout: ['#######', '#.....#', '#.....#', '#.....#', '#######'], legend: { '#': 'wall', '.': 'floor' } } },
};

function engine5e(seed = 1, difficulty = 'normal') {
  const e = new Engine({ ruleset: srd5e, seed, difficulty });
  e.loadModule(gear5e);
  return e;
}

test('5e: ability mods, proficiency, skills, saves, AC from armor', () => {
  const e = engine5e();
  const f = e.createEntity('fighter');
  assert.equal(f.stat('str_mod'), 3);
  assert.equal(f.stat('prof'), 2);
  assert.equal(f.stat('athletics'), 5); // +3 STR, +2 proficient
  assert.equal(f.stat('persuasion'), 3); // +1 CHA, +2 proficient
  assert.equal(f.stat('stealth'), 1); // not proficient
  assert.equal(f.stat('save_con'), 4);
  assert.equal(f.stat('save_dex'), 1);
  assert.equal(f.stat('ac'), 18); // chain mail 16 (no DEX) + shield
  assert.equal(f.resources.hp, 12); // d10 + CON +2
  const g = e.createEntity('goblin');
  assert.equal(g.stat('ac'), 15); // leather 11 + DEX 2 + shield 2 (SRD goblin)
  assert.equal(g.stat('atk_bonus'), 4); // finesse uses DEX
  assert.equal(g.resources.hp, 7);
  f.level = 5;
  assert.equal(f.stat('prof'), 3);
});

test('5e: advantage rolls 2d20 keep highest, disadvantage keep lowest, both cancel', () => {
  const e = engine5e(4);
  for (let i = 0; i < 50; i++) {
    const adv = e.check('attack', { bonus: 0, dc: 10, adv: 1 });
    assert.equal(adv.rolls[0].dice.length, 2);
    assert.equal(adv.natural, Math.max(...adv.rolls[0].dice));
    const dis = e.check('attack', { bonus: 0, dc: 10, dis: 1 });
    assert.equal(dis.natural, Math.min(...dis.rolls[0].dice));
    const both = e.check('attack', { bonus: 0, dc: 10, adv: 1, dis: 1 });
    assert.equal(both.rolls[0].dice.length, 1);
  }
});

test('5e: conditions grant advantage/disadvantage (prone: melee adv, ranged dis)', () => {
  const e = engine5e(2);
  const f = e.createEntity('fighter');
  const g = e.createEntity('goblin');
  e.applyCondition(g, 'prone');
  const melee = e.check('attack', { self: f, target: g, bonus: 0, dc: 10, ranged: false });
  assert.equal(melee.vars.advantage, 1);
  const ranged = e.check('attack', { self: f, target: g, bonus: 0, dc: 10, ranged: true });
  assert.equal(ranged.vars.disadvantage, 1);
  e.applyCondition(f, 'poisoned');
  assert.equal(e.check('attack', { self: f, target: g, bonus: 0, dc: 10 }).vars.disadvantage, 1);
});

test('5e: natural 20 crits, natural 1 misses even with a huge bonus', () => {
  const e = engine5e(9);
  for (let i = 0; i < 300; i++) {
    const r = e.check('attack', { bonus: 100, dc: 10 });
    if (r.natural === 1) assert.equal(r.outcome, 'fumble');
    if (r.natural === 20) assert.equal(r.outcome, 'critical');
  }
});

test('5e: damage types: resistance halves, vulnerability doubles, immunity ignores', () => {
  const e = engine5e();
  const d = e.createEntity('dummy');
  d.tags.add('resist_fire'); d.tags.add('vuln_cold'); d.tags.add('immune_poison');
  e.runEffects([{ type: 'damage', amount: '10', damageType: 'fire' }], { target: d });
  assert.equal(d.resources.hp, 25);
  e.runEffects([{ type: 'damage', amount: '5', damageType: 'cold' }], { target: d });
  assert.equal(d.resources.hp, 15);
  e.runEffects([{ type: 'damage', amount: '50', damageType: 'poison' }], { target: d });
  assert.equal(d.resources.hp, 15);
});

test('5e: player characters at 0 HP make death saves; three failures kill', () => {
  const e = engine5e(3);
  const f = e.createEntity('fighter');
  e.addToParty(f);
  f.resources.hp = 0;
  // run the ruleset's onDefeatedTurn hook (what combat does on a downed PC's turn)
  let saves = 0;
  while (!f.hasTag('dead') && !f.hasTag('stable') && f.resources.hp <= 0 && saves < 10) {
    e.runEffects(srd5e.combat.onDefeatedTurn, { self: f, target: f });
    saves++;
  }
  assert.ok(saves >= 1 && saves <= 5, `resolved after ${saves} saves`);
  assert.ok(f.hasTag('dead') || f.hasTag('stable') || f.resources.hp === 1);
  if (f.hasTag('dead')) assert.ok(f.attributes.death_failures >= 3);
  if (f.hasTag('stable')) assert.equal(f.attributes.death_successes, 3);
  // healing a downed character resets the saves
  const g = e.createEntity('fighter');
  g.resources.hp = 0;
  g.attributes.death_failures = 2;
  e.runEffects([{ type: 'heal', amount: '5' }], { target: g });
  assert.equal(g.attributes.death_failures, 0);
});

test('5e: massive damage kills a character outright', () => {
  const e = engine5e();
  const f = e.createEntity('fighter');
  e.addToParty(f);
  e.runEffects([{ type: 'damage', amount: '30' }], { target: f, self: e.createEntity('dummy') });
  assert.ok(f.hasTag('dead'));
});

test('5e: leaving an enemy\'s reach provokes an opportunity attack; Disengage prevents it', () => {
  for (const disengage of [false, true]) {
    const e = engine5e(5);
    e.loadModule({ templates: { fighter: { ...gear5e.templates.fighter, attributes: { ...gear5e.templates.fighter.attributes, base_speed: 6 } } } });
    const f = e.createEntity('fighter');
    e.addToParty(f);
    e.world.enter('arena');
    e.world.place(f, 2, 2);
    const g = e.createEntity('goblin', { ai: 'passive' });
    e.world.place(g, 3, 2);
    const lines = [];
    e.events.on('log', (l) => lines.push(l.text));
    const c = e.startCombat({ enemies: [g] });
    c.runAI();
    if (!e.combat) return;
    if (disengage) c.perform(f, 'disengage');
    c.moveTo(f, 1, 1);
    const provoked = lines.some((l) => l.includes('Goblin reacts'));
    assert.equal(provoked, !disengage);
  }
});

test('5e: spell slots, Bless concentration, and rests', () => {
  const e = engine5e(6);
  const cl = e.createEntity('cleric');
  const f = e.createEntity('fighter');
  e.addToParty(cl); e.addToParty(f);
  e.world.enter('arena');
  e.world.place(cl, 1, 1); e.world.place(f, 2, 1);
  const g = e.createEntity('dummy'); e.world.place(g, 5, 3);
  assert.equal(cl.resources.slot_1, 2);
  const c = e.startCombat({ enemies: [g] });
  c.runAI();
  if (c.current !== cl) { while (e.combat && c.current !== cl) c.endTurn(); }
  if (!e.combat) return;
  c.perform(cl, 'bless', f);
  assert.equal(cl.resources.slot_1, 1);
  assert.ok(f.hasCondition('blessed') && cl.hasCondition('blessed'));
  // the bless die is added to attack rolls
  const r = e.check('attack', { self: f, bonus: 0, dc: 10 });
  assert.ok(r.total >= r.natural + 1);
  // casting another concentration spell ends the first
  e.events.emit('action:before', { actor: cl, action: { concentration: true } });
  assert.ok(!f.hasCondition('blessed'));
  e.combat = null;
  // short rest spends hit dice, long rest restores slots
  f.resources.hp = 1;
  e.rest('short');
  assert.ok(f.resources.hp > 1);
  assert.equal(f.resources.hit_dice, 0);
  e.rest('long');
  assert.equal(cl.resources.slot_1, 2);
  assert.equal(f.resources.hp, f.resourceMax('hp'));
  assert.equal(f.resources.hit_dice, 1);
});

test('5e: XP is split among the party; difficulty scales monster HP', () => {
  const e = engine5e();
  const a = e.createEntity('fighter'); const b = e.createEntity('fighter');
  e.addToParty(a); e.addToParty(b);
  e.runEffects([{ type: 'giveXP', amount: 300 }]);
  assert.equal(a.xp, 150);
  assert.equal(engine5e(1, 'story').createEntity('goblin').resources.hp, 4); // 7 × 0.6
  assert.equal(engine5e(1, 'hard').createEntity('goblin').resources.hp, 9);
});

test('5e: a level-1 fighter beats a goblin through the AI', () => {
  let wins = 0;
  for (let s = 1; s <= 20; s++) {
    const e = engine5e(s);
    e.addToParty(e.createEntity('fighter'));
    const c = e.startCombat({ enemies: ['goblin'] });
    c.runAI({ includePlayers: true });
    if (c.winner === 'party') wins++;
  }
  assert.ok(wins >= 18, `fighter won only ${wins}/20`);
});

// ====================================================================== Forged in the Dark
const fitdContent = {
  templates: {
    cutter: { name: 'Cutter', attributes: { skirmish: 2, wreck: 1, command: 1, prowl: 1 }, actions: ['wreck', 'command'] },
    mook: { name: 'Thug', faction: 'enemy', attributes: { out_at: 1, threat: 2 }, tags: ['mook'] },
    boss: { name: 'Boss', faction: 'enemy', attributes: { threat: 2 }, meta: { clock: 4 } },
  },
};

function engineFitd(seed = 1, difficulty = 'normal') {
  const e = new Engine({ ruleset: fitd, seed, difficulty });
  e.loadModule(fitdContent);
  return e;
}

test('FitD: attributes count actions with at least one dot', () => {
  const e = engineFitd();
  const c = e.createEntity('cutter');
  assert.equal(c.stat('prowess'), 3); // prowl, skirmish, wreck
  assert.equal(c.stat('resolve'), 1);
  assert.equal(c.stat('insight'), 0);
  assert.equal(c.resources.stress, 0);
});

test('FitD: action roll: highest die, 6 full, 4-5 partial, two 6s critical, zero dice = lowest of 2', () => {
  const e = engineFitd(7);
  const c = e.createEntity('cutter');
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const r = e.check('action', { self: c, action: 'skirmish' });
    seen.add(r.outcome);
    assert.equal(r.total, Math.max(...r.dice));
    const sixes = r.dice.filter((d) => d === 6).length;
    if (sixes >= 2) assert.equal(r.outcome, 'critical');
    else if (r.total === 6) assert.equal(r.outcome, 'full');
    else if (r.total >= 4) assert.equal(r.outcome, 'partial');
    else assert.equal(r.outcome, 'bad');
    const z = e.check('action', { self: c, action: 'tinker' }); // 0 dots
    assert.equal(z.total, Math.min(...z.dice));
    assert.notEqual(z.outcome, 'critical');
  }
  assert.deepEqual([...seen].sort(), ['bad', 'critical', 'full', 'partial']);
});

test('FitD: harm fills levels and overflows upward; harm gives penalties', () => {
  const e = engineFitd();
  const c = e.createEntity('cutter', { controller: 'ai' }); // not a PC: no auto-resist
  e.runEffects([{ type: 'damage', amount: '1' }, { type: 'damage', amount: '1' }], { target: c });
  assert.equal(c.attributes.harm1, 2);
  assert.equal(c.stat('effect_penalty'), 1);
  e.runEffects([{ type: 'damage', amount: '1' }], { target: c }); // lesser full: becomes moderate
  assert.equal(c.attributes.harm2, 1);
  assert.equal(c.stat('dice_penalty'), 1);
  assert.equal(c.stat('harm_level'), 2);
  e.runEffects([{ type: 'heal', amount: '1' }], { target: c });
  assert.equal(c.attributes.harm2, 0);
  assert.equal(c.attributes.harm1, 2);
});

test('FitD: PCs resist harm automatically (stress = 6 - highest die), armor absorbs first', () => {
  const e = engineFitd(3);
  const c = e.createEntity('cutter');
  e.addToParty(c);
  const thug = e.createEntity('mook');
  e.runEffects([{ type: 'damage', amount: '2', on: 'self', from: 'target' }], { self: c, target: thug });
  // resisted from moderate down to lesser (or avoided); stress paid
  assert.ok(c.stat('harm_level') <= 1);
  assert.ok(c.resources.stress >= 0 && c.resources.stress <= 6);
});

test('FitD: stress overflow means trauma and being taken out', () => {
  const e = engineFitd();
  const c = e.createEntity('cutter');
  e.addToParty(c);
  e.combat = { isHostile: () => false, combatants: [] }; // pretend we're fighting
  e.runEffects([{ type: 'stress', amount: 10, on: 'self' }], { self: c });
  e.combat = null;
  assert.equal(c.attributes.trauma, 1);
  assert.equal(c.resources.stress, 0);
  assert.ok(c.isDefeated);
});

test('FitD: tough foes are progress clocks', () => {
  const e = engineFitd();
  const b = e.createEntity('boss');
  e.runEffects([{ type: 'damage', amount: '2' }], { target: b });
  assert.equal(e.state.clocks[`take_out_${b.id}`].filled, 2);
  assert.ok(!b.isDefeated);
  e.runEffects([{ type: 'damage', amount: '3' }], { target: b });
  assert.ok(b.isDefeated);
  assert.equal(e.eval(`clocks.take_out_${b.id}.done`), true);
});

test('FitD: enemies never attack; the party wins through its own rolls', () => {
  let wins = 0;
  for (let s = 1; s <= 20; s++) {
    const e = engineFitd(s);
    e.addToParty(e.createEntity('cutter'));
    const c = e.startCombat({ enemies: ['mook', 'mook'] });
    const lines = [];
    e.events.on('log', (l) => lines.push(l.text));
    c.runAI({ includePlayers: true });
    assert.ok(!lines.some((l) => l.startsWith('Thug uses')), 'enemies should not take actions');
    if (c.winner === 'party') wins++;
  }
  assert.ok(wins >= 19, `won only ${wins}/20`);
});

test('FitD: desperate rolls mark XP; advances raise favored actions; downtime clears stress', () => {
  const e = engineFitd(2);
  const c = e.createEntity('cutter', { meta: { favored: ['skirmish'] } });
  e.addToParty(c);
  for (let i = 0; i < 6; i++) e.check('action', { self: c, action: 'skirmish', position: 3 });
  assert.equal(c.level, 2);
  assert.equal(c.attributes.skirmish, 3);
  c.resources.stress = 5;
  e.rest('long');
  assert.ok(c.resources.stress < 5);
});

test('FitD: difficulty shifts harm levels', () => {
  const story = engineFitd(1, 'story');
  const pc = story.createEntity('cutter', { controller: 'ai' });
  pc.controller = 'player'; pc.faction = 'party';
  story.state.party.push(pc.id);
  story.ruleset = { ...fitd, autoResist: 'false' };
  story.runEffects([{ type: 'damage', amount: '1', on: 'self', from: 'target' }], { self: pc, target: story.createEntity('mook') });
  assert.equal(pc.stat('harm_level'), 0, 'story mode: lesser harm is avoided');
});

// ====================================================================== shared engine features
test('clocks, patch modules and the ?? operator work with any ruleset', () => {
  const e = engineFitd();
  e.runEffects([{ type: 'clock', clock: 'alarm', label: 'Alarm', segments: 4, tick: 3, onComplete: [{ type: 'setFlag', flag: 'alarm' }] }]);
  assert.equal(e.eval('clocks.alarm.filled'), 3);
  e.runEffects([{ type: 'clock', clock: 'alarm', tick: 2 }]);
  assert.equal(e.state.flags.alarm, true);
  e.loadModule({ patch: true, templates: { mook: { attributes: { threat: 3 }, tags: ['armed'] } } });
  const m = e.createEntity('mook');
  assert.equal(m.attributes.threat, 3);
  assert.ok(m.hasTag('mook') && m.hasTag('armed'));
  assert.equal(e.eval("self.equipped('weapon').range ?? 1", { self: m }), 1);
});
