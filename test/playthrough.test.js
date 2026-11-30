// A bot plays the whole sample adventure under each ruleset:
// talk, recruit, quest, fight, loot, rest, save/load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Engine, validateModule } from '../src/index.js';
import { rulesets } from '../rulesets/index.js';
import { loadAdventure, SUPPORTED } from '../examples/adventure/index.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../examples/adventure/${f}`, import.meta.url), 'utf8'));

export async function newEngine(rulesetId, seed, difficulty = 'normal') {
  const engine = new Engine({ ruleset: rulesets[rulesetId], seed, difficulty });
  await loadAdventure(engine, read);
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

/** Everyone, including the party, is driven by the built-in AI. */
export function autoBattle(engine) {
  while (engine.combat) engine.combat.runAI({ includePlayers: true });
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

function bump(engine, target) {
  const h = engine.leader;
  engine.world.moveParty(Math.sign(target.position.x - h.position.x), Math.sign(target.position.y - h.position.y));
}

/** Plays from the start to the boss. Returns true if Grusk is beaten. */
export async function playToBoss(engine) {
  engine.newGame();
  const elder = engine.entity('elder');
  walkTo(engine, elder.position.x, elder.position.y, { adjacent: true });
  bump(engine, elder);
  talk(engine, ["I'll deal with them.", 'Farewell.']);
  const mira = engine.entity('mira');
  walkTo(engine, mira.position.x, mira.position.y, { adjacent: true });
  bump(engine, mira);
  talk(engine, ['Deal.', "Let's go."]);
  walkTo(engine, 20, 8);
  const gob = engine.world.entitiesOnMap().find((e) => e.template === 'goblin');
  walkTo(engine, gob.position.x, gob.position.y, { adjacent: true });
  bump(engine, gob);
  autoBattle(engine);
  if (engine.party.every((p) => p.isDefeated)) return false;
  walkTo(engine, 12, 3);
  autoBattle(engine);
  return !!engine.state.flags.grusk_dead;
}

for (const id of SUPPORTED) {
  test(`[${id}] sample adventure content validates`, async () => {
    assert.deepEqual(validateModule(await newEngine(id, 1)), []);
  });

  test(`[${id}] full playthrough of Ashfall Hollow`, async () => {
    const engine = await newEngine(id, 20261130);
    const lines = [];
    engine.events.on('log', (l) => lines.push(l.text));
    engine.newGame();
    const hero = engine.leader;
    assert.equal(hero.name, 'Ash');
    assert.ok(hero.hasTag('brawler'));

    // the stairs refuse before the quest
    walkTo(engine, 20, 8);
    assert.equal(engine.world.map.id, 'village');
    assert.ok(lines.some((l) => l.includes('Maybe ask around first')));

    // talk to the elder by bumping into her; the [Brawler] option is visible
    const elder = engine.entity('elder');
    walkTo(engine, elder.position.x, elder.position.y, { adjacent: true });
    bump(engine, elder);
    assert.equal(engine.dialogue.view().speaker, 'Elder Maren');
    assert.ok(engine.dialogue.view().options.some((o) => o.text.startsWith('[Brawler]') && !o.disabled));
    talk(engine, ["I'll deal with them.", 'Farewell.']);
    assert.equal(engine.state.quests.goblin_cave.stage, 'started');

    // recruit Mira (we start with 12 gold)
    const mira = engine.entity('mira');
    walkTo(engine, mira.position.x, mira.position.y, { adjacent: true });
    engine.world.interact(hero, mira.position.x, mira.position.y);
    talk(engine, ['Deal.', "Let's go."]);
    assert.equal(engine.party.length, 2);
    assert.equal(hero.count('gold'), 2);

    // down the well; bump the goblin to fight it
    walkTo(engine, 20, 8);
    assert.equal(engine.world.map.id, 'cave');
    const gob = engine.world.entitiesOnMap().find((e) => e.template === 'goblin');
    walkTo(engine, gob.position.x, gob.position.y, { adjacent: true });
    bump(engine, gob);
    autoBattle(engine);
    assert.ok(gob.isDefeated);

    // the chief's room: guaranteed boss fight
    walkTo(engine, 12, 3);
    autoBattle(engine);
    assert.equal(engine.state.flags.grusk_dead, true, 'Grusk should be beaten');
    assert.equal(engine.state.quests.goblin_cave.stage, 'chief_slain');
    assert.ok(engine.party.some((p) => p.hasItem('rusty_key')));

    // save, reload into a fresh engine, continue there
    const saved = JSON.parse(JSON.stringify(engine.save()));
    const engine2 = await newEngine(id, 1);
    engine2.load(saved);
    assert.equal(engine2.world.map.id, 'cave');
    assert.equal(engine2.party.length, 2);
    assert.equal(engine2.leader.xp, engine.leader.xp);

    // back up, collect the reward, then rest at the elder's
    walkTo(engine2, 1, 1);
    assert.equal(engine2.world.map.id, 'village');
    const elder2 = engine2.entity('elder');
    walkTo(engine2, elder2.position.x, elder2.position.y, { adjacent: true });
    engine2.world.interact(engine2.leader, elder2.position.x, elder2.position.y);
    talk(engine2, ['Glad to help.']);
    assert.equal(engine2.state.quests.goblin_cave.done, true);
    engine2.world.interact(engine2.leader, elder2.position.x, elder2.position.y);
    talk(engine2, ['We need to rest.', 'continue', 'Goodbye.']);
    for (const p of engine2.party) assert.ok(!p.isDefeated);

    // the key opens the storeroom, and the chest pays out once
    walkTo(engine2, 12, 7);
    engine2.world.moveParty(-1, 0); // bump the locked door
    assert.equal(engine2.world.tileAt(11, 7).id, 'door');
    const chest = engine2.entity('chest');
    walkTo(engine2, chest.position.x, chest.position.y, { adjacent: true });
    engine2.world.interact(engine2.leader, chest.position.x, chest.position.y);
    engine2.world.interact(engine2.leader, chest.position.x, chest.position.y);
    const owner = engine2.party.find((p) => p.hasItem('ring_of_warding'));
    assert.ok(owner);

    // equip the ring: the stat it modifies differs per ruleset
    const stat = id === 'heroic' ? 'defense' : 'potency';
    const before = owner.stat(stat);
    owner.equip('ring_of_warding');
    assert.equal(owner.stat(stat), before + 1);

    if (id === 'heroic') assert.ok(engine2.leader.level >= 2, `expected a level up, got ${engine2.leader.level}`);
  });
}
