// Home-made rules systems (rulesets/custom.js): any dice, built from a JSON description.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Creator, exampleProject } from '../src/index.js';
import { buildRuleset, normalizeRules, RULE_PRESETS, rulesProblems, simulate, rulesetFor, describeRoll } from '../rulesets/index.js';

test('every preset builds, has no problems and plays a fight to the end', () => {
  for (const [id, preset] of Object.entries(RULE_PRESETS)) {
    const rs = buildRuleset(preset.rules);
    assert.deepEqual(rulesProblems(preset.rules, Engine), [], id);
    const c = new Creator(rs, exampleProject(rs));
    assert.deepEqual(c.validate(), [], id);
    let ended = 0;
    for (let s = 1; s <= 5; s++) {
      const e = new Engine({ ruleset: rs, seed: s });
      e.loadModule(c.build());
      e.newGame();
      const fight = e.startCombat({ enemies: ['bandit'] });
      for (let i = 0; i < 200 && e.combat; i++) e.combat.runAI({ includePlayers: true });
      if (fight.winner) ended++;
    }
    assert.equal(ended, 5, `${id}: fights end`);
  }
});

test('all dice sizes work in every style', () => {
  for (const style of ['over', 'under', 'pool', 'highest', 'bands']) {
    for (const die of [4, 6, 8, 10, 12, 20, 100]) {
      const rules = { style, die, count: style === 'bands' ? 2 : 1, hitOn: Math.ceil(die / 2), strong: die, partial: Math.ceil(die / 2), crit: 0, fumble: 0, dc: 1 };
      const e = new Engine({ ruleset: buildRuleset(rules), seed: die });
      for (let i = 0; i < 30; i++) {
        const r = e.check('attack', { bonus: 3, dc: 1 });
        for (const d of r.dice) assert.ok(d >= 1 && d <= die, `${style} d${die}: rolled ${d}`);
      }
    }
  }
});

test('roll-over: d20 + bonus against a target, crits and fumbles', () => {
  const e = new Engine({ ruleset: buildRuleset({ style: 'over', die: 20, crit: 19, fumble: 2 }), seed: 3 });
  for (let i = 0; i < 300; i++) {
    const r = e.check('attack', { bonus: 2, dc: 12 });
    if (r.natural >= 19) assert.equal(r.outcome, 'critical');
    else if (r.natural <= 2) assert.equal(r.outcome, 'fumble');
    else assert.equal(r.success, r.total >= 12);
  }
});

test('roll-under: d100 equal to or under skill minus difficulty', () => {
  const e = new Engine({ ruleset: buildRuleset(RULE_PRESETS.d100_under.rules), seed: 4 });
  for (let i = 0; i < 300; i++) {
    const r = e.check('attack', { bonus: 50, dc: 10 });
    if (r.natural <= 5) assert.equal(r.outcome, 'critical');
    else if (r.natural >= 96) assert.equal(r.outcome, 'fumble');
    else assert.equal(r.success, r.total <= 40);
  }
  const odds = simulate(RULE_PRESETS.d100_under.rules, Engine, { bonus: 50, dc: 0, times: 4000 });
  assert.ok(Math.abs(odds.success - 0.5) < 0.04, `about 50%, got ${odds.success}`);
});

test('dice pools count hits: each die at or above hitOn is a hit', () => {
  const e = new Engine({ ruleset: buildRuleset({ style: 'pool', die: 10, hitOn: 7, crit: 0, dc: 2 }), seed: 5 });
  for (let i = 0; i < 200; i++) {
    const r = e.check('attack', { bonus: 5, dc: 2 });
    assert.equal(r.dice.length, 5);
    assert.equal(r.total, r.dice.filter((d) => d >= 7).length);
    assert.equal(r.success, r.total >= 2);
  }
});

test('keep-highest pools and bands give strong / partial / miss', () => {
  const hi = new Engine({ ruleset: buildRuleset({ style: 'highest', die: 6, strong: 6, partial: 4 }), seed: 6 });
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const r = hi.check('attack', { bonus: 2, dc: 0 });
    seen.add(r.outcome);
    if (r.outcome !== 'critical') assert.equal(r.outcome, r.total >= 6 ? 'strong' : r.total >= 4 ? 'partial' : 'miss');
  }
  assert.ok(seen.has('strong') && seen.has('partial') && seen.has('miss'));
  const bands = new Engine({ ruleset: buildRuleset(RULE_PRESETS.two_d6_bands.rules), seed: 7 });
  for (let i = 0; i < 100; i++) {
    const r = bands.check('attack', { bonus: 1, dc: 0 });
    assert.equal(r.outcome, r.total >= 10 ? 'strong' : r.total >= 7 ? 'partial' : 'miss');
  }
});

test('formulas use attribute ids; armor can raise defense or soak damage', () => {
  const rules = normalizeRules({ hp: '10 + vigor * 3', defense: '10 + agility', armor: 'soak', guard: { light: 2, medium: 2, heavy: 3, shield: 1 } });
  const rs = buildRuleset(rules);
  const e = new Engine({ ruleset: rs, seed: 1 });
  e.loadModule({ items: rs.create.armory(), templates: { a: { name: 'A', attributes: { vigor: 2, agility: 3 }, equipment: { armor: 'light_armor' } } } });
  const a = e.createEntity('a');
  assert.equal(a.resources.hp, 16);
  assert.equal(a.stat('defense'), 13);
  assert.equal(a.stat('soak'), 2);
  e.runEffects([{ type: 'damage', amount: '5' }], { target: a });
  assert.equal(a.resources.hp, 13);
});

test('attribute ids that clash with built-in names are reported, not used', () => {
  const problems = rulesProblems({ attributes: [{ id: 'round', label: 'Round' }, { id: 'grit', label: 'Grit' }] }, Engine);
  assert.ok(problems.some((p) => p.includes('reserved')));
  assert.deepEqual(normalizeRules({ attributes: [{ id: 'combat' }, { id: 'grit' }] }).attributes.map((a) => a.id), ['grit']);
  assert.ok(rulesProblems({ hp: '10 + nonsense' }, Engine).some((p) => p.startsWith('Hit points formula')));
});

test('custom rules travel with the game: project → module → player', () => {
  const rules = normalizeRules(RULE_PRESETS.d6_pool.rules);
  const rs = buildRuleset(rules);
  const c = new Creator(rs, exampleProject(rs));
  assert.equal(c.project.ruleset, 'custom');
  const mod = JSON.parse(JSON.stringify(c.build()));
  assert.equal(mod.ruleset, 'custom');
  assert.equal(mod.rules.die, 6);
  const played = rulesetFor(mod);
  assert.equal(played.name, 'Hit Pool');
  const e = new Engine({ ruleset: played, seed: 1 });
  e.loadModule(mod);
  e.newGame();
  assert.ok(e.leader);
  assert.equal(rulesetFor('fitd').id, 'pool');
  assert.match(describeRoll(rules), /each 5\+ is a hit/);
});
