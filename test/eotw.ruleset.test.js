// EndOfTheWorld d20: the eotw ruleset is Heroic's math with new data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, validateModule } from '../src/index.js';
import eotw, { SKILLS, DAMAGE_TYPES, ORIGINS } from '../rulesets/eotw.js';

const CLASSES = ['techsoldier', 'smoothblade', 'medic', 'hypecaster'];

function engineWithClasses(seed = 7) {
  const engine = new Engine({ ruleset: eotw, seed, difficulty: 'hard' });
  const templates = {};
  for (const id of CLASSES) templates[id] = { name: id, ...eotw.create.character({ class: id }) };
  templates.raider = { name: 'Raider', faction: 'enemy', ...eotw.create.enemy({ tier: 'normal', level: 1 }) };
  engine.loadModule({ items: eotw.create.armory(), templates });
  return engine;
}

test('eotw: attributes, 8 skills, 6 damage types, level cap 10', () => {
  assert.deepEqual(Object.keys(SKILLS), ['gunnery', 'tech', 'persuasion', 'deceit', 'stealth', 'medicine', 'brawling', 'street_smarts']);
  assert.deepEqual(DAMAGE_TYPES, ['ballistic', 'energy', 'blunt', 'fire', 'radiation', 'embarrassment']);
  for (const a of ['might', 'agility', 'vigor', 'wits', 'will', 'charm']) assert.ok(eotw.attributes[a]);
  assert.equal(eotw.progression.maxLevel, 10);
  assert.equal(eotw.progression.xpTable.length, 10);
});

test('eotw: origins add to class attributes and tag the character', () => {
  const base = eotw.create.character({ class: 'smoothblade' });
  const comic = eotw.create.character({ class: 'smoothblade', origin: 'comedian' });
  assert.equal(comic.attributes.charm, base.attributes.charm + 1);
  assert.ok(comic.tags.includes('origin_comedian'));
  assert.equal(eotw.create.character({ class: 'medic', origin: 'politician' }).attributes.wits, 1);
  assert.equal(eotw.create.character({ class: 'medic', origin: 'soldier' }).attributes.might, 2);
  assert.deepEqual(Object.keys(ORIGINS), ['comedian', 'politician', 'soldier']);
});

test('eotw: loads, creates one of each class and runs a combat round', () => {
  const engine = engineWithClasses();
  assert.deepEqual(validateModule(engine), []);
  const party = CLASSES.map((id) => engine.createEntity(id));
  for (const p of party) engine.addToParty(p);
  assert.ok(party[0].hasTag('techsoldier') && party[0].stat('gunnery') > party[0].stat('agility'));
  assert.ok(party[1].hasTag('ambusher') && party[1].stat('persuasion') === 2 + 2 * 2);
  assert.ok(party[2].allActions().includes('patch_up'));
  assert.ok(party[3].allActions().includes('hype'));
  const fight = engine.startCombat({ enemies: ['raider', 'raider'] });
  assert.equal(engine.difficulty.id, 'hard');
  while (fight.round < 2 && !fight.over) fight.runAI({ includePlayers: true, maxTurns: 1 });
  assert.ok(fight.round >= 2 || fight.over, 'a full round was played');
});

test('eotw: embarrassment damage respects resist/weak/immune tags and deaths are announced', () => {
  const engine = engineWithClasses(3);
  const robot = engine.createEntity('raider', { tags: ['weak_energy', 'immune_embarrassment'] });
  const deaths = [];
  engine.events.on('entity:died', (d) => deaths.push(d.cause));
  const hp = robot.resources.hp;
  engine.runEffects([{ type: 'damage', amount: '3', damageType: 'embarrassment' }], { target: robot });
  assert.equal(robot.resources.hp, hp);
  engine.runEffects([{ type: 'damage', amount: '50', damageType: 'energy' }], { target: robot });
  assert.deepEqual(deaths, ['energy']);
});

test('eotw: a hero who bleeds out dies with cause bleeding_out', () => {
  const engine = engineWithClasses(5);
  const hero = engine.createEntity('medic');
  engine.addToParty(hero);
  const causes = [];
  engine.events.on('entity:died', (d) => causes.push(d.cause));
  hero.resources.hp = 0;
  hero.attributes.bleed = 3;
  engine.scripts.get('eotw.bleedCheck')(engine, { self: hero });
  assert.ok(hero.hasTag('dead'));
  assert.deepEqual(causes, ['bleeding_out']);
});
