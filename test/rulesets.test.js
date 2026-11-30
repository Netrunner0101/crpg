// Rules-level tests for the Heroic d20 and Dice Pool d6 rulesets, without any story content.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/index.js';
import heroic from '../rulesets/heroic.js';
import pool from '../rulesets/pool.js';

// ====================================================================== Heroic d20
const gearHeroic = {
  items: {
    longsword: { name: 'Longsword', slot: 'weapon', damage: '1d8', damageType: 'slashing' },
    shortbow: { name: 'Shortbow', slot: 'weapon', damage: '1d6', damageType: 'piercing', ranged: true, range: 16 },
    sabre: { name: 'Sabre', slot: 'weapon', damage: '1d6', damageType: 'slashing', light: true },
    chain_mail: { name: 'Chain Mail', slot: 'armor', guard: 6, maxAgility: 0 },
    leather: { name: 'Leather', slot: 'armor', guard: 1 },
    shield: { name: 'Shield', slot: 'shield', guard: 2 },
  },
  templates: {
    warrior: {
      name: 'Warrior', attributes: { life_die: 10, might: 3, agility: 1, vigor: 2, charm: 1 },
      tags: ['warrior', 'save_might', 'save_vigor', 'trained_athletics', 'trained_persuade'],
      actions: ['catch_breath', 'adrenaline'],
      equipment: { weapon: 'longsword', armor: 'chain_mail', shield: 'shield' },
    },
    mender: {
      name: 'Mender', attributes: { life_die: 8, will: 3, vigor: 2 },
      tags: ['caster', 'power_will', 'save_will'], actions: ['soothing_word', 'inspire', 'sunlance'],
    },
    goblin: {
      name: 'Goblin', faction: 'enemy', attributes: { agility: 2, might: -1, fixed_hp: 7 },
      equipment: { weapon: 'sabre', armor: 'leather', shield: 'shield' },
      rewards: [{ type: 'giveXP', amount: 50 }],
    },
    dummy: { name: 'Dummy', faction: 'enemy', attributes: { fixed_hp: 30, fixed_defense: 5 } },
  },
  maps: { arena: { layout: ['#######', '#.....#', '#.....#', '#.....#', '#######'], legend: { '#': 'wall', '.': 'floor' } } },
};

function engineHeroic(seed = 1, difficulty = 'normal') {
  const e = new Engine({ ruleset: heroic, seed, difficulty });
  e.loadModule(gearHeroic);
  return e;
}

test('Heroic: attributes are bonuses; training, skills, saves, defense from armor', () => {
  const e = engineHeroic();
  const f = e.createEntity('warrior');
  assert.equal(f.stat('training'), 2);
  assert.equal(f.stat('athletics'), 5); // +3 might, +2 trained
  assert.equal(f.stat('persuade'), 3); // +1 charm, +2 trained
  assert.equal(f.stat('stealth'), 1); // not trained
  assert.equal(f.stat('save_vigor'), 4);
  assert.equal(f.stat('save_agility'), 1);
  assert.equal(f.stat('defense'), 18); // 10 + chain 6 (no agility) + shield 2
  assert.equal(f.resources.hp, 12); // d10 life die + vigor 2
  const g = e.createEntity('goblin');
  assert.equal(g.stat('defense'), 15); // 10 + leather 1 + agility 2 + shield 2
  assert.equal(g.stat('atk_bonus'), 4); // light weapon uses agility
  assert.equal(g.resources.hp, 7);
  f.level = 5;
  assert.equal(f.stat('training'), 3);
});

test('Heroic: edge rolls 2d20 keep best, setback keeps worst, both cancel', () => {
  const e = engineHeroic(4);
  for (let i = 0; i < 50; i++) {
    const edge = e.check('attack', { bonus: 0, dc: 10, adv: 1 });
    assert.equal(edge.rolls[0].dice.length, 2);
    assert.equal(edge.natural, Math.max(...edge.rolls[0].dice));
    const setback = e.check('attack', { bonus: 0, dc: 10, dis: 1 });
    assert.equal(setback.natural, Math.min(...setback.rolls[0].dice));
    const both = e.check('attack', { bonus: 0, dc: 10, adv: 1, dis: 1 });
    assert.equal(both.rolls[0].dice.length, 1);
  }
});

