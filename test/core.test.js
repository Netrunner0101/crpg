import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, evaluate, Random, validateModule, mergeTemplates } from '../src/index.js';
import d20 from '../rulesets/d20.js';
import twoD6 from '../rulesets/2d6.js';

// ------------------------------------------------------------------ expressions
test('expressions: math, logic, ternary, strings', () => {
  assert.equal(evaluate('1 + 2 * 3'), 7);
  assert.equal(evaluate('(1 + 2) * 3'), 9);
  assert.equal(evaluate('-2 + 5'), 3);
  assert.equal(evaluate('10 % 4'), 2);
  assert.equal(evaluate('3 > 2 && 1 >= 1'), true);
  assert.equal(evaluate('not false or 0'), true);
  assert.equal(evaluate('5 > 3 ? "big" : "small"'), 'big');
  assert.equal(evaluate("'resist_' + 'fire'"), 'resist_fire');
  assert.equal(evaluate('max(1, 4, 2) + floor(7 / 2) + clamp(15, 0, 10)'), 4 + 3 + 10);
});

test('expressions: variables, paths and methods', () => {
  const scope = { a: { b: { c: 4 } }, hero: { name: 'Ash', greet: (x) => `hi ${x}` } };
  assert.equal(evaluate('a.b.c * 2', scope), 8);
  assert.equal(evaluate("hero.greet('you')", scope), 'hi you');
  assert.equal(evaluate('a.missing', scope), undefined);
  assert.equal(evaluate('a.missing + 1', scope), 1);
  assert.throws(() => evaluate('nope + 1', scope), /Unknown variable "nope"/);
  assert.throws(() => evaluate('1 +'), SyntaxError);
});

test('expressions: dice are rolled and traced', () => {
  const rng = new Random(123);
  for (let i = 0; i < 200; i++) {
    const v = evaluate('2d6 + 1', {}, { rng });
    assert.ok(v >= 3 && v <= 13);
    const d = evaluate('d20', {}, { rng });
    assert.ok(d >= 1 && d <= 20);
    const p = evaluate('d%', {}, { rng });
    assert.ok(p >= 1 && p <= 100);
  }
  const trace = { rolls: [] };
  const v = evaluate('4d6kh3', {}, { rng, trace });
  assert.equal(trace.rolls[0].dice.length, 4);
  assert.equal(trace.rolls[0].kept.length, 3);
  assert.equal(v, trace.rolls[0].kept.reduce((a, b) => a + b, 0));
  assert.ok(Math.min(...trace.rolls[0].kept) >= Math.min(...trace.rolls[0].dice));
  // roll() takes a string, so dice can come from data such as weapon damage
  assert.ok(evaluate("roll('1d4')", {}, { rng }) <= 4);
  // identifiers that look like dice are not dice
  assert.equal(evaluate('d20x', { d20x: 5 }), 5);
  assert.equal(evaluate('o.d6', { o: { d6: 2 } }), 2);
});

test('random: same seed, same sequence', () => {
  const a = new Random(99); const b = new Random(99);
  for (let i = 0; i < 50; i++) assert.equal(a.die(20), b.die(20));
  const c = Random.fromJSON(a.toJSON());
  assert.equal(c.next(), a.next());
});

// ------------------------------------------------------------------ entities & templates
const mod = {
  items: {
    sword: { name: 'Sword', slot: 'weapon', damage: '1d8' },
    plate: { name: 'Plate', slot: 'armor', modifiers: { defense: 6 } },
    potion: { name: 'Potion', consumable: true, use: [{ type: 'heal', amount: '100' }] },
  },
  templates: {
    dwarf: { attributes: { vigor: 2 }, tags: ['dwarf'], actions: [] },
    fighter: { attributes: { might: 3, life_die: 10 }, equipment: { weapon: 'sword' } },
    brokk: { extends: ['dwarf', 'fighter'], name: 'Brokk', attributes: { vigor: 3 } },
    dummy: { name: 'Dummy', attributes: { life_die: 4, base_defense: 5 }, faction: 'enemy', rewards: [{ type: 'giveXP', amount: 300 }] },
  },
};

test('templates compose with extends; later layers override', () => {
  const e = new Engine({ ruleset: d20, seed: 1 }).loadModule(mod);
  const b = e.createEntity('brokk');
  assert.equal(b.attributes.might, 3);
  assert.equal(b.attributes.vigor, 3);
  assert.ok(b.hasTag('dwarf'));
  assert.equal(b.equipment.weapon, 'sword');
  assert.equal(b.stat('atk_bonus'), 5); // training 2 + might 3
  assert.equal(b.resources.hp, 10 + 3); // life die + vigor at level 1
  assert.deepEqual(mergeTemplates({ a: [1], o: { x: 1 } }, { a: [2], o: { y: 2 } }), { a: [1, 2], o: { x: 1, y: 2 } });
});

