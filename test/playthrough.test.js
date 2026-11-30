// A bot plays the whole sample adventure: talk, recruit, quest, fight, loot, save/load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Engine, validateModule } from '../src/index.js';
import d20 from '../rulesets/d20.js';

const mod = JSON.parse(readFileSync(new URL('../examples/adventure/ashfall.json', import.meta.url), 'utf8'));

function newEngine(seed) {
  const engine = new Engine({ ruleset: d20, seed });
  engine.loadModule(mod);
  return engine;
}

/** Walk the leader next to / onto (x, y), auto-resolving any fights on the way. */
function walkTo(engine, x, y, { adjacent = false } = {}) {
  const startMap = engine.world.map.id;
  for (let guard = 0; guard < 200; guard++) {
    autoBattle(engine);
    if (engine.world.map.id !== startMap) return true; // stairs / teleport
    const p = engine.leader.position;
    if (adjacent ? engine.world.distance(p, { x, y }) <= 1 : p.x === x && p.y === y) return true;
    if (engine.dialogue.active) return true;
    const path = engine.world.findPath(p, { x, y }, { mover: engine.leader, adjacent });
    assert.ok(path, `no path to ${x},${y} from ${p.x},${p.y}`);
    const step = path[0];
    engine.world.moveParty(step.x - p.x, step.y - p.y);
  }
  throw new Error('walkTo did not arrive');
}

function autoBattle(engine) {
  while (engine.combat) {
    const c = engine.combat;
    c.runAI(); // monsters
    if (!engine.combat) break;
    // our turn: drink a potion when low, otherwise let the basic AI pick
    const cur = c.current;
    if (cur.resources.hp < cur.resourceMax('hp') / 3 && cur.hasItem('healing_potion')) {
      c.useItem(cur, 'healing_potion', cur);
    }
    engine.ai.get('basic')(engine, c, cur);
    if (engine.combat && c.current === cur) c.endTurn();
  }
  // the bot takes a short rest after every fight
  for (const p of engine.party) {
    p.resources.hp = p.resourceMax('hp');
    p.resources.mp = p.resourceMax('mp');
  }
}

function talk(engine, choices) {
  for (const pick of choices) {
    const v = engine.dialogue.view();
    assert.ok(v, 'expected an active dialogue');
    if (pick === 'continue') engine.dialogue.continue();
    else {
      const opt = v.options.find((o) => o.text.includes(pick) && !o.disabled);
      assert.ok(opt, `option "${pick}" not available in node ${v.node}: ${v.options.map((o) => o.text)}`);
      engine.dialogue.choose(opt.index);
    }
  }
}

test('sample adventure content validates', () => {
  assert.deepEqual(validateModule(newEngine(1)), []);
});

test('full playthrough of Ashfall Hollow', () => {
  const engine = newEngine(20261130);
  const lines = [];
  engine.events.on('log', (l) => lines.push(l.text));
  engine.newGame();
  const hero = engine.leader;
  assert.equal(hero.name, 'Ash');
  assert.equal(engine.world.map.id, 'village');

  // Stairs refuse before the quest
  walkTo(engine, 20, 8);
  assert.equal(engine.world.map.id, 'village');
  assert.ok(lines.some((l) => l.includes('Maybe ask around first')));

  // Talk to the elder by bumping into her
  const elder = engine.entity('elder');
  walkTo(engine, elder.position.x, elder.position.y, { adjacent: true });
  engine.world.moveParty(Math.sign(elder.position.x - hero.position.x), Math.sign(elder.position.y - hero.position.y));
  assert.equal(engine.dialogue.view().speaker, 'Elder Maren');
  talk(engine, ["I'll deal with them.", 'Farewell.']);
  assert.equal(engine.state.quests.goblin_cave.stage, 'started');

  // Recruit Mira (we start with 12 gold)
  const mira = engine.entity('mira');
  walkTo(engine, mira.position.x, mira.position.y, { adjacent: true });
  engine.world.interact(hero, mira.position.x, mira.position.y);
  talk(engine, ['Deal.', "Let's go."]);
  assert.equal(engine.party.length, 2);
  assert.equal(hero.count('gold'), 2);

  // Down the well
  walkTo(engine, 20, 8);
  assert.equal(engine.world.map.id, 'cave');

  // Fight the goblin by bumping it
  const gob = engine.world.entitiesOnMap().find((e) => e.template === 'goblin');
  walkTo(engine, gob.position.x, gob.position.y, { adjacent: true });
  engine.world.moveParty(Math.sign(gob.position.x - hero.position.x), Math.sign(gob.position.y - hero.position.y));
  assert.ok(engine.combat || gob.isDefeated, 'bumping a goblin starts combat');
  autoBattle(engine);
  assert.ok(gob.isDefeated);
  assert.ok(hero.xp > 0);

  // Into the chief's room: guaranteed encounter
  walkTo(engine, 12, 3);
  autoBattle(engine);
  assert.equal(engine.state.flags.grusk_dead, true, 'Grusk should be dead');
  assert.equal(engine.state.quests.goblin_cave.stage, 'chief_slain');
  assert.ok(engine.party.some((p) => p.hasItem('rusty_key')));

  // Save, reload into a fresh engine, continue there
  const saved = JSON.parse(JSON.stringify(engine.save()));
  const engine2 = newEngine(1);
  engine2.load(saved);
  assert.equal(engine2.world.map.id, 'cave');
  assert.equal(engine2.party.length, 2);
  assert.equal(engine2.leader.xp, engine.leader.xp);

  // Back up, collect the reward
  walkTo(engine2, 1, 1);
  assert.equal(engine2.world.map.id, 'village');
  const elder2 = engine2.entity('elder');
  walkTo(engine2, elder2.position.x, elder2.position.y, { adjacent: true });
  engine2.world.interact(engine2.leader, elder2.position.x, elder2.position.y);
  talk(engine2, ['Glad to help.']);
  assert.equal(engine2.state.quests.goblin_cave.done, true);
  assert.ok(engine2.leader.level >= 2, `expected a level up, got level ${engine2.leader.level}`);

  // The key opens the storeroom, and the chest pays out once
  walkTo(engine2, 12, 7);
  engine2.world.moveParty(-1, 0); // bump the locked door
  assert.equal(engine2.world.tileAt(11, 7).id, 'door');
  const chest = engine2.entity('chest');
  walkTo(engine2, chest.position.x, chest.position.y, { adjacent: true });
  engine2.world.interact(engine2.leader, chest.position.x, chest.position.y);
  engine2.world.interact(engine2.leader, chest.position.x, chest.position.y);
  assert.ok(engine2.party.some((p) => p.hasItem('ring_of_warding')));

  // Equip the ring: AC goes up through item modifiers
  const owner = engine2.party.find((p) => p.hasItem('ring_of_warding'));
  const ac = owner.stat('ac');
  owner.equip('ring_of_warding');
  assert.equal(owner.stat('ac'), ac + 1);
});