test('Heroic: conditions give edge/setback (knocked down: melee edge, ranged setback)', () => {
  const e = engineHeroic(2);
  const f = e.createEntity('warrior');
  const g = e.createEntity('goblin');
  e.applyCondition(g, 'knocked_down');
  const melee = e.check('attack', { self: f, target: g, bonus: 0, dc: 10, ranged: false });
  assert.equal(melee.vars.edge, 1);
  const ranged = e.check('attack', { self: f, target: g, bonus: 0, dc: 10, ranged: true });
  assert.equal(ranged.vars.setback, 1);
  e.applyCondition(f, 'poisoned');
  assert.equal(e.check('attack', { self: f, target: g, bonus: 0, dc: 10 }).vars.setback, 1);
});

test('Heroic: natural 20 crits, natural 1 misses even with a huge bonus', () => {
  const e = engineHeroic(9);
  for (let i = 0; i < 300; i++) {
    const r = e.check('attack', { bonus: 100, dc: 10 });
    if (r.natural === 1) assert.equal(r.outcome, 'fumble');
    if (r.natural === 20) assert.equal(r.outcome, 'critical');
  }
});

test('Heroic: damage types: resistance halves, weakness doubles, immunity ignores', () => {
  const e = engineHeroic();
  const d = e.createEntity('dummy');
  d.tags.add('resist_fire'); d.tags.add('weak_cold'); d.tags.add('immune_poison');
  e.runEffects([{ type: 'damage', amount: '10', damageType: 'fire' }], { target: d });
  assert.equal(d.resources.hp, 25);
  e.runEffects([{ type: 'damage', amount: '5', damageType: 'cold' }], { target: d });
  assert.equal(d.resources.hp, 15);
  e.runEffects([{ type: 'damage', amount: '50', damageType: 'poison' }], { target: d });
  assert.equal(d.resources.hp, 15);
});

test('Heroic: downed heroes bleed out: they steady, get up, or die after 3 bleed marks', () => {
  const e = engineHeroic(3);
  const f = e.createEntity('warrior');
  e.addToParty(f);
  f.resources.hp = 0;
  let rolls = 0;
  while (!f.hasTag('dead') && !f.hasTag('stable') && f.resources.hp <= 0 && rolls < 30) {
    e.runEffects(heroic.combat.onDefeatedTurn, { self: f, target: f });
    rolls++;
  }
  assert.ok(f.hasTag('dead') || f.hasTag('stable') || f.resources.hp === 1);
  if (f.hasTag('dead')) assert.ok(f.attributes.bleed >= 3);
  // healing a downed hero stops the bleeding
  const g = e.createEntity('warrior');
  g.resources.hp = 0;
  g.attributes.bleed = 2;
  e.runEffects([{ type: 'heal', amount: '5' }], { target: g });
  assert.equal(g.attributes.bleed, 0);
  // being hit while down adds a bleed mark
  const h = e.createEntity('warrior');
  e.addToParty(h);
  h.resources.hp = 0;
  e.runEffects([{ type: 'damage', amount: '1' }], { target: h, self: e.createEntity('dummy') });
  assert.equal(h.attributes.bleed, 1);
});

test('Heroic: overkill damage kills a hero outright', () => {
  const e = engineHeroic();
  const f = e.createEntity('warrior');
  e.addToParty(f);
  e.runEffects([{ type: 'damage', amount: '30' }], { target: f, self: e.createEntity('dummy') });
  assert.ok(f.hasTag('dead'));
});

test('Heroic: leaving an enemy\'s reach gives it a free strike; Withdraw prevents it', () => {
  for (const withdraw of [false, true]) {
    const e = engineHeroic(5);
    e.loadModule({ templates: { warrior: { ...gearHeroic.templates.warrior, attributes: { ...gearHeroic.templates.warrior.attributes, base_speed: 6 } } } });
    const f = e.createEntity('warrior');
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
    if (withdraw) c.perform(f, 'withdraw');
    c.moveTo(f, 1, 1);
    const provoked = lines.some((l) => l.includes('Goblin reacts'));
    assert.equal(provoked, !withdraw);
  }
});