test('items: equipment modifiers, consumables', () => {
  const e = new Engine({ ruleset: d20, seed: 1 }).loadModule(mod);
  const b = e.createEntity('brokk');
  const def = b.stat('defense');
  b.addItem('plate');
  b.equip('plate');
  assert.equal(b.stat('defense'), def + 6);
  b.unequip('armor');
  assert.equal(b.stat('defense'), def);
  b.resources.hp = 1;
  b.addItem('potion', 2);
  e.useItem(b, 'potion');
  assert.equal(b.resources.hp, b.resourceMax('hp'));
  assert.equal(b.count('potion'), 1);
});

test('conditions: modifiers, damage over time, expiry', () => {
  const e = new Engine({ ruleset: d20, seed: 5 }).loadModule(mod);
  const b = e.createEntity('brokk');
  const def = b.stat('defense');
  e.applyCondition(b, 'stunned');
  assert.ok(b.hasTag('incapacitated'));
  assert.equal(b.stat('defense'), def - 2);
  e.tickConditions(b, 'turnEnd');
  assert.ok(!b.hasCondition('stunned'));
  const hp = b.resources.hp;
  e.applyCondition(b, 'poisoned');
  for (let i = 0; i < 3; i++) { e.tickConditions(b, 'turnStart'); e.tickConditions(b, 'turnEnd'); }
  assert.ok(b.resources.hp < hp);
  assert.ok(!b.hasCondition('poisoned'));
});

test('d20 checks: crit and fumble on natural rolls', () => {
  const e = new Engine({ ruleset: d20, seed: 3 });
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const r = e.check('attack', { bonus: 0, dc: 11 });
    seen.add(r.outcome);
    if (r.natural === 20) assert.equal(r.outcome, 'critical');
    if (r.natural === 1) assert.equal(r.outcome, 'fumble');
    if (r.outcome === 'success') assert.ok(r.total >= 11);
  }
  assert.deepEqual([...seen].sort(), ['critical', 'failure', 'fumble', 'success']);
});

test('XP and level up via progression table', () => {
  const e = new Engine({ ruleset: d20, seed: 1 }).loadModule(mod);
  const b = e.createEntity('brokk');
  const hp1 = b.resourceMax('hp');
  e.grantXP(b, 950);
  assert.equal(b.level, 3);
  assert.ok(b.resourceMax('hp') > hp1);
  assert.equal(b.resources.hp, b.resourceMax('hp'));
});

// ------------------------------------------------------------------ combat
test('d20 combat: party beats a dummy, rewards are paid', () => {
  const e = new Engine({ ruleset: d20, seed: 11 }).loadModule(mod);
  const b = e.createEntity('brokk');
  e.addToParty(b);
  const ends = [];
  e.events.on('combat:end', ({ winner }) => ends.push(winner));
  const c = e.startCombat({ enemies: ['dummy'], onVictory: [{ type: 'setFlag', flag: 'won' }] });
  c.runAI({ includePlayers: true });
  assert.deepEqual(ends, ['party']);
  assert.equal(e.combat, null);
  assert.equal(e.state.flags.won, true);
  assert.equal(b.xp, 300);
  assert.equal(b.level, 2);
});