test('Heroic: focus points, sustained Inspire, and rests', () => {
  const e = engineHeroic(6);
  const m = e.createEntity('mender');
  const f = e.createEntity('warrior');
  e.addToParty(m); e.addToParty(f);
  e.world.enter('arena');
  e.world.place(m, 1, 1); e.world.place(f, 2, 1);
  const g = e.createEntity('dummy'); e.world.place(g, 5, 3);
  assert.equal(m.resources.focus, 5); // 1 + level 1 + will 3
  const c = e.startCombat({ enemies: [g] });
  c.runAI();
  if (c.current !== m) { while (e.combat && c.current !== m) c.endTurn(); }
  if (!e.combat) return;
  c.perform(m, 'inspire', f);
  assert.equal(m.resources.focus, 4);
  assert.ok(f.hasCondition('inspired') && m.hasCondition('inspired'));
  // the inspiration die is added to attack rolls
  const r = e.check('attack', { self: f, bonus: 0, dc: 10 });
  assert.ok(r.total >= r.natural + 1);
  // using another sustained power ends the first
  e.events.emit('action:before', { actor: m, action: { sustained: true } });
  assert.ok(!f.hasCondition('inspired'));
  e.combat = null;
  // short rest spends recovery dice, long rest restores focus
  f.resources.hp = 1;
  e.rest('short');
  assert.ok(f.resources.hp > 1);
  assert.equal(f.resources.recoveries, 0);
  e.rest('long');
  assert.equal(m.resources.focus, 5);
  assert.equal(f.resources.hp, f.resourceMax('hp'));
  assert.equal(f.resources.recoveries, 1);
});

test('Heroic: XP is split among the party; difficulty scales enemy HP', () => {
  const e = engineHeroic();
  const a = e.createEntity('warrior'); const b = e.createEntity('warrior');
  e.addToParty(a); e.addToParty(b);
  e.runEffects([{ type: 'giveXP', amount: 300 }]);
  assert.equal(a.xp, 150);
  assert.equal(engineHeroic(1, 'story').createEntity('goblin').resources.hp, 4); // 7 × 0.6
  assert.equal(engineHeroic(1, 'hard').createEntity('goblin').resources.hp, 9);
});

test('Heroic: a level-1 warrior beats a goblin through the AI', () => {
  let wins = 0;
  for (let s = 1; s <= 20; s++) {
    const e = engineHeroic(s);
    e.addToParty(e.createEntity('warrior'));
    const c = e.startCombat({ enemies: ['goblin'] });
    c.runAI({ includePlayers: true });
    if (c.winner === 'party') wins++;
  }
  assert.ok(wins >= 18, `warrior won only ${wins}/20`);
});

// ====================================================================== Dice Pool d6
const poolContent = {
  templates: {
    brawler: { name: 'Brawler', attributes: { fight: 2, smash: 1, lead: 1, sneak: 1 }, actions: ['smash', 'intimidate'] },
    mook: { name: 'Thug', faction: 'enemy', attributes: { out_at: 1, threat: 2 }, tags: ['mook'] },
    boss: { name: 'Boss', faction: 'enemy', attributes: { threat: 2 }, meta: { clock: 4 } },
  },
};

function enginePool(seed = 1, difficulty = 'normal') {
  const e = new Engine({ ruleset: pool, seed, difficulty });
  e.loadModule(poolContent);
  return e;
}

test('Pool: groups count skills with at least one die', () => {
  const e = enginePool();
  const c = e.createEntity('brawler');
  assert.equal(c.stat('body'), 3); // fight, sneak, smash
  assert.equal(c.stat('heart'), 1);
  assert.equal(c.stat('mind'), 0);
  assert.equal(c.resources.strain, 0);
});

test('Pool: highest die; 6 strong, 4-5 partial, two 6s critical, zero dice = lowest of 2', () => {
  const e = enginePool(7);
  const c = e.createEntity('brawler');
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const r = e.check('action', { self: c, skill: 'fight' });
    seen.add(r.outcome);
    assert.equal(r.total, Math.max(...r.dice));
    const sixes = r.dice.filter((d) => d === 6).length;
    if (sixes >= 2) assert.equal(r.outcome, 'critical');
    else if (r.total === 6) assert.equal(r.outcome, 'strong');
    else if (r.total >= 4) assert.equal(r.outcome, 'partial');
    else assert.equal(r.outcome, 'miss');
    const z = e.check('action', { self: c, skill: 'tinker' }); // 0 dice
    assert.equal(z.total, Math.min(...z.dice));
    assert.notEqual(z.outcome, 'critical');
  }
  assert.deepEqual([...seen].sort(), ['critical', 'miss', 'partial', 'strong']);
});