test('combat enforces turn order and action economy', () => {
  const e = new Engine({ ruleset: d20, seed: 2 }).loadModule(mod);
  const b = e.createEntity('brokk');
  e.addToParty(b);
  const c = e.startCombat({ enemies: ['dummy'] });
  c.runAI(); // let the dummy go if it won initiative
  if (!e.combat) return;
  assert.equal(c.current, b);
  const dummy = c.sides.enemy[0];
  assert.throws(() => c.perform(dummy, 'attack', b), /not Dummy's turn/);
  c.perform(b, 'attack', dummy);
  if (e.combat) {
    assert.throws(() => c.perform(b, 'attack', dummy), /cannot afford/);
    assert.equal(c.actionsFor(b).find((a) => a.id === 'attack').reason, 'cannot afford');
  }
});

test('2d6 ruleset: bands give strong / weak / miss and side initiative', () => {
  const e = new Engine({ ruleset: twoD6, seed: 4 });
  const outcomes = new Set();
  for (let i = 0; i < 300; i++) {
    const r = e.check('move', { self: { stat: () => 0 }, stat: 'might' });
    outcomes.add(r.outcome);
    if (r.total >= 10) assert.equal(r.outcome, 'strong');
    else if (r.total >= 7) assert.equal(r.outcome, 'weak');
    else assert.equal(r.outcome, 'miss');
  }
  assert.equal(outcomes.size, 3);

  e.loadModule({ templates: {
    hero: { name: 'Kit', attributes: { might: 2, toughness: 8 } },
    rat: { name: 'Rat', attributes: { might: -1, toughness: 3, harm_dealt: 1 } },
  } });
  const kit = e.createEntity('hero');
  e.addToParty(kit);
  const c = e.startCombat({ enemies: ['rat', 'rat'] });
  assert.equal(c.order[0], kit, 'party acts first in side initiative');
  c.runAI({ includePlayers: true });
  assert.equal(e.combat, null);
});

test('a custom ruleset defined inline: d100 roll-under', () => {
  const d100 = {
    id: 'd100',
    attributes: { skill: { default: 40 }, body: { default: 10 } },
    resources: { hp: { max: 'body' } },
    checks: {
      percentile: {
        roll: 'd%', target: 'self.skill + bonus', compare: '<=', defaults: { bonus: 0 },
        critical: 'natural <= floor(self.skill / 5)', fumble: 'natural >= 96',
      },
    },
    combat: { initiative: 'self.skill', turn: { action: 1 } },
    actions: {
      punch: { name: 'Punch', target: 'enemy', cost: { action: 1 }, check: { id: 'percentile' },
        on: { success: [{ type: 'damage', amount: '1d3' }], critical: [{ type: 'damage', amount: '6' }] } },
    },
    defaultActions: ['punch'],
  };
  const e = new Engine({ ruleset: d100, seed: 8 });
  e.loadModule({ templates: { brawler: { name: 'Brawler', attributes: { skill: 70 } }, thug: { name: 'Thug', faction: 'enemy' } } });
  const p = e.createEntity('brawler');
  e.addToParty(p);
  for (let i = 0; i < 100; i++) {
    const r = e.check('percentile', { self: p });
    if (r.outcome === 'success') assert.ok(r.total <= 70);
  }
  e.startCombat({ enemies: ['thug'] }).runAI({ includePlayers: true });
  assert.equal(e.combat, null);
});

// ------------------------------------------------------------------ events & plugins
test('plugins and events can change the rules without touching the engine', () => {
  const e = new Engine({ ruleset: d20, seed: 1 }).loadModule(mod);
  // plugin: a new effect type + a damage hook (all damage halved for "stoneskin")
  e.use({
    id: 'stoneskin-plugin',
    install(engine) {
      engine.effects.define('stoneskin', (eng, fx, ctx) => ctx.target.tags.add('stoneskin'));
      engine.events.on('damage:before', (p) => { if (p.target.hasTag('stoneskin')) p.amount = Math.floor(p.amount / 2); });
    },
  });
  const b = e.createEntity('brokk');
  e.runEffects([{ type: 'stoneskin' }], { target: b });
  const hp = b.resources.hp;
  e.runEffects([{ type: 'damage', amount: '10' }], { target: b });
  assert.equal(b.resources.hp, hp - 5);
  // cancelling an effect
  const off = e.events.on('effect:heal', (p) => { p.cancel = true; });
  e.runEffects([{ type: 'heal', amount: '100' }], { target: b });
  assert.equal(b.resources.hp, hp - 5);
  off();
});

test('effects: if / chance / random / flags / script', () => {
  const e = new Engine({ ruleset: d20, seed: 1 });
  e.scripts.define('double', (eng, ctx, args) => { eng.state.flags.n *= args.by; });
  e.runEffects([
    { type: 'setFlag', flag: 'n', value: '2' },
    { type: 'incFlag', flag: 'n', amount: 3 },
    { type: 'if', cond: 'flags.n == 5', then: [{ type: 'setFlag', flag: 'ok' }] },
    { type: 'script', script: 'double', args: { by: 2 } },
    { type: 'chance', chance: 100, do: [{ type: 'setFlag', flag: 'lucky' }] },
    { type: 'random', table: [{ weight: 1, do: [{ type: 'setFlag', flag: 'rolled' }] }] },
    { type: 'setFlag', flag: 'skipped', if: 'false' },
  ]);
  assert.deepEqual(e.state.flags, { n: 10, ok: true, lucky: true, rolled: true });
});

// ------------------------------------------------------------------ dialogue
test('dialogue: conditions, checks, effects, routing', () => {
  const e = new Engine({ ruleset: d20, seed: 1 }).loadModule({
    ...mod,
    dialogues: {
      gate: {
        start: 'r',
        nodes: {
          r: { route: [{ if: 'flags.open', goto: 'open' }, { goto: 'ask' }] },
          ask: {
            text: 'Halt, {self.name}!',
            options: [
              { text: 'Bribe', if: "self.hasItem('sword')", do: [{ type: 'setFlag', flag: 'open' }], goto: 'open' },
              { text: 'Lift the gate', check: { id: 'skill', stat: 'might', dc: 1 }, outcomes: { success: 'open', failure: 'ask' } },
              { text: 'Secret', if: 'false' },
              { text: 'Greyed', disabledIf: 'true', showDisabled: true },
            ],
          },
          open: { text: 'Pass.', do: [{ type: 'setFlag', flag: 'open' }] },
        },
      },
    },
  });
  const b = e.createEntity('brokk');
  e.addToParty(b);
  let v = e.dialogue.start('gate');
  assert.equal(v.text, 'Halt, Brokk!');
  assert.deepEqual(v.options.map((o) => [o.text, o.disabled]), [['Bribe', false], ['Lift the gate', false], ['Greyed', true]]);
  v = e.dialogue.choose(1);
  assert.equal(v.node, 'open');
  assert.equal(e.dialogue.continue(), null);
  v = e.dialogue.start('gate');
  assert.equal(v.node, 'open', 'route skips ahead once the flag is set');
  assert.throws(() => e.dialogue.choose(3));
});

// ------------------------------------------------------------------ world
test('world: movement, triggers, pathfinding, save/load of map state', () => {
  const content = {
    ...mod,
    tiles: { mud: { passable: true, moveCost: 3, glyph: '~' } },
    maps: {
      room: {
        layout: [
          '#######',
          '#@..~.#',
          '#.###.#',
          '#....X#',
          '#######',
        ],
        legend: {
          '#': 'wall', '.': 'floor', '~': 'mud',
          '@': { tile: 'floor', start: true },
          X: { tile: 'floor', trigger: { on: 'enter', once: true, do: [{ type: 'incFlag', flag: 'x' }] } },
        },
        triggers: [{ on: 'bump', at: [0, 1], do: [{ type: 'setFlag', flag: 'bumped' }] }],
      },
    },
  };
  const e = new Engine({ ruleset: d20, seed: 1 }).loadModule(content);
  e.addToParty(e.createEntity('brokk'));
  e.world.enter('room');
  const hero = e.leader;
  assert.deepEqual([hero.position.x, hero.position.y], [1, 1]);
  assert.equal(e.world.moveParty(-1, 0), false);
  assert.equal(e.state.flags.bumped, true);

  const path = e.world.findPath(hero.position, { x: 5, y: 3 });
  assert.ok(path.every((p) => e.world.tileAt(p.x, p.y).id !== 'mud'), 'A* avoids the expensive mud');
  for (const p of path) e.world.moveParty(p.x - hero.position.x, p.y - hero.position.y);
  assert.equal(e.state.flags.x, 1);
  e.world.moveParty(-1, 0); e.world.moveParty(1, 0);
  assert.equal(e.state.flags.x, 1, 'once-triggers fire once');

  e.world.setTile(3, 2, 'floor');
  const saved = JSON.parse(JSON.stringify(e.save()));
  const e2 = new Engine({ ruleset: d20 }).loadModule(content);
  e2.load(saved);
  assert.equal(e2.world.tileAt(3, 2).id, 'floor');
  assert.deepEqual(e2.leader.position, hero.position);
  e2.world.moveParty(-1, 0); e2.world.moveParty(1, 0);
  assert.equal(e2.state.flags.x, 1, 'fired triggers survive save/load');
  assert.ok(e.world.lineOfSight({ x: 1, y: 1 }, { x: 5, y: 1 }));
  assert.ok(!e.world.lineOfSight({ x: 2, y: 1 }, { x: 2, y: 3 }), 'walls block sight');
});

test('validator reports broken references', () => {
  const e = new Engine({ ruleset: d20 }).loadModule({
    actions: { bad: { name: 'Bad', check: { id: 'nope' }, effects: [{ type: 'explode' }] } },
    templates: { t: { extends: 'ghost', items: ['unobtainium'] } },
    dialogues: { d: { start: 'a', nodes: { a: { text: 'x', options: [{ text: 'go', goto: 'missing', if: '1 +' }] } } } },
  });
  const problems = validateModule(e).join('\n');
  assert.match(problems, /unknown check "nope"/);
  assert.match(problems, /unknown effect type "explode"/);
  assert.match(problems, /extends unknown template "ghost"/);
  assert.match(problems, /unknown item "unobtainium"/);
  assert.match(problems, /missing node "missing"/);
  assert.match(problems, /does not parse/);
});