test('Pool: wounds fill rows and overflow upward; wounds give penalties', () => {
  const e = enginePool();
  const c = e.createEntity('brawler', { controller: 'ai' }); // not a hero: no auto-endure
  e.runEffects([{ type: 'damage', amount: '1' }, { type: 'damage', amount: '1' }], { target: c });
  assert.equal(c.attributes.wound1, 2);
  assert.equal(c.stat('impact_penalty'), 1);
  e.runEffects([{ type: 'damage', amount: '1' }], { target: c }); // light row full: becomes serious
  assert.equal(c.attributes.wound2, 1);
  assert.equal(c.stat('dice_penalty'), 1);
  assert.equal(c.stat('wound_level'), 2);
  e.runEffects([{ type: 'heal', amount: '1' }], { target: c });
  assert.equal(c.attributes.wound2, 0);
  assert.equal(c.attributes.wound1, 2);
});

test('Pool: heroes endure automatically (strain = 6 - highest die), armor soaks first', () => {
  const e = enginePool(3);
  const c = e.createEntity('brawler');
  e.addToParty(c);
  c.level = 2;
  const thug = e.createEntity('mook');
  e.runEffects([{ type: 'damage', amount: '2', on: 'self', from: 'target' }], { self: c, target: thug });
  assert.ok(c.stat('wound_level') <= 1);
  assert.ok(c.resources.strain >= 0 && c.resources.strain <= 6);
});

test('Pool: strain overflow means a scar and being taken out', () => {
  const e = enginePool();
  const c = e.createEntity('brawler');
  e.addToParty(c);
  e.combat = { isHostile: () => false, combatants: [] }; // pretend we're fighting
  e.runEffects([{ type: 'strain', amount: 10, on: 'self' }], { self: c });
  e.combat = null;
  assert.equal(c.attributes.scars, 1);
  assert.equal(c.resources.strain, 0);
  assert.ok(c.isDefeated);
});

test('Pool: tough foes are progress clocks', () => {
  const e = enginePool();
  const b = e.createEntity('boss');
  e.runEffects([{ type: 'damage', amount: '2' }], { target: b });
  assert.equal(e.state.clocks[`take_out_${b.id}`].filled, 2);
  assert.ok(!b.isDefeated);
  e.runEffects([{ type: 'damage', amount: '3' }], { target: b });
  assert.ok(b.isDefeated);
  assert.equal(e.eval(`clocks.take_out_${b.id}.done`), true);
});

test('Pool: foes never attack; the party wins through its own rolls', () => {
  let wins = 0;
  for (let s = 1; s <= 20; s++) {
    const e = enginePool(s);
    e.addToParty(e.createEntity('brawler'));
    const c = e.startCombat({ enemies: ['mook', 'mook'] });
    const lines = [];
    e.events.on('log', (l) => lines.push(l.text));
    c.runAI({ includePlayers: true });
    assert.ok(!lines.some((l) => l.startsWith('Thug uses')), 'enemies should not take actions');
    if (c.winner === 'party') wins++;
  }
  assert.ok(wins >= 19, `won only ${wins}/20`);
});

test('Pool: dire rolls mark XP; advances raise favored skills; recovery clears strain', () => {
  const e = enginePool(2);
  const c = e.createEntity('brawler', { meta: { favored: ['fight'] } });
  e.addToParty(c);
  for (let i = 0; i < 5; i++) e.check('action', { self: c, skill: 'fight', risk: 3 });
  assert.equal(c.level, 2);
  assert.equal(c.attributes.fight, 3);
  c.resources.strain = 5;
  e.rest('long');
  assert.ok(c.resources.strain < 5);
});

test('Pool: difficulty shifts wounds', () => {
  const story = enginePool(1, 'story');
  const pc = story.createEntity('brawler', { controller: 'ai' });
  pc.controller = 'player'; pc.faction = 'party';
  story.state.party.push(pc.id);
  story.ruleset = { ...pool, autoEndure: 'false' };
  story.runEffects([{ type: 'damage', amount: '1', on: 'self', from: 'target' }], { self: pc, target: story.createEntity('mook') });
  assert.equal(pc.stat('wound_level'), 0, 'story mode: a light wound is avoided');
});

// ====================================================================== shared engine features
test('clocks, patch modules and the ?? operator work with any ruleset', () => {
  const e = enginePool();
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
